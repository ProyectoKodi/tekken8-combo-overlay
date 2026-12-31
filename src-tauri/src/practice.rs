//! Ventana de práctica (F4.11.2).
//!
//! Migración funcional de `src/main/practiceWindow.ts` del proyecto heredado:
//! tira horizontal always-on-top que muestra un combo, modo drill con
//! navegación (F6/F7 y botones), mini-tarjeta arrastrable con posición
//! persistida, alternancia arriba/abajo y estadísticas de práctica (latido de
//! 1 s con persistencia cada 30 s).
//!
//! La ventana se crea con `WebviewWindowBuilder` sobre la misma página del
//! renderer (`index.html?mode=practice`); `App.tsx` ya enruta ese modo a
//! `PracticeView`. El estado vive en Rust ([`PracticeState`]) para que los
//! atajos globales y los comandos compartan una única sesión.
//!
//! Deliberadamente NO se toca la ventana de vídeo (F4.11.3).

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder, WebviewUrl};

use crate::combos;
use crate::models::{Combo, PracticeCombo, PracticeMiniPos, PracticeStats};
use crate::storage;

/// Etiqueta estable de la ventana. Nunca se crean dos instancias.
pub const PRACTICE_LABEL: &str = "practice";
/// Evento con el combo visible (`{ combo, index, total }`).
pub const EVENT_PRACTICE_COMBO: &str = "practice-combo";
/// Evento con el estado de mini-tarjeta (`boolean`).
pub const EVENT_PRACTICE_MINI: &str = "practice-mini";

/// Alto de la tira completa, igual que Electron (`height: 64`).
const STRIP_HEIGHT: f64 = 64.0;
/// Tamaño máximo de la mini-tarjeta (Electron: `Math.min(300, screenW) x 52`).
const MINI_MAX_WIDTH: f64 = 300.0;
const MINI_HEIGHT: f64 = 52.0;
/// Separación de la mini-tarjeta respecto a la esquina por defecto.
const MINI_MARGIN: f64 = 8.0;
/// Espera antes de persistir la posición de la mini-tarjeta (`debounce` 400 ms).
const MOVE_DEBOUNCE: Duration = Duration::from_millis(400);

/// Sesión activa de práctica (equivalente a `pendingCombo` + `drillList` +
/// `drillIndex` del proceso main de Electron).
#[derive(Debug, Default)]
struct PracticeSession {
    combo: Option<Combo>,
    list: Vec<Combo>,
    index: i64,
    /// Espejo de `practiceMini` para el handler de movimiento (evita leer el
    /// disco en cada evento `Moved`).
    mini: bool,
}

impl PracticeSession {
    fn reset(&mut self) {
        self.combo = None;
        self.list.clear();
        self.index = -1;
        self.mini = false;
    }
}

/// Acumulador de `practiceStats` con marca de cambios pendientes de disco.
///
/// `current` se conserva entre cierres de ventana (igual que el memo de
/// módulo de Electron). `dirty` evita escrituras duplicadas: el cierre solo
/// escribe si hay segundos sin volcar y un segundo cierre es un no-op.
#[derive(Debug, Default)]
struct StatsTracker {
    current: Option<PracticeStats>,
    dirty: bool,
}

/// Estado gestionado por Tauri.
#[derive(Debug, Default)]
pub struct PracticeState {
    session: Mutex<PracticeSession>,
    stats: Mutex<StatsTracker>,
    /// Generación del último `Moved`: solo se persiste la posición final.
    move_generation: AtomicU64,
}

/// Resultado de `toggle-practice-position` (contrato heredado).
#[derive(Debug, Clone, Serialize)]
pub struct PracticePositionResult {
    pub ok: bool,
    pub position: String,
}

/// Vista reducida que consume `PracticeView` (`todaySeconds`, `streak`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PracticeStatsView {
    pub today_seconds: i64,
    pub streak: i64,
}

fn data_dir() -> Result<PathBuf, String> {
    storage::data_dir().map_err(|err| err.to_string())
}

fn lock_session(state: &PracticeState) -> Result<std::sync::MutexGuard<'_, PracticeSession>, String> {
    state
        .session
        .lock()
        .map_err(|_| "el estado de práctica quedó bloqueado".to_string())
}

fn lock_stats(
    state: &PracticeState,
) -> Result<std::sync::MutexGuard<'_, StatsTracker>, String> {
    state
        .stats
        .lock()
        .map_err(|_| "el estado de estadísticas quedó bloqueado".to_string())
}

// ---------------------------------------------------------------------------
// Lógica pura (probada sin Tauri)
// ---------------------------------------------------------------------------

/// Selecciona la lista de drill y el índice inicial.
///
/// Réplica de `openPracticeWindow` (`src/main/practiceWindow.ts:42-56`):
/// - Con caché no vacía, se usa como lista y se busca el combo por `id`.
/// - Si el `id` no está (combo personalizado o caché distinta), índice 0.
/// - Sin caché, la lista es solo el combo recibido.
pub(crate) fn drill_selection(
    cached: Option<Vec<Combo>>,
    combo: Combo,
) -> (Vec<Combo>, i64) {
    match cached {
        Some(list) if !list.is_empty() => {
            let index = list
                .iter()
                .position(|item| item.id == combo.id)
                .map(|position| position as i64)
                .unwrap_or(0);
            (list, index)
        }
        _ => (vec![combo], 0),
    }
}

/// Avanza el índice con módulo, como `navigatePractice`.
pub(crate) fn step_index(index: i64, total: usize, dir: i64) -> i64 {
    if total == 0 {
        return -1;
    }
    let len = total as i64;
    let dir = if dir == -1 { -1 } else { 1 };
    (index + dir + len) % len
}

/// Geometría de la mini-tarjeta. `work_*` están en píxeles lógicos (DIP).
pub(crate) fn mini_geometry(
    work_x: f64,
    work_y: f64,
    work_w: f64,
    work_h: f64,
    pos: &PracticeMiniPos,
) -> (f64, f64, f64, f64) {
    let width = work_w.min(MINI_MAX_WIDTH);
    let height = MINI_HEIGHT;
    let x = pos.x as f64;
    let y = pos.y as f64;
    // Misma comprobación de validez que `applyLayout` de Electron.
    let final_x = if x > work_x - width && x < work_x + work_w {
        x
    } else {
        work_x + work_w - width - MINI_MARGIN
    };
    let final_y = if y > work_y - height && y < work_y + work_h {
        y
    } else {
        work_y + MINI_MARGIN
    };
    (final_x, final_y, width, height)
}

/// Geometría de la tira completa, anclada al área de trabajo del monitor.
pub(crate) fn strip_geometry(
    work_x: f64,
    work_y: f64,
    work_w: f64,
    work_h: f64,
    position: &str,
) -> (f64, f64, f64, f64) {
    let y = if position == "bottom" {
        work_y + work_h - STRIP_HEIGHT
    } else {
        work_y
    };
    (work_x, y, work_w, STRIP_HEIGHT)
}

/// Aplica el cambio de día a las estadísticas.
///
/// Réplica de `liveStats` (`src/main/practiceWindow.ts:156-166`): la racha
/// continúa solo si la última fecha es ayer; si no, empieza en 1.
pub(crate) fn rollover_stats(
    stats: &PracticeStats,
    today: &str,
    yesterday: &str,
) -> PracticeStats {
    let mut next = stats.clone();
    if next.last_date.as_deref() != Some(today) {
        next.streak = Some(if next.last_date.as_deref() == Some(yesterday) {
            next.streak.unwrap_or(0) + 1
        } else {
            1
        });
        next.today_seconds = Some(0);
        next.last_date = Some(today.to_string());
    }
    next
}

/// Escribe `practiceStats` en `user-prefs.json` conservando el formato actual.
fn persist_stats(dir: &Path, stats: &PracticeStats) -> Result<(), String> {
    let value = serde_json::to_value(stats).map_err(|err| err.to_string())?;
    storage::write_pref_value(dir, "practiceStats", value).map_err(|err| err.to_string())
}

impl StatsTracker {
    fn load(&mut self, dir: &Path) -> Result<(), String> {
        if self.current.is_none() {
            let prefs = storage::load_user_prefs(dir).map_err(|err| err.to_string())?;
            self.current = Some(prefs.practice_stats);
            self.dirty = false;
        }
        Ok(())
    }

    /// Vista en memoria con cambio de día aplicado (sin escribir todavía).
    fn live(&mut self, dir: &Path, today: &str, yesterday: &str) -> Result<PracticeStats, String> {
        self.load(dir)?;
        let current = self.current.clone().unwrap_or_default();
        let next = rollover_stats(&current, today, yesterday);
        self.current = Some(next.clone());
        Ok(next)
    }

    /// Un latido = un segundo. Mantiene la escritura periódica (1 y cada 30)
    /// y deja `dirty` para que el cierre vuelque los segundos intermedios.
    fn heartbeat(&mut self, dir: &Path, today: &str, yesterday: &str) -> Result<(), String> {
        let mut next = self.live(dir, today, yesterday)?;
        next.today_seconds = Some(next.today_seconds.unwrap_or(0) + 1);
        let seconds = next.today_seconds.unwrap_or(0);
        self.current = Some(next.clone());
        self.dirty = true;
        if seconds == 1 || seconds % 30 == 0 {
            persist_stats(dir, &next)?;
            self.dirty = false;
        }
        Ok(())
    }

    /// Vuelca los segundos pendientes. Devuelve `true` solo si escribió:
    /// llamadas repetidas (cierre + Destroyed) no duplican escrituras ni
    /// incrementan el total.
    fn flush(&mut self, dir: &Path) -> Result<bool, String> {
        self.load(dir)?;
        if !self.dirty {
            return Ok(false);
        }
        let current = self.current.clone().unwrap_or_default();
        persist_stats(dir, &current)?;
        self.dirty = false;
        Ok(true)
    }
}

/// Fecha UTC (`YYYY-MM-DD`) desplazada `offset_days` respecto a hoy.
///
/// Electron usa `new Date().toISOString().slice(0, 10)`, es decir, UTC.
fn utc_date_key(offset_days: i64) -> String {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs() as i64)
        .unwrap_or(0);
    let days = seconds.div_euclid(86_400) + offset_days;
    date_key_from_days(days)
}

/// Conversión días-desde-1970 → fecha civil (algoritmo de Howard Hinnant).
pub(crate) fn date_key_from_days(days: i64) -> String {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if month <= 2 { year + 1 } else { year };
    format!("{year:04}-{month:02}-{day:02}")
}

// ---------------------------------------------------------------------------
// Geometría real (requiere ventana/monitor)
// ---------------------------------------------------------------------------

/// Área de trabajo del monitor principal en píxeles lógicos.
fn work_area_logical(monitor: &tauri::Monitor) -> (f64, f64, f64, f64) {
    let scale = monitor.scale_factor();
    let work = monitor.work_area();
    let position = work.position.to_logical::<f64>(scale);
    let size = work.size.to_logical::<f64>(scale);
    (position.x, position.y, size.width, size.height)
}

fn primary_work_area(app: &AppHandle) -> Result<(f64, f64, f64, f64), String> {
    let monitor = app
        .primary_monitor()
        .map_err(|err| format!("no se pudo consultar el monitor principal: {err}"))?
        .ok_or_else(|| "no hay un monitor principal disponible".to_string())?;
    Ok(work_area_logical(&monitor))
}

// ---------------------------------------------------------------------------
// Emisión y ciclo de vida de la ventana
// ---------------------------------------------------------------------------

fn payload(state: &PracticeState) -> Result<PracticeCombo, String> {
    let session = lock_session(state)?;
    Ok(PracticeCombo {
        combo: session.combo.clone(),
        index: session.index,
        total: session.list.len() as i64,
    })
}

fn emit_combo(app: &AppHandle, state: &PracticeState) -> Result<(), String> {
    let payload = payload(state)?;
    app.emit_to(PRACTICE_LABEL, EVENT_PRACTICE_COMBO, payload)
        .map_err(|err| format!("no se pudo emitir practice-combo: {err}"))
}

fn emit_mini(app: &AppHandle, mini: bool) -> Result<(), String> {
    app.emit_to(PRACTICE_LABEL, EVENT_PRACTICE_MINI, mini)
        .map_err(|err| format!("no se pudo emitir practice-mini: {err}"))
}

/// Crea la ventana si no existe; si ya existe, solo la muestra.
fn show_window(app: &AppHandle, state: &PracticeState) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(PRACTICE_LABEL) {
        window
            .show()
            .map_err(|err| format!("no se pudo mostrar la ventana de práctica: {err}"))?;
        return Ok(());
    }

    let dir = data_dir()?;
    let prefs = storage::load_user_prefs(&dir).map_err(|err| err.to_string())?;
    let (work_x, work_y, work_w, work_h) = primary_work_area(app)?;

    let (x, y, width, height) = if prefs.practice_mini {
        mini_geometry(work_x, work_y, work_w, work_h, &prefs.practice_mini_pos)
    } else {
        strip_geometry(
            work_x,
            work_y,
            work_w,
            work_h,
            &prefs.practice_position,
        )
    };

    {
        let mut session = lock_session(state)?;
        session.mini = prefs.practice_mini;
    }

    let mut builder = WebviewWindowBuilder::new(
        app,
        PRACTICE_LABEL,
        WebviewUrl::App("index.html?mode=practice".into()),
    )
    .title("Tekken 8 · Práctica")
    .inner_size(width, height)
    .position(x, y)
    .transparent(true)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .visible_on_all_workspaces(true);
    if let Some(dir) = storage::webview_data_dir().map_err(|err| err.to_string())? {
        builder = builder.data_directory(dir);
    }
    let window = builder
    .build()
    .map_err(|err| format!("no se pudo crear la ventana de práctica: {err}"))?;

    // La tira de práctica es siempre interactiva (no hereda click-through).
    let _ = window.set_ignore_cursor_events(false);
    attach_window_events(app, &window);
    window
        .show()
        .map_err(|err| format!("no se pudo mostrar la ventana de práctica: {err}"))?;
    Ok(())
}

