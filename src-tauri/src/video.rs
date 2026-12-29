//! Ventana de vídeo (F4.11.3).
//! Migración funcional de `src/main/videoWindow.ts` del proyecto heredado.
//! Ventana flotante always-on-top que muestra un vídeo YouTube embebido.
//! La ventana se crea con `WebviewWindowBuilder` sobre la página del renderer
//! (`index.html?mode=video`). `App.tsx` ya enruta `?mode=video` a `VideoView`.
//! El estado vive en Rust (`VideoState`) para compartir entre comandos y atajos.

use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder, WebviewUrl};
use crate::storage;

/// Etiqueta estable de la ventana. Nunca se crean dos instancias.
pub const VIDEO_LABEL: &str = "video";
/// Evento con la URL de vídeo (`string`).
pub const EVENT_VIDEO_URL: &str = "video-url";

/// Altura mínima de la ventana vídeo (32 px de barra + 16:9 de 560).
const MIN_HEIGHT: f64 = 32.0;
/// Anchura fija del reproductor YouTube.
const PLAYER_W: f64 = 560.0;
/// Relación de aspecto 16:9.
const ASPECT_RATIO: f64 = 16.0 / 9.0;
/// Altura derivada del ancho fijo.
const PLAYER_H: f64 = PLAYER_W / ASPECT_RATIO; // 352.0

/// Estado gestionado por Tauri.
#[derive(Debug, Default)]
pub struct VideoState {
    /// Referencia débil a la ventana (usada por handlers).
    window_label: String,
    /// URL pendiente a enviar al renderizado tras carga.
    pending_url: std::sync::Mutex<Option<String>>,
    /// Bandera de si el servidor local está activo.
    server_active: AtomicBool,
}

impl VideoState {
    fn new(label: &str) -> Self {
        Self {
            window_label: label.to_string(),
            pending_url: std::sync::Mutex::new(None),
            server_active: AtomicBool::new(false),
        }
    }

    fn set_pending_url(&self, url: Option<String>) {
        if let Ok(mut guard) = self.pending_url.lock() {
            *guard = url;
        }
    }

    fn take_pending_url(&self) -> Option<String> {
        let mut guard = self.pending_url.lock().expect("lock poisoning");
        guard.take()
    }
}

impl VideoState {
    fn set_server_active(&self, active: bool) {
        self.server_active.store(active, Ordering::SeqCst);
    }

    fn is_server_active(&self) -> bool {
        self.server_active.load(Ordering::SeqCst)
    }
}

/// Abre (o actualiza) la ventana de vídeo para una URL.
pub fn open(app: &AppHandle, state: &VideoState, url: String) -> Result<(), String> {
    // Validar URL
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("URL debe comenzar con http:// o https://".to_string());
    }

    if let Some(window) = app.get_webview_window(VIDEO_LABEL) {
        // Ventana existente: emitir evento con la URL y mostrar
        let _ = window.emit(EVENT_VIDEO_URL, &url);
        window
            .show()
            .map_err(|err| format!("no se pudo mostrar la ventana de vídeo: {err}"))?;
        return Ok(());
    }

    // F4.11.9 - guardar la URL como pendiente ANTES de crear la ventana: el
    // evento `video-url` puede emitirse antes de que el renderer se suscriba
    // (primera apertura) y se perdería; `get_pending_video` lo cubre.
    state.set_pending_url(Some(url.clone()));

    let mut builder = WebviewWindowBuilder::new(
        app,
        VIDEO_LABEL,
        WebviewUrl::App("index.html?mode=video".into()),
    )
    .title("Tekken 8 · Vídeo")
    .transparent(true)
    .decorations(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .resizable(true)
    .shadow(true)
    .focusable(false)
    .visible_on_all_workspaces(true);
    if let Some(dir) = storage::webview_data_dir().map_err(|err| err.to_string())? {
        builder = builder.data_directory(dir);
    }
    let window = builder
    .build()
    .map_err(|err| format!("no se pudo crear la ventana de vídeo: {err}"))?;

    // Siempre en primer plano
    window
        .set_always_on_top(true)
        .map_err(|err| format!("no se pudo fijar always-on-top: {err}"))?;

    window
        .show()
        .map_err(|err| format!("no se pudo mostrar la ventana de vídeo: {err}"))?;

    // Enviar URL inmediatamente para que el renderer pueda mostrarlo si ya está cargado
    let _ = window.emit(EVENT_VIDEO_URL, &url);

    Ok(())
}

/// Cierra la ventana y limpia el estado.
pub fn close(app: &AppHandle, state: &VideoState) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(VIDEO_LABEL) {
        if state.is_server_active() {
            state.set_server_active(false);
        }
        window
            .close()
            .map_err(|err| format!("no se pudo cerrar la ventana de vídeo: {err}"))?;
    }

    // Limpiar estado
    if let Ok(mut guard) = state.pending_url.lock() {
        *guard = None;
    }

    Ok(())
}

