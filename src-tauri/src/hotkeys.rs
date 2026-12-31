//! Configuración y registro de atajos globales (F4.6.4).
//!
//! Defaults replicados literalmente de `src/main/hotkeys.ts:14-20` del proyecto
//! heredado. La lógica de validación es pura (sin Tauri) para poder probarla con
//! directorios temporales; el registro real del sistema se hace en Rust con el
//! plugin oficial `tauri-plugin-global-shortcut`.
//!
//! ALCANCE (F4.11.2): `toggleOverlay` muestra/oculta la ventana,
//! `toggleClickThrough` alterna `set_ignore_cursor_events` y emite el estado,
//! `streamerMode` emite un evento al renderer, y `practicePrev`/`practiceNext`
//! navegan el drill de la ventana de práctica (inocuo si está cerrada).

use std::collections::{HashMap, HashSet};
use std::fmt;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::storage::{self, StorageError};

/// Acciones reasignables de `src/main/hotkeys.ts:4`.
pub const HOTKEY_ACTIONS: [&str; 6] = [
    "toggleGamepad",
    "toggleClickThrough",
    "toggleOverlay",
    "streamerMode",
    "practiceNext",
    "practicePrev",
];

/// Atajos por defecto con Ctrl+Shift+letra. No usan teclas de función: las F
/// son globales en todo el sistema y chocaban con el juego (F4 abría el mando,
/// F9 ocultaba el overlay). Sustituyen a los heredados F3-F9.
pub const DEFAULT_HOTKEYS: [(&str, &str); 6] = [
    ("toggleGamepad", "Control+Shift+G"),
    ("toggleClickThrough", "Control+Shift+L"),
    ("toggleOverlay", "Control+Shift+O"),
    ("streamerMode", "Control+Shift+S"),
    ("practiceNext", "Control+Shift+E"),
    ("practicePrev", "Control+Shift+Q"),
];

/// Longitud máxima de un acelerador en `src/main/ipc-handlers.ts:720`.
const MAX_ACCELERATOR_LEN: usize = 30;

/// Acciones con registro global real (el resto solo persiste configuración).
pub const REGISTERED_ACTIONS: [&str; 6] = [
    "toggleGamepad",
    "toggleOverlay",
    "toggleClickThrough",
    "streamerMode",
    "practiceNext",
    "practicePrev",
];

/// Eventos emitidos por los atajos al renderer (nombres canónicos F4.7.1).
pub const EVENT_CLICK_THROUGH: &str = "hotkey-click-through";
pub const EVENT_STREAMER_MODE: &str = "hotkey-streamer-mode";

/// Estado real del click-through para no depender de eventos externos.
static CLICK_THROUGH: AtomicBool = AtomicBool::new(false);

/// Zona segura del cursor (controles `[data-safe]` de la barra superior). Cuando
/// es `true`, el click-through se suspende aunque el candado esté activo, para
/// que el candado siempre pueda desactivarse con el ratón (F4.7.4).
static POINTER_OVER_SAFE: AtomicBool = AtomicBool::new(false);

/// Altura de la zona segura (barra superior) en milésimas de píxel CSS.
/// La informa el renderer al activar click-through y en cada `resize`.
static SAFE_ZONE_MILLI: AtomicU64 = AtomicU64::new(0);

/// Evita lanzar más de un hilo de seguimiento del cursor.
static SAFE_MONITOR_STARTED: AtomicBool = AtomicBool::new(false);

/// Decide si se deben ignorar los eventos de cursor (logica pura, testeable).
///
/// Se ignoran los clics solo cuando el candado esta activo Y el cursor NO esta
/// sobre una zona segura (`src/main/index.ts:66`).
pub fn should_ignore_cursor(click_through: bool, pointer_over_safe: bool) -> bool {
    click_through && !pointer_over_safe
}

/// Indica si el cursor está dentro de la franja segura superior de la ventana.
///
/// `cursor` y `origin` son coordenadas físicas de escritorio; `size` es el
/// tamaño físico del área cliente; `strip_px` es la altura física de la barra.
/// Lógica pura para poder probarla sin ventana ni ratón.
pub fn cursor_in_safe_zone(
    cursor: (f64, f64),
    origin: (i32, i32),
    size: (u32, u32),
    strip_px: f64,
) -> bool {
    let (cx, cy) = cursor;
    let (ox, oy) = origin;
    let left = ox as f64;
    let top = oy as f64;
    strip_px > 0.0
        && cx >= left
        && cx <= left + size.0 as f64
        && cy >= top
        && cy <= top + strip_px
}

/// Aplica el estado real de ignorar eventos de cursor sobre la ventana.
///
/// Réplica exacta de `applyClickThrough()` de `src/main/index.ts:64-67`:
/// se ignoran los clics solo cuando el candado está activo Y el cursor no está
/// sobre una zona segura.
///
/// Importante (F4.10.5.1-A.1-R.3.1): en Windows `set_ignore_cursor_events(true)`
/// aplica `WS_EX_TRANSPARENT | WS_EX_LAYERED` (tao 0.37.3). La ventana deja de
/// recibir eventos de ratón, incluido `mousemove`; por eso la zona segura NO
/// puede detectarse desde el renderer. La detecta `ensure_safe_zone_monitor`.
pub fn apply_click_through(window: &tauri::WebviewWindow) {
    let ignore = should_ignore_cursor(
        CLICK_THROUGH.load(Ordering::Acquire),
        POINTER_OVER_SAFE.load(Ordering::Acquire),
    );
    let _ = window.set_ignore_cursor_events(ignore);
}

/// Alterna el click-through (acción de hotkey y comando IPC comparten estado).
/// Devuelve el estado resultante y lo emite al renderer para actualizar el icono.
pub fn toggle_click_through(app: &tauri::AppHandle, window: &tauri::WebviewWindow) -> bool {
    let next = !CLICK_THROUGH.load(Ordering::Acquire);
    if !next {
        // Al desactivar, la zona segura deja de aplicar: no debe quedar un
        // estado "safe" obsoleto para la próxima activación.
        POINTER_OVER_SAFE.store(false, Ordering::Release);
    }
    if window
        .set_ignore_cursor_events(next && !POINTER_OVER_SAFE.load(Ordering::Acquire))
        .is_ok()
    {
        CLICK_THROUGH.store(next, Ordering::Release);
        let _ = app.emit(EVENT_CLICK_THROUGH, next);
        // El seguimiento del cursor solo es necesario con el candado activo,
        // pero el hilo es único y queda ocioso cuando está desactivado.
        ensure_safe_zone_monitor(window);
    }
    next
}

/// Fija si el cursor está sobre una zona segura y reaplica el click-through.
pub fn set_pointer_over_safe(window: &tauri::WebviewWindow, safe: bool) {
    POINTER_OVER_SAFE.store(safe, Ordering::Release);
    apply_click_through(window);
}

/// Fija la altura de la zona segura (barra superior) en píxeles CSS.
///
/// La informa el renderer al activar click-through y en cada `resize`. Un valor
/// `0` deshabilita la zona segura (no hay barra medible).
pub fn set_safe_zone_height(height_css: f64) {
    let milli = (height_css.max(0.0) * 1000.0).round() as u64;
    SAFE_ZONE_MILLI.store(milli, Ordering::Release);
    eprintln!("[click-through] zona segura informada: {height_css:.1}px CSS");
}

/// Vigila la posición real del cursor mientras el click-through está activo.
///
/// En Windows `set_ignore_cursor_events(true)` aplica `WS_EX_TRANSPARENT |
/// WS_EX_LAYERED` (tao). La ventana deja de recibir `mousemove`, así que el
/// renderer no puede detectar la entrada en la zona segura. Este hilo consulta
/// la posición del cursor (`GetCursorPos` vía la API oficial de Tauri, sin hook
/// global ni dependencias) y reaplica el click-through solo cuando el cursor
/// entra o sale de la franja superior. No es un temporizador de espera: solo
/// existe con el candado activo y su único efecto es sincronizar el estado real
/// con la posición real del puntero.
pub fn ensure_safe_zone_monitor(window: &tauri::WebviewWindow) {
    if SAFE_MONITOR_STARTED.swap(true, Ordering::AcqRel) {
        return;
    }
    let window = window.clone();
    let spawned = std::thread::Builder::new()
        .name("click-through-safe-zone".to_string())
        .spawn(move || {
            eprintln!("[click-through] monitor de zona segura iniciado");
            let mut position: Option<tauri::PhysicalPosition<i32>> = None;
            let mut size: Option<tauri::PhysicalSize<u32>> = None;
            let mut scale = 1.0_f64;
            let mut last_geometry = Instant::now() - Duration::from_secs(1);
            loop {
                std::thread::sleep(Duration::from_millis(40));
                if !click_through_active() {
                    POINTER_OVER_SAFE.store(false, Ordering::Release);
                    continue;
                }
                let safe_css = SAFE_ZONE_MILLI.load(Ordering::Acquire) as f64 / 1000.0;
                if safe_css <= 0.0 {
                    continue;
                }
                // La geometría cambia poco (mover/redimensionar/DPI): se refresca
                // cada 500 ms para no saturar el hilo principal con consultas.
                if last_geometry.elapsed() >= Duration::from_millis(500) {
                    if let (Ok(pos), Ok(window_size), Ok(factor)) =
                        (window.inner_position(), window.inner_size(), window.scale_factor())
                    {
                        position = Some(pos);
                        size = Some(window_size);
                        scale = factor;
                        last_geometry = Instant::now();
                    }
                }
                let (Some(pos), Some(window_size)) = (position, size) else {
                    continue;
                };
                let Ok(cursor) = window.cursor_position() else {
                    continue;
                };
                let safe = cursor_in_safe_zone(
                    (cursor.x, cursor.y),
                    (pos.x, pos.y),
                    (window_size.width, window_size.height),
                    safe_css * scale,
                );
                if safe != POINTER_OVER_SAFE.load(Ordering::Acquire) {
                    eprintln!(
                        "[click-through] zona segura={safe} cursor=({:.0},{:.0}) franja={:.1}px",
                        cursor.x,
                        cursor.y,
                        safe_css * scale
                    );
                    set_pointer_over_safe(&window, safe);
                }
            }
        });
    if spawned.is_err() {
        SAFE_MONITOR_STARTED.store(false, Ordering::Release);
    }
}

/// Estado actual del click-through (para pruebas y diagnóstico).
pub fn click_through_active() -> bool {
    CLICK_THROUGH.load(Ordering::Acquire)
}

/// Errores de configuración con los códigos que espera `HelpModal.tsx`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HotkeyError {
    UnknownAction,
    InvalidAccelerator,
    Duplicate,
    RegisterFailed,
    Storage(String),
}

impl HotkeyError {
    /// Código heredado devuelto en `{ ok: false, error }`.
    pub fn code(&self) -> String {
        match self {
            Self::UnknownAction => "unknown-action".to_string(),
            Self::InvalidAccelerator => "invalid-accelerator".to_string(),
            Self::Duplicate => "duplicate".to_string(),
            Self::RegisterFailed => "register-failed".to_string(),
            Self::Storage(detail) => detail.clone(),
        }
    }
}

impl fmt::Display for HotkeyError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownAction => write!(f, "acción de atajo no admitida"),
            Self::InvalidAccelerator => write!(f, "acelerador no válido"),
            Self::Duplicate => write!(f, "el acelerador ya está asignado a otra acción"),
            Self::RegisterFailed => write!(f, "no se pudo registrar el atajo global"),
            Self::Storage(detail) => write!(f, "error de persistencia: {detail}"),
        }
    }
}

impl std::error::Error for HotkeyError {}

/// Mapa por defecto completo (nunca parcial).
pub fn default_hotkeys() -> HashMap<String, String> {
    DEFAULT_HOTKEYS
        .iter()
        .map(|(action, accel)| ((*action).to_string(), (*accel).to_string()))
        .collect()
}

/// Igual que `getHotkeyAccelerators()` de `src/main/hotkeys.ts:25-28`:
/// defaults primero, valores persistidos después. Una configuración ausente o
/// incompleta se completa con defaults; un valor personalizado nunca se
/// sobrescribe durante la lectura.
pub fn get_hotkey_accelerators(dir: &Path) -> Result<HashMap<String, String>, StorageError> {
    let prefs = storage::load_user_prefs(dir)?;
    let mut merged = default_hotkeys();
    for (action, accel) in prefs.hotkeys {
        merged.insert(action, accel);
    }
    Ok(merged)
}

pub fn validate_action(action: &str) -> Result<(), HotkeyError> {
    if HOTKEY_ACTIONS.contains(&action) {
        Ok(())
    } else {
        Err(HotkeyError::UnknownAction)
    }
}

/// Acepta exactamente el formato que `HelpModal.tsx:16-25` puede producir:
/// modificadores `Control`, `Alt`, `Shift` y una tecla final `A-Z`, `0-9` o
/// `F1`-`F12`. No se normaliza nada en silencio: `f9` o `Ctrl+F9` se rechazan.
fn is_key_token(token: &str) -> bool {
    if token.is_empty() || token.len() > 3 {
        return false;
    }
    if token.len() == 1 {
        return token.as_bytes()[0].is_ascii_uppercase() || token.as_bytes()[0].is_ascii_digit();
    }
    token.starts_with('F')
        && token[1..]
            .parse::<u8>()
            .map(|number| (1..=12).contains(&number))
            .unwrap_or(false)
}

pub fn validate_accelerator(accelerator: &str) -> Result<(), HotkeyError> {
    if accelerator.is_empty() || accelerator.len() > MAX_ACCELERATOR_LEN {
        return Err(HotkeyError::InvalidAccelerator);
    }

    let parts: Vec<&str> = accelerator.split('+').collect();
    let last = parts.len() - 1;
    let mut seen = HashSet::new();

    for (index, part) in parts.iter().enumerate() {
        if part.is_empty() || !seen.insert(*part) {
            return Err(HotkeyError::InvalidAccelerator);
        }
        let valid = if index < last {
            matches!(*part, "Control" | "Alt" | "Shift")
        } else {
            is_key_token(part)
        };
        if !valid {
            return Err(HotkeyError::InvalidAccelerator);
        }
    }

    Ok(())
}

/// Devuelve la acción que ya usa el acelerador, si hay conflicto.
pub fn find_conflict(
    current: &HashMap<String, String>,
    action: &str,
    accelerator: &str,
) -> Option<String> {
    current
        .iter()
        .find(|(other, value)| other.as_str() != action && value.as_str() == accelerator)
        .map(|(other, _)| other.clone())
}

/// Construye el mapa resultante sin alterar el original.
pub fn with_accelerator(
    current: &HashMap<String, String>,
    action: &str,
    accelerator: &str,
) -> HashMap<String, String> {
    let mut updated = current.clone();
    updated.insert(action.to_string(), accelerator.to_string());
    updated
}

/// Registra todos los atajos con acción implementada al arrancar.
/// Un fallo de uno no impide registrar los demás ni abre la aplicación.
pub fn register_all(app: &AppHandle) -> Result<(), String> {
    let dir = storage::data_dir().map_err(|err| err.to_string())?;
    let accelerators = get_hotkey_accelerators(&dir).map_err(|err| err.to_string())?;
    let mut last_error = None;

    for action in REGISTERED_ACTIONS {
        if let Some(accelerator) = accelerators.get(action) {
            if let Err(err) = register_action(app, action, accelerator) {
                last_error = Some(err);
            }
        }
    }

    match last_error {
        Some(err) => Err(err),
        None => Ok(()),
    }
}