/// Engancha los eventos de la ventana de práctica:
/// - `Moved` en mini-tarjeta: persiste `practiceMiniPos` con debounce.
/// - `Destroyed`: limpia la sesión (la ventana puede reabrirse).
fn attach_window_events(app: &AppHandle, window: &WebviewWindow) {
    let handle = app.clone();
    window.on_window_event(move |event| match event {
        tauri::WindowEvent::Moved(position) => {
            let state = handle.state::<PracticeState>();
            let mini = state
                .session
                .lock()
                .map(|session| session.mini)
                .unwrap_or(false);
            if !mini {
                return;
            }
            let generation = state.move_generation.fetch_add(1, Ordering::SeqCst) + 1;
            let physical = *position;
            let debounce_handle = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(MOVE_DEBOUNCE);
                let state = debounce_handle.state::<PracticeState>();
                if state.move_generation.load(Ordering::SeqCst) != generation {
                    return;
                }
                let scale = debounce_handle
                    .get_webview_window(PRACTICE_LABEL)
                    .and_then(|window| window.scale_factor().ok())
                    .unwrap_or(1.0);
                let logical = physical.to_logical::<f64>(scale);
                let Ok(dir) = storage::data_dir() else {
                    return;
                };
                let value = serde_json::json!({
                    "x": logical.x.round() as i64,
                    "y": logical.y.round() as i64,
                });
                let _ = storage::write_pref_value(&dir, "practiceMiniPos", value);
            });
        }
        tauri::WindowEvent::Destroyed => {
            let state = handle.state::<PracticeState>();
            if let Ok(mut session) = state.session.lock() {
                session.reset();
            };
            // Cierre o abandono ajeno a `close_practice`: volcar pendientes.
            if let Err(err) = flush_stats(&state) {
                eprintln!("[practice] no se pudo persistir practiceStats al cerrar: {err}");
            }
        }
        _ => {}
    });
}

/// Recoloca la ventana según `practiceMini` / `practicePosition` y emite el
/// nuevo estado de mini-tarjeta.
fn apply_layout(app: &AppHandle, state: &PracticeState) -> Result<(), String> {
    let Some(window) = app.get_webview_window(PRACTICE_LABEL) else {
        return Ok(());
    };
    let dir = data_dir()?;
    let prefs = storage::load_user_prefs(&dir).map_err(|err| err.to_string())?;
    let mini = prefs.practice_mini;
    let (work_x, work_y, work_w, work_h) = primary_work_area(app)?;

    let (x, y, width, height) = if mini {
        mini_geometry(work_x, work_y, work_w, work_h, &prefs.practice_mini_pos)
    } else {
        strip_geometry(
            work_x,
            work_y,
            work_w,
            work_h,
            &prefs.practice_position,
        )
    };

    window
        .set_size(tauri::LogicalSize::new(width, height))
        .map_err(|err| format!("no se pudo redimensionar la práctica: {err}"))?;
    window
        .set_position(tauri::LogicalPosition::new(x, y))
        .map_err(|err| format!("no se pudo recolocar la práctica: {err}"))?;

    {
        let mut session = lock_session(state)?;
        session.mini = mini;
    }
    emit_mini(app, mini)
}

// ---------------------------------------------------------------------------
// API pública usada por los comandos y los atajos
// ---------------------------------------------------------------------------

/// Abre (o actualiza) la ventana de práctica para un combo.
pub fn open(app: &AppHandle, state: &PracticeState, combo: Combo) -> Result<(), String> {
    let dir = data_dir()?;
    let cached = combos::load_cached_library(&dir, &combo.character)
        .map_err(|err| err.to_string())?
        .map(|library| library.combos);
    let (list, index) = drill_selection(cached, combo);

    {
        let mut session = lock_session(state)?;
        session.combo = list.get(index as usize).cloned();
        session.list = list;
        session.index = index;
        session.mini = storage::load_user_prefs(&dir)
            .map_err(|err| err.to_string())?
            .practice_mini;
    }

    show_window(app, state)?;
    // Si la ventana ya existía, `show_window` solo la muestra: hay que
    // transmitir el nuevo combo. En la primera apertura el renderer lo pide con
    // `get_pending_practice_combo`, así que un evento perdido no rompe nada.
    if app.get_webview_window(PRACTICE_LABEL).is_some() {
        emit_combo(app, state)?;
    }
    Ok(())
}

/// Cierra la ventana, limpia la sesión y persiste los segundos pendientes.
pub fn close(app: &AppHandle, state: &PracticeState) -> Result<(), String> {
    // Volcar antes de destruir la ventana; `Destroyed` volverá a llamar a
    // flush y será un no-op si ya se escribió.
    let flush_result = flush_stats(state);
    if let Ok(mut session) = state.session.lock() {
        session.reset();
    }
    if let Some(window) = app.get_webview_window(PRACTICE_LABEL) {
        window
            .close()
            .map_err(|err| format!("no se pudo cerrar la ventana de práctica: {err}"))?;
    }
    flush_result.map(|_| ())
}

/// Navega el drill (1 = siguiente, -1 = anterior). Sin ventana abierta es
/// inocuo, igual que `navigatePractice` de Electron.
pub fn navigate(app: &AppHandle, state: &PracticeState, dir: i64) -> Result<(), String> {
    if app.get_webview_window(PRACTICE_LABEL).is_none() {
        return Ok(());
    }
    {
        let mut session = lock_session(state)?;
        if session.list.is_empty() {
            return Ok(());
        }
        session.index = step_index(session.index, session.list.len(), dir);
        session.combo = session
            .list
            .get(session.index as usize)
            .cloned();
    }
    emit_combo(app, state)
}

/// Devuelve el combo pendiente para la ventana recién cargada.
pub fn pending_combo(state: &PracticeState) -> Result<PracticeCombo, String> {
    payload(state)
}

pub fn get_mini() -> Result<bool, String> {
    let dir = data_dir()?;
    Ok(storage::load_user_prefs(&dir)
        .map_err(|err| err.to_string())?
        .practice_mini)
}

/// Alterna mini-tarjeta y persiste la preferencia.
pub fn toggle_mini(app: &AppHandle, state: &PracticeState) -> Result<bool, String> {
    let dir = data_dir()?;
    let prefs = storage::load_user_prefs(&dir).map_err(|err| err.to_string())?;
    let next = !prefs.practice_mini;
    storage::write_pref_value(&dir, "practiceMini", Value::Bool(next))
        .map_err(|err| err.to_string())?;
    apply_layout(app, state)?;
    Ok(next)
}

/// Alterna arriba/abajo y recoloca la tira.
pub fn toggle_position(
    app: &AppHandle,
    state: &PracticeState,
) -> Result<PracticePositionResult, String> {
    let dir = data_dir()?;
    let prefs = storage::load_user_prefs(&dir).map_err(|err| err.to_string())?;
    let current = if prefs.practice_position == "bottom" {
        "bottom"
    } else {
        "top"
    };
    let next = if current == "top" { "bottom" } else { "top" };
    storage::write_pref_value(&dir, "practicePosition", Value::String(next.to_string()))
        .map_err(|err| err.to_string())?;

    if let Some(window) = app.get_webview_window(PRACTICE_LABEL) {
        if prefs.practice_mini {
            apply_layout(app, state)?;
        } else {
            let (work_x, work_y, work_w, work_h) = primary_work_area(app)?;
            let (x, y, width, height) =
                strip_geometry(work_x, work_y, work_w, work_h, next);
            window
                .set_size(tauri::LogicalSize::new(width, height))
                .map_err(|err| format!("no se pudo redimensionar la práctica: {err}"))?;
            window
                .set_position(tauri::LogicalPosition::new(x, y))
                .map_err(|err| format!("no se pudo recolocar la práctica: {err}"))?;
        }
    }

    Ok(PracticePositionResult {
        ok: true,
        position: next.to_string(),
    })
}

/// Lee las estadísticas aplicando el cambio de día si corresponde.
fn live_stats(state: &PracticeState, dir: &Path) -> Result<PracticeStats, String> {
    let mut guard = lock_stats(state)?;
    let today = utc_date_key(0);
    let yesterday = utc_date_key(-1);
    guard.live(dir, &today, &yesterday)
}

pub fn stats(state: &PracticeState) -> Result<PracticeStatsView, String> {
    let dir = data_dir()?;
    let live = live_stats(state, &dir)?;
    Ok(PracticeStatsView {
        today_seconds: live.today_seconds.unwrap_or(0),
        streak: live.streak.unwrap_or(0),
    })
}

/// Un latido = un segundo de práctica. Persiste en el primer segundo y cada
/// 30 para recuperación ante cierre inesperado; los segundos intermedios se
/// vuelcan al cerrar o abandonar la práctica mediante [`flush_stats`].
pub fn heartbeat(state: &PracticeState) -> Result<(), String> {
    let dir = data_dir()?;
    let mut guard = lock_stats(state)?;
    let today = utc_date_key(0);
    let yesterday = utc_date_key(-1);
    guard.heartbeat(&dir, &today, &yesterday)
}

/// Vuelca `practiceStats` pendientes al disco (cierre normal, abandono o
/// salida de la app). Es idempotente: sin cambios pendientes no escribe.
pub fn flush_stats(state: &PracticeState) -> Result<bool, String> {
    let dir = data_dir()?;
    let mut guard = lock_stats(state)?;
    guard.flush(&dir)
}

/// Cierra la práctica cuando la ventana principal desaparece. Se usa desde el
/// handler de `RunEvent`/`WindowEvent` de `lib.rs`.
pub fn close_if_open(app: &AppHandle) {
    // La salida del proceso puede no entregar `Destroyed` a tiempo: volcar
    // aquí también (idempotente gracias a `dirty`).
    if let Some(state) = app.try_state::<PracticeState>() {
        if let Err(err) = flush_stats(&state) {
            eprintln!("[practice] no se pudo persistir practiceStats al salir: {err}");
        }
    }
    if let Some(window) = app.get_webview_window(PRACTICE_LABEL) {
        let _ = window.close();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn combo(id: &str, character: &str) -> Combo {
        Combo {
            id: id.to_string(),
            notation: "df+2".to_string(),
            character: character.to_string(),
            ..Combo::default()
        }
    }

    #[test]
    fn drill_usa_cache_y_encuentra_el_combo_por_id() {
        let list = vec![combo("a", "Jin"), combo("b", "Jin"), combo("c", "Jin")];
        let (selected, index) = drill_selection(Some(list.clone()), combo("b", "Jin"));
        assert_eq!(selected.len(), 3);
        assert_eq!(index, 1);
    }

    #[test]
    fn drill_sin_coincidencia_empieza_en_el_primero() {
        let list = vec![combo("a", "Jin"), combo("b", "Jin")];
        let (selected, index) = drill_selection(Some(list), combo("zzz", "Jin"));
        assert_eq!(selected.len(), 2);
        assert_eq!(index, 0);
    }

    #[test]
    fn drill_sin_cache_usa_solo_el_combo_recibido() {
        let (selected, index) = drill_selection(None, combo("solo", "Kazuya"));
        assert_eq!(selected.len(), 1);
        assert_eq!(selected[0].id, "solo");
        assert_eq!(index, 0);
    }

    #[test]
    fn drill_con_cache_vacia_usa_solo_el_combo_recibido() {
        let (selected, index) = drill_selection(Some(Vec::new()), combo("solo", "Kazuya"));
        assert_eq!(selected.len(), 1);
        assert_eq!(index, 0);
    }

    #[test]
    fn step_index_es_circular_en_ambos_sentidos() {
        assert_eq!(step_index(0, 3, 1), 1);
        assert_eq!(step_index(2, 3, 1), 0);
        assert_eq!(step_index(0, 3, -1), 2);
        assert_eq!(step_index(1, 3, -1), 0);
        // Cualquier valor distinto de -1 se trata como avance.
        assert_eq!(step_index(0, 2, 7), 1);
        assert_eq!(step_index(0, 0, 1), -1);
    }

    #[test]
    fn mini_geometry_usa_la_posicion_guardada_si_es_valida() {
        let pos = PracticeMiniPos { x: 1200, y: 300 };
        let (x, y, w, h) = mini_geometry(0.0, 0.0, 1920.0, 1080.0, &pos);
        assert_eq!((x, y, w, h), (1200.0, 300.0, 300.0, 52.0));
    }

    #[test]
    fn mini_geometry_cae_en_la_esquina_superior_derecha_si_la_posicion_no_es_valida() {
        let pos = PracticeMiniPos {
            x: -4_000,
            y: -4_000,
        };
        let (x, y, w, h) = mini_geometry(0.0, 0.0, 1920.0, 1080.0, &pos);
        assert_eq!(x, 1920.0 - 300.0 - 8.0);
        assert_eq!(y, 8.0);
        assert_eq!((w, h), (300.0, 52.0));
    }

    #[test]
    fn mini_geometry_replica_la_peculiaridad_de_electron_con_posicion_cero() {
        // Electron considera válida `{x:0,y:0}` (el valor por defecto) porque
        // cumple `pos.x > workX - w`. Se replica para no cambiar el
        // comportamiento observable de la mini-tarjeta.
        let pos = PracticeMiniPos { x: 0, y: 0 };
        let (x, y, _, _) = mini_geometry(0.0, 0.0, 1920.0, 1080.0, &pos);
        assert_eq!((x, y), (0.0, 0.0));
    }

    #[test]
    fn mini_geometry_respeta_el_origen_del_area_de_trabajo() {
        let pos = PracticeMiniPos { x: -5000, y: -5000 };
        let (x, y, w, _h) = mini_geometry(0.0, 40.0, 1600.0, 860.0, &pos);
        assert_eq!(x, 1600.0 - 300.0 - 8.0);
        assert_eq!(y, 40.0 + 8.0);
        assert_eq!(w, 300.0);
    }

    #[test]
    fn strip_geometry_ancla_arriba_o_abajo() {
        let (x, y, w, h) = strip_geometry(0.0, 0.0, 1920.0, 1040.0, "top");
        assert_eq!((x, y, w, h), (0.0, 0.0, 1920.0, 64.0));
        let (x, y, w, h) = strip_geometry(0.0, 0.0, 1920.0, 1040.0, "bottom");
        assert_eq!((x, y, w, h), (0.0, 1040.0 - 64.0, 1920.0, 64.0));
        // Cualquier valor desconocido se trata como arriba.
        let (_, y, _, _) = strip_geometry(0.0, 0.0, 1920.0, 1040.0, "lateral");
        assert_eq!(y, 0.0);
    }

    #[test]
    fn rollover_mismo_dia_no_cambia_nada() {
        let stats = PracticeStats {
            last_date: Some("2026-12-04".to_string()),
            streak: Some(5),
            today_seconds: Some(120),
        };
        let next = rollover_stats(&stats, "2026-12-04", "2026-12-03");
        assert_eq!(next.streak, Some(5));
        assert_eq!(next.today_seconds, Some(120));
    }

    #[test]
    fn rollover_dia_nuevo_continua_la_racha_si_ayer_se_practico() {
        let stats = PracticeStats {
            last_date: Some("2026-12-03".to_string()),
            streak: Some(5),
            today_seconds: Some(120),
        };
        let next = rollover_stats(&stats, "2026-12-04", "2026-12-03");
        assert_eq!(next.streak, Some(6));
        assert_eq!(next.today_seconds, Some(0));
        assert_eq!(next.last_date.as_deref(), Some("2026-12-04"));
    }

    #[test]
    fn rollover_dia_nuevo_reinicia_la_racha_si_se_salto_un_dia() {
        let stats = PracticeStats {
            last_date: Some("2026-12-01".to_string()),
            streak: Some(9),
            today_seconds: Some(300),
        };
        let next = rollover_stats(&stats, "2026-12-04", "2026-12-03");
        assert_eq!(next.streak, Some(1));
        assert_eq!(next.today_seconds, Some(0));
    }

    #[test]
    fn rollover_sin_datos_previos_empieza_en_uno() {
        let next = rollover_stats(&PracticeStats::default(), "2026-12-04", "2026-12-03");
        assert_eq!(next.streak, Some(1));
        assert_eq!(next.today_seconds, Some(0));
        assert_eq!(next.last_date.as_deref(), Some("2026-12-04"));
    }

    #[test]
    fn date_key_from_days_coincide_con_iso_utc() {
        assert_eq!(date_key_from_days(0), "1970-01-01");
        assert_eq!(date_key_from_days(19_723), "2024-01-01");
        // 2026-12-04 (fecha de la fase).
        assert_eq!(date_key_from_days(20_791), "2026-12-04");
    }

    #[test]
    fn practice_combo_serializa_camel_case() {
        let payload = PracticeCombo {
            combo: Some(combo("a", "Jin")),
            index: 1,
            total: 3,
        };
        let value = serde_json::to_value(payload).unwrap();
        assert_eq!(value["index"], 1);
        assert_eq!(value["total"], 3);
        assert_eq!(value["combo"]["character"], "Jin");
    }

    #[test]
    fn practice_stats_view_serializa_camel_case() {
        let value = serde_json::to_value(PracticeStatsView {
            today_seconds: 42,
            streak: 3,
        })
        .unwrap();
        assert_eq!(value["todaySeconds"], 42);
        assert_eq!(value["streak"], 3);
    }

    #[test]
    fn session_reset_limpia_el_drill() {
        let mut session = PracticeSession {
            combo: Some(combo("a", "Jin")),
            list: vec![combo("a", "Jin")],
            index: 0,
            mini: true,
        };
        session.reset();
        assert!(session.combo.is_none());
        assert!(session.list.is_empty());
        assert_eq!(session.index, -1);
        assert!(!session.mini);
    }

    // -----------------------------------------------------------------------
    // F7.4.1-O1: persistencia de practiceStats con reloj controlado y
    // latidos simulados (1 latido = 1 s). Directorios temporales aislados.
    // -----------------------------------------------------------------------

    struct TempDir(PathBuf);

    impl TempDir {
        fn new(tag: &str) -> Self {
            static COUNTER: AtomicU64 = AtomicU64::new(0);
            let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
            let path = std::env::temp_dir().join(format!(
                "t8co-f741-o1-{}-{}-{}",
                std::process::id(),
                tag,
                seq
            ));
            std::fs::create_dir_all(&path).expect("crear directorio temporal");
            TempDir(path)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    const TODAY: &str = "2026-12-26";
    const YESTERDAY: &str = "2026-12-25";

    fn beat_n(tracker: &mut StatsTracker, dir: &Path, ticks: usize) {
        for _ in 0..ticks {
            tracker.heartbeat(dir, TODAY, YESTERDAY).unwrap();
        }
    }

    fn persisted(dir: &Path) -> PracticeStats {
        storage::load_user_prefs(dir).unwrap().practice_stats
    }

    #[test]
    fn o1_sesion_menor_de_30s_persiste_al_cerrar() {
        let tmp = TempDir::new("short");
        let mut tracker = StatsTracker::default();
        beat_n(&mut tracker, tmp.path(), 18);

        // El latido periódico solo escribió el segundo 1.
        assert_eq!(persisted(tmp.path()).today_seconds, Some(1));
        // Cierre normal: vuelca los segundos pendientes.
        assert!(tracker.flush(tmp.path()).unwrap());

        let disk = persisted(tmp.path());
        assert_eq!(disk.today_seconds, Some(18));
        assert_eq!(disk.streak, Some(1));
        assert_eq!(disk.last_date.as_deref(), Some(TODAY));
    }

    #[test]
    fn o1_sesion_mayor_de_30s_persiste_total_al_cerrar() {
        let tmp = TempDir::new("long");
        let mut tracker = StatsTracker::default();
        beat_n(&mut tracker, tmp.path(), 45);

        assert_eq!(persisted(tmp.path()).today_seconds, Some(30));
        assert!(tracker.flush(tmp.path()).unwrap());
        assert_eq!(persisted(tmp.path()).today_seconds, Some(45));
    }

    #[test]
    fn o1_cierre_normal_repetido_no_duplica_escritura_ni_segundos() {
        let tmp = TempDir::new("repeat-close");
        let mut tracker = StatsTracker::default();
        beat_n(&mut tracker, tmp.path(), 12);

        assert!(tracker.flush(tmp.path()).unwrap());
        assert_eq!(persisted(tmp.path()).today_seconds, Some(12));

        // Segundo cierre (Destroyed tras close_practice): sin pendientes.
        assert!(!tracker.flush(tmp.path()).unwrap());
        assert_eq!(persisted(tmp.path()).today_seconds, Some(12));

        // Reabrir y sumar más: el total continúa, no se duplica.
        beat_n(&mut tracker, tmp.path(), 3);
        assert!(tracker.flush(tmp.path()).unwrap());
        assert_eq!(persisted(tmp.path()).today_seconds, Some(15));
    }

    #[test]
    fn o1_abandono_volca_pendientes_y_es_idempotente() {
        let tmp = TempDir::new("abandon");
        let mut tracker = StatsTracker::default();
        beat_n(&mut tracker, tmp.path(), 7);

        // Ruta de abandono (Destroyed / close_if_open): volcar pendientes.
        assert!(tracker.flush(tmp.path()).unwrap());
        assert_eq!(persisted(tmp.path()).today_seconds, Some(7));
        assert!(!tracker.flush(tmp.path()).unwrap());
        assert_eq!(persisted(tmp.path()).today_seconds, Some(7));
    }

    #[test]
    fn o1_reinicio_recupera_y_continua_sin_perdida() {
        let tmp = TempDir::new("restart");
        let mut first = StatsTracker::default();
        beat_n(&mut first, tmp.path(), 12);
        assert!(first.flush(tmp.path()).unwrap());

        // Nuevo estado (reinicio): carga de disco y sigue acumulando.
        let mut second = StatsTracker::default();
        let live = second.live(tmp.path(), TODAY, YESTERDAY).unwrap();
        assert_eq!(live.today_seconds, Some(12));
        beat_n(&mut second, tmp.path(), 3);
        assert!(second.flush(tmp.path()).unwrap());
        assert_eq!(persisted(tmp.path()).today_seconds, Some(15));
    }

    #[test]
    fn o1_cambio_de_dia_con_reloj_controlado_conserva_racha() {
        let tmp = TempDir::new("midnight");
        let mut tracker = StatsTracker::default();
        for _ in 0..4 {
            tracker
                .heartbeat(tmp.path(), "2026-12-25", "2026-12-24")
                .unwrap();
        }
        assert!(tracker.flush(tmp.path()).unwrap());
        assert_eq!(persisted(tmp.path()).today_seconds, Some(4));
        assert_eq!(persisted(tmp.path()).last_date.as_deref(), Some("2026-12-25"));

        // Reloj controlado: siguiente día UTC.
        for _ in 0..5 {
            tracker.heartbeat(tmp.path(), TODAY, YESTERDAY).unwrap();
        }
        assert!(tracker.flush(tmp.path()).unwrap());
        let disk = persisted(tmp.path());
        assert_eq!(disk.last_date.as_deref(), Some(TODAY));
        assert_eq!(disk.streak, Some(2));
        assert_eq!(disk.today_seconds, Some(5));
    }

    #[test]
    fn o1_error_de_escritura_no_pierde_segundos_y_reintenta_al_cerrar() {
        let tmp = TempDir::new("write-error");
        let mut tracker = StatsTracker::default();
        // Carga inicial válida (archivo inexistente) antes de bloquear escritura.
        tracker.live(tmp.path(), TODAY, YESTERDAY).unwrap();
        // Bloquea user-prefs.json como directorio para forzar error de escritura.
        let prefs_path = storage::user_prefs_path(tmp.path());
        std::fs::create_dir(&prefs_path).unwrap();

        // Los latidos conservan el total en memoria aunque falle el disco.
        let _ = tracker.heartbeat(tmp.path(), TODAY, YESTERDAY);
        tracker.heartbeat(tmp.path(), TODAY, YESTERDAY).unwrap();
        tracker.heartbeat(tmp.path(), TODAY, YESTERDAY).unwrap();
        assert_eq!(
            tracker.current.as_ref().unwrap().today_seconds,
            Some(3)
        );

        std::fs::remove_dir(&prefs_path).unwrap();
        assert!(tracker.flush(tmp.path()).unwrap());
        assert_eq!(persisted(tmp.path()).today_seconds, Some(3));
    }
}