/// Devuelve la URL pendiente que el renderer solicitó al cargar la ventana.
pub fn pending_video(state: &VideoState) -> Result<Option<String>, String> {
    Ok(state.take_pending_url())
}

/// Alternancia del estado del servidor local (útil para que el renderer lo consulte).
pub fn set_server_active_state(app: &AppHandle, state: &VideoState, active: bool) -> Result<(), String> {
    state.set_server_active(active);

    if let Some(window) = app.get_webview_window(VIDEO_LABEL) {
        let _ = window.emit("server-active", serde_json::json!({ "serverActive": active }));
    }
    Ok(())
}

/// Geometría de la ventana vídeo (ancho fijo 560, altura proporcional 16:9 + barra).
fn video_geometry(
    work_w: f64,
    work_h: f64,
) -> (f64, f64, f64, f64) {
    let width = PLAYER_W.min(work_w);
    let height = (PLAYER_H + MIN_HEIGHT).min(work_h);
    let x = (work_w - width) / 2.0;
    let y = (work_h - height) / 2.0;
    (x, y, width, height)
}

/// Área de trabajo del monitor principal.
fn primary_work_area(app: &AppHandle) -> Result<(f64, f64, f64, f64), String> {
    let monitor = app
        .primary_monitor()
        .map_err(|err| format!("no se pudo consultar el monitor principal: {err}"))?
        .ok_or_else(|| "no hay un monitor principal disponible".to_string())?;
    let scale = monitor.scale_factor();
    let work = monitor.work_area();
    let position = work.position.to_logical::<f64>(scale);
    let size = work.size.to_logical::<f64>(scale);
    Ok((position.x, position.y, size.width, size.height))
}

// ---------------------------------------------------------------------------
// API pública usada por los comandos y los atajos
// ---------------------------------------------------------------------------

/// Abre la ventana de vídeo con una URL.
pub fn open_video(app: &AppHandle, state: &VideoState, url: String) -> Result<(), String> {
    open(app, state, url)
}

/// Cierra la ventana de vídeo y limpia el estado.
pub fn close_video(app: &AppHandle, state: &VideoState) -> Result<(), String> {
    close(app, state)
}

/// URL pendiente para el renderizado.
pub fn get_pending_video(state: &VideoState) -> Result<Option<String>, String> {
    pending_video(state)
}

/// Enlace externo (abre URL en el navegador del usuario).
/// Valida que una URL externa use http(s). Función pura y testeable.
pub fn validate_external_url(url: &str) -> Result<(), String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("URL debe comenzar con http:// o https://".to_string());
    }
    Ok(())
}

/// F4.21-D: abre de verdad la URL en el navegador del sistema.
///
/// Antes solo emitía `open-external` a la ventana de vídeo (que nadie
/// escuchaba), así que el botón «Conectar Discord» no abría nada. El `app` se
/// conserva en la firma por compatibilidad con los llamadores existentes.
pub fn open_external_url(_app: &AppHandle, url: String) -> Result<(), String> {
    validate_external_url(&url)?;
    crate::win32::shell_open(&url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn video_geometry_centrado() {
        let (x, y, w, h) = video_geometry(1920.0, 1080.0);
        // PLAYER_H = 560 / (16/9) = 315, height = 315 + 32 = 347
        // x = (1920 - 560) / 2 = 680, y = (1080 - 347) / 2 = 366.5
        assert!((x - 680.0).abs() < 1.0);
        assert!((y - 366.5).abs() < 1.0);
        assert!((w - 560.0).abs() < 1.0);
        assert!((h - 347.0).abs() < 1.0);
    }

    #[test]
    fn video_geometry_no_excede_el_monitor() {
        let (x, y, w, h) = video_geometry(800.0, 600.0);
        assert!(w <= 800.0);
        assert!(h <= 600.0);
        assert!(x >= 0.0);
        assert!(y >= 0.0);
    }

    #[test]
    fn pending_url_cycle() {
        let state = VideoState::new("video");
        assert!(state.take_pending_url().is_none());
        state.set_pending_url(Some("http://example.com/video".to_string()));
        assert_eq!(
            state.take_pending_url(),
            Some("http://example.com/video".to_string())
        );
        assert!(state.take_pending_url().is_none());
    }

    // F4.21-D: solo se valida el esquema; abrir el navegador no se prueba.
    #[test]
    fn valida_urls_externas() {
        assert!(validate_external_url("https://discord.com/oauth2/authorize?client_id=1").is_ok());
        assert!(validate_external_url("http://127.0.0.1/callback").is_ok());
        assert!(validate_external_url("file:///C:/Windows/System32").is_err());
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("").is_err());
    }
}