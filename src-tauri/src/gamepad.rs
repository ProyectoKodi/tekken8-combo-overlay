// Lectura del mando Xbox (XInput) aunque la ventana de Tekken tenga el foco.
// Sondea el primer mando conectado y emite a las ventanas del mando y de
// práctica cuando cambia el estado (y un latido cada 500 ms para las ventanas
// abiertas después). Sin crates: XInput es una DLL del sistema.
use serde::Serialize;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

/// Evento con el estado del mando (`GamepadPayload`).
pub const EVENT_GAMEPAD_STATE: &str = "gamepad-state";
/// Ventana flotante del mando, abajo en el centro de la pantalla.
pub const GAMEPAD_LABEL: &str = "gamepad";
/// Tecla que muestra u oculta la ventana del mando.
/// shortcut: fija y no configurable; añadirla a `hotkeys.rs` si se necesita cambiarla.
const TOGGLE_ACCELERATOR: &str = "F4";
const POLL_MS: u64 = 16;
const HEARTBEAT_MS: u128 = 500;
/// Tamaño lógico de la ventana y separación con el borde inferior.
const WINDOW_W: f64 = 340.0;
const WINDOW_H: f64 = 170.0;
const BOTTOM_MARGIN: f64 = 40.0;

#[derive(Serialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct GamepadPayload {
    pub connected: bool,
    /// Máscara de botones XInput (`XINPUT_GAMEPAD_*`).
    pub buttons: u16,
    pub left_trigger: u8,
    pub right_trigger: u8,
    pub stick_lx: i16,
    pub stick_ly: i16,
    pub stick_rx: i16,
    pub stick_ry: i16,
}

impl GamepadPayload {
    fn disconnected() -> Self {
        Self {
            connected: false,
            buttons: 0,
            left_trigger: 0,
            right_trigger: 0,
            stick_lx: 0,
            stick_ly: 0,
            stick_rx: 0,
            stick_ry: 0,
        }
    }
}

/// Registra F4 como atajo global que muestra u oculta la ventana del mando.
pub fn register_toggle(app: &AppHandle) -> Result<(), String> {
    app.global_shortcut()
        .on_shortcut(TOGGLE_ACCELERATOR, |handle, _shortcut, event| {
            if event.state != ShortcutState::Pressed {
                return;
            }
            if let Err(err) = toggle_window(handle) {
                eprintln!("[gamepad] no se pudo alternar la ventana del mando: {err}");
            }
        })
        .map_err(|err| err.to_string())
}

/// Muestra la ventana del mando si está oculta y la cierra si ya está abierta.
pub fn toggle_window(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(GAMEPAD_LABEL) {
        return window.close().map_err(|err| err.to_string());
    }
    let monitor = app
        .primary_monitor()
        .map_err(|err| err.to_string())?
        .ok_or("no hay monitor principal")?;
    let scale = monitor.scale_factor();
    let (w, h) = (WINDOW_W * scale, WINDOW_H * scale);
    let area = monitor.size();
    let origin = monitor.position();
    let x = origin.x + ((area.width as f64 - w) / 2.0).round() as i32;
    let y = origin.y + (area.height as f64 - h - BOTTOM_MARGIN * scale).round() as i32;

    let mut builder = WebviewWindowBuilder::new(
        app,
        GAMEPAD_LABEL,
        WebviewUrl::App("index.html?mode=gamepad".into()),
    )
    .title("Tekken 8 · Mando")
    .inner_size(WINDOW_W, WINDOW_H)
    .transparent(true)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(false)
    .shadow(false)
    .focused(false)
    .visible_on_all_workspaces(true);
    if let Some(dir) = crate::storage::webview_data_dir().map_err(|err| err.to_string())? {
        builder = builder.data_directory(dir);
    }
    let window = builder
        .build()
        .map_err(|err| format!("no se pudo crear la ventana del mando: {err}"))?;
    // Solo muestra el mando: los clics pasan al juego que hay debajo.
    let _ = window.set_ignore_cursor_events(true);
    window
        .set_position(tauri::PhysicalPosition::new(x, y))
        .map_err(|err| err.to_string())?;
    window.show().map_err(|err| err.to_string())
}

/// Arranca el sondeo en un hilo de fondo. No hace nada fuera de Windows.
#[cfg(windows)]
pub fn start(app: AppHandle) {
    std::thread::spawn(move || imp::poll_loop(app));
}

#[cfg(not(windows))]
pub fn start(_app: AppHandle) {}

#[cfg(windows)]
mod imp {
    use super::*;
    use crate::practice::PRACTICE_LABEL;
    use std::time::{Duration, Instant};
    use tauri::Emitter;

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct XInputGamepad {
        w_buttons: u16,
        b_left_trigger: u8,
        b_right_trigger: u8,
        s_thumb_lx: i16,
        s_thumb_ly: i16,
        s_thumb_rx: i16,
        s_thumb_ry: i16,
    }

    #[repr(C)]
    #[derive(Clone, Copy, Default)]
    struct XInputState {
        dw_packet_number: u32,
        gamepad: XInputGamepad,
    }

    #[link(name = "xinput")]
    extern "system" {
        fn XInputGetState(user_index: u32, state: *mut XInputState) -> u32;
    }

    /// Lee el primer mando conectado. `None` si no hay ninguno.
    fn read_first() -> Option<XInputState> {
        for index in 0..4u32 {
            let mut state = XInputState::default();
            // SAFETY: `state` es un XInputState válido y escribible; XInput solo lo escribe.
            let status = unsafe { XInputGetState(index, &mut state) };
            if status == 0 {
                return Some(state);
            }
        }
        None
    }

    fn to_payload(state: &XInputState) -> GamepadPayload {
        GamepadPayload {
            connected: true,
            buttons: state.gamepad.w_buttons,
            left_trigger: state.gamepad.b_left_trigger,
            right_trigger: state.gamepad.b_right_trigger,
            stick_lx: state.gamepad.s_thumb_lx,
            stick_ly: state.gamepad.s_thumb_ly,
            stick_rx: state.gamepad.s_thumb_rx,
            stick_ry: state.gamepad.s_thumb_ry,
        }
    }

    pub fn poll_loop(app: AppHandle) {
        let mut last: Option<GamepadPayload> = None;
        let mut last_sent = Instant::now();
        loop {
            let next = read_first().map(|s| to_payload(&s)).unwrap_or_else(GamepadPayload::disconnected);
            let changed = last.as_ref() != Some(&next);
            // El latido reenvía el estado para que una ventana recién abierta no se quede atenuada.
            if changed || last_sent.elapsed().as_millis() >= HEARTBEAT_MS {
                // Las ventanas pueden estar cerradas: el error se ignora.
                let _ = app.emit_to(PRACTICE_LABEL, EVENT_GAMEPAD_STATE, next.clone());
                let _ = app.emit_to(GAMEPAD_LABEL, EVENT_GAMEPAD_STATE, next.clone());
                last_sent = Instant::now();
            }
            last = Some(next);
            std::thread::sleep(Duration::from_millis(POLL_MS));
        }
    }
}