/// Registra un atajo según su acción real.
fn register_action(app: &AppHandle, action: &str, accelerator: &str) -> Result<(), String> {
    let owned_action = action.to_string();
    app.global_shortcut()
        .on_shortcut(accelerator, move |handle, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            match owned_action.as_str() {
                "toggleOverlay" => {
                    if let Some(window) = handle.get_webview_window("main") {
                        if window.is_visible().unwrap_or(false) {
                            let _ = window.hide();
                        } else {
                            let _ = window.show();
                            let _ = window.set_focus();
                        }
                    }
                }
                "toggleClickThrough" => {
                    if let Some(window) = handle.get_webview_window("main") {
                        // Reutiliza el mismo estado y emisión que el comando IPC
                        // (F4.7.4): no hay dos estados independientes.
                        let _ = crate::hotkeys::toggle_click_through(handle, &window);
                    }
                }
                "toggleGamepad" => {
                    if let Err(err) = crate::gamepad::toggle_window(handle) {
                        eprintln!("[hotkeys] no se pudo alternar la ventana del mando: {err}");
                    }
                }
                "streamerMode" => {
                    let _ = handle.emit(EVENT_STREAMER_MODE, ());
                }
                "practiceNext" => {
                    // Sin ventana de práctica abierta no hace nada.
                    let state = handle.state::<crate::practice::PracticeState>();
                    let _ = crate::practice::navigate(handle, &state, 1);
                }
                "practicePrev" => {
                    let state = handle.state::<crate::practice::PracticeState>();
                    let _ = crate::practice::navigate(handle, &state, -1);
                }
                _ => {}
            }
        })
        .map_err(|err| err.to_string())
}

