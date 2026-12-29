//! F4.36 — Reinicio del estado de permiso de micrófono guardado por WebView2.
//!
//! WebView2 persiste en el perfil la última decisión (`Allow`/`Deny`) por tipo de
//! permiso y origen. Mientras existe una decisión guardada, el evento nativo
//! `PermissionRequested` **no vuelve a emitirse**, de modo que ni wry ni el
//! callback de Tauri llegan a ejecutarse (comportamiento documentado por
//! Microsoft: WebView2Feedback #2672 y `ICoreWebView2Profile4::SetPermissionState`).
//!
//! Este módulo reinicia **únicamente** el estado guardado de `MICROPHONE` para
//! el origen propio de la aplicación a `COREWEBVIEW2_PERMISSION_STATE_DEFAULT`
//! (equivale a borrar la decisión persistida y volver al comportamiento por
//! defecto). No concede permisos: la siguiente petición vuelve a pasar por el
//! callback de Tauri, que aplica la política vigente (solo micrófono en la
//! ventana `main`).
//!
//! No se toca el perfil en disco ni se modifica ninguna otra preferencia.

/// Orígenes propios admitidos (producción y desarrollo de Tauri).
pub const ALLOWED_ORIGINS: [&str; 4] = [
    "http://tauri.localhost",
    "https://tauri.localhost",
    "http://localhost:1420",
    "http://127.0.0.1:1420",
];

/// Solo se admite el origen propio de la aplicación; nunca un origen arbitrario.
pub fn is_allowed_origin(origin: &str) -> bool {
    ALLOWED_ORIGINS.contains(&origin)
}

#[cfg(windows)]
pub fn reset_microphone_permission(
    webview_window: &tauri::WebviewWindow,
    origin: String,
) -> Result<(), String> {
    use std::sync::mpsc;
    use std::time::Duration;
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_PERMISSION_KIND_MICROPHONE, COREWEBVIEW2_PERMISSION_STATE_DEFAULT,
        ICoreWebView2Profile4, ICoreWebView2_13,
    };
    use webview2_com::SetPermissionStateCompletedHandler;
    use windows_core::{Interface, HSTRING};

    if !is_allowed_origin(&origin) {
        crate::micdiag::record("perm-reset", "origen no admitido");
        return Err("origen no admitido para reiniciar el permiso".to_string());
    }

    let (tx, rx) = mpsc::channel::<i32>();
    let origin_log = origin.clone();

    webview_window
        .with_webview(move |platform| {
            let sender = tx.clone();
            let fail = |code: i32| {
                let _ = sender.send(code);
            };

            let controller = platform.controller();
            let core = match unsafe { controller.CoreWebView2() } {
                Ok(core) => core,
                Err(err) => {
                    fail(err.code().0);
                    return;
                }
            };
            let profile = match core.cast::<ICoreWebView2_13>()
                .and_then(|webview13| unsafe { webview13.Profile() })
            {
                Ok(profile) => profile,
                Err(err) => {
                    fail(err.code().0);
                    return;
                }
            };
            let profile4 = match profile.cast::<ICoreWebView2Profile4>() {
                Ok(profile4) => profile4,
                Err(err) => {
                    fail(err.code().0);
                    return;
                }
            };

            let handler = SetPermissionStateCompletedHandler::create(Box::new(move |result| {
                let code = match result {
                    Ok(()) => 0,
                    Err(err) => err.code().0,
                };
                let _ = tx.send(code);
                Ok(())
            }));
            let call = unsafe {
                profile4.SetPermissionState(
                    COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                    &HSTRING::from(origin.as_str()),
                    COREWEBVIEW2_PERMISSION_STATE_DEFAULT,
                    &handler,
                )
            };
            if let Err(err) = call {
                fail(err.code().0);
            }
        })
        .map_err(|err| format!("with_webview: {err}"))?;

    match rx.recv_timeout(Duration::from_secs(4)) {
        Ok(0) => {
            crate::micdiag::record("perm-reset", &format!("origen={origin_log} estado=DEFAULT ok"));
            Ok(())
        }
        Ok(code) => {
            crate::micdiag::record(
                "perm-reset",
                &format!("origen={origin_log} error=0x{:08X}", code as u32),
            );
            Err(format!("SetPermissionState error 0x{:08X}", code as u32))
        }
        Err(_) => {
            crate::micdiag::record("perm-reset", "sin respuesta de WebView2");
            Err("sin respuesta de WebView2".to_string())
        }
    }
}

#[cfg(not(windows))]
pub fn reset_microphone_permission(
    _webview_window: &tauri::WebviewWindow,
    _origin: String,
) -> Result<(), String> {
    Err("solo disponible en Windows".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn solo_admite_origenes_propios() {
        assert!(is_allowed_origin("http://tauri.localhost"));
        assert!(is_allowed_origin("https://tauri.localhost"));
        assert!(is_allowed_origin("http://localhost:1420"));
        assert!(is_allowed_origin("http://127.0.0.1:1420"));
        assert!(!is_allowed_origin("https://example.com"));
        assert!(!is_allowed_origin("http://tauri.localhost.evil.com"));
        assert!(!is_allowed_origin("http://tauri.localhost/"));
        assert!(!is_allowed_origin(""));
    }
}