/// Sustituye el registro anterior por el nuevo. Si el nuevo falla, se restaura
/// el anterior y no se debe persistir el cambio.
pub fn reapply(
    app: &AppHandle,
    action: &str,
    previous: Option<&str>,
    next: &str,
) -> Result<(), HotkeyError> {
    if !REGISTERED_ACTIONS.contains(&action) {
        // Acción sin efecto global: solo se persiste la configuración.
        return Ok(());
    }
    if previous == Some(next) {
        return Ok(());
    }

    if let Some(old) = previous {
        let _ = app.global_shortcut().unregister(old);
    }

    if let Err(_err) = register_action(app, action, next) {
        if let Some(old) = previous {
            let _ = register_action(app, action, old);
        }
        return Err(HotkeyError::RegisterFailed);
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn empty_map() -> HashMap<String, String> {
        HashMap::new()
    }

    #[test]
    fn defaults_son_los_del_proyecto_heredado() {
        let defaults = default_hotkeys();
        assert_eq!(defaults.len(), 6);
        for (action, accel) in DEFAULT_HOTKEYS {
            assert_eq!(defaults.get(action).map(String::as_str), Some(accel));
        }
        assert_eq!(defaults["toggleClickThrough"], "Control+Shift+L");
        assert_eq!(defaults["toggleOverlay"], "Control+Shift+O");
        assert_eq!(defaults["streamerMode"], "Control+Shift+S");
        assert_eq!(defaults["practiceNext"], "Control+Shift+E");
        assert_eq!(defaults["practicePrev"], "Control+Shift+Q");
        for accel in defaults.values() {
            assert!(!accel.contains('F') || accel.contains("Control"), "{accel} no debe ser tecla de función");
            assert!(validate_accelerator(accel).is_ok(), "{accel} debe ser válido");
        }
    }

    #[test]
    fn accelerator_valido_en_formato_heredado() {
        for value in ["F8", "A", "5", "Control+F9", "Control+Alt+Shift+A", "F12"] {
            assert!(
                validate_accelerator(value).is_ok(),
                "{value} debería ser válido"
            );
        }
    }

    #[test]
    fn accelerator_invalido_se_rechaza() {
        for value in [
            "",
            "Control",
            "f8",
            "Ctrl+F9",
            "Control+Control+F9",
            "Control+",
            "+F9",
            "F13",
            "F0",
            "abc",
            "Control+Shift+Shift+A",
            "F1+F2+F3+F4+F5+F6+F7+F8+F9+F10+F11+F12+F13",
        ] {
            assert!(
                validate_accelerator(value).is_err(),
                "{value} debería ser rechazado"
            );
        }
    }

    #[test]
    fn accelerator_mas_largo_de_lo_permitido_se_rechaza() {
        let too_long = format!("Control+{}", "A".repeat(40));
        assert!(validate_accelerator(&too_long).is_err());
    }

    #[test]
    fn acciones_admitidas_solo_las_cinco_heredadas() {
        for action in HOTKEY_ACTIONS {
            assert!(validate_action(action).is_ok());
        }
        assert_eq!(
            validate_action("toggleUnknown"),
            Err(HotkeyError::UnknownAction)
        );
        assert_eq!(validate_action(""), Err(HotkeyError::UnknownAction));
    }

    #[test]
    fn conflicto_de_acelerador_se_detecta() {
        let mut current = empty_map();
        current.insert("toggleOverlay".to_string(), "F9".to_string());
        current.insert("streamerMode".to_string(), "F3".to_string());

        assert_eq!(
            find_conflict(&current, "practiceNext", "F9"),
            Some("toggleOverlay".to_string())
        );
        assert_eq!(find_conflict(&current, "toggleOverlay", "F9"), None);
        assert_eq!(find_conflict(&current, "practiceNext", "F7"), None);
    }

    #[test]
    fn reemplazo_conserva_las_demas_acciones() {
        let mut current = default_hotkeys();
        let updated = with_accelerator(&current, "toggleOverlay", "Control+F9");
        current = updated;

        assert_eq!(current["toggleOverlay"], "Control+F9");
        assert_eq!(current["toggleClickThrough"], "Control+Shift+L");
        assert_eq!(current["streamerMode"], "Control+Shift+S");
        assert_eq!(current["practiceNext"], "Control+Shift+E");
        assert_eq!(current["practicePrev"], "Control+Shift+Q");
    }

    // --- F4.7.4: logica pura de click-through (sin ventana real) ---

    #[test]
    fn click_through_solo_ignora_si_candado_activo_y_fuera_de_zona_segura() {
        // Candado activo + cursor fuera de zona segura -> ignorar clics.
        assert!(should_ignore_cursor(true, false));
        // Candado activo + cursor sobre zona segura -> NO ignorar (permite el clic).
        assert!(!should_ignore_cursor(true, true));
        // Candado inactivo -> nunca ignorar, este el cursor donde este.
        assert!(!should_ignore_cursor(false, false));
        assert!(!should_ignore_cursor(false, true));
    }

    #[test]
    fn zona_segura_cubre_solo_la_franja_superior() {
        let origin = (100, 200);
        let size = (800, 600);
        // Dentro de la franja (incluidos los bordes).
        assert!(cursor_in_safe_zone((500.0, 210.0), origin, size, 30.0));
        assert!(cursor_in_safe_zone((100.0, 200.0), origin, size, 30.0));
        assert!(cursor_in_safe_zone((900.0, 230.0), origin, size, 30.0));
        // Fuera de la franja o de la ventana.
        assert!(!cursor_in_safe_zone((500.0, 231.0), origin, size, 30.0));
        assert!(!cursor_in_safe_zone((500.0, 199.0), origin, size, 30.0));
        assert!(!cursor_in_safe_zone((99.0, 210.0), origin, size, 30.0));
        assert!(!cursor_in_safe_zone((901.0, 210.0), origin, size, 30.0));
        // Sin altura reportada no hay zona segura.
        assert!(!cursor_in_safe_zone((500.0, 200.0), origin, size, 0.0));
    }
}
