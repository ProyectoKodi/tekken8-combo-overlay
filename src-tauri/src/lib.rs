//! Scaffolding inicial de la migración a Tauri v2 (F3).
//! Sin funcionalidades de negocio aún (F4+).

pub mod combos;
pub mod commands;
pub mod discord;
pub mod ewgf;
pub mod gamepad;
pub mod hotkeys;
pub mod http_client;
pub mod micdiag;
pub mod micpermission;
pub mod models;
pub mod practice;
pub mod video;
pub mod storage;
pub mod tekken_watch;
pub mod updates;
pub mod win32;

use tauri::Manager;

#[cfg(test)]
mod storage_tests;

/// Nombre del mutex de instancia única y del evento de activación.
#[cfg(windows)]
const SINGLE_INSTANCE_MUTEX: &str = "Local\\Tekken8ComboOverlayPro4.0.0";
#[cfg(windows)]
const SINGLE_INSTANCE_EVENT: &str = "Local\\Tekken8ComboOverlayPro4.0.0.activate";

/// Estado de instancia única vivo durante todo el proceso (el mutex debe
/// persistir; el sistema lo libera al morir el proceso, pero se cierra
/// explícitamente en `on_window_event` para trazabilidad).
// shortcut: el campo solo existe para mantener vivo el handle del mutex; no se lee.
#[cfg(windows)]
#[allow(dead_code)]
struct SingleInstanceState {
    mutex: MutexPtr,
}

#[cfg(windows)]
#[allow(dead_code)]
struct MutexPtr(*mut core::ffi::c_void);

#[cfg(windows)]
unsafe impl Send for MutexPtr {}

#[cfg(windows)]
unsafe impl Sync for MutexPtr {}

#[cfg(windows)]
static SINGLE_INSTANCE: std::sync::OnceLock<SingleInstanceState> = std::sync::OnceLock::new();

/// Se convierte en la instancia única o señala a la existente y devuelve
/// `false` para que el proceso termine.
#[cfg(windows)]
fn acquire_single_instance() -> bool {
    use crate::win32::{signal_activate, try_acquire_single_instance, SingleInstance};
    match try_acquire_single_instance(SINGLE_INSTANCE_MUTEX) {
        SingleInstance::First { mutex } => {
            let _ = SINGLE_INSTANCE.set(SingleInstanceState {
                mutex: MutexPtr(mutex),
            });
            true
        }
        SingleInstance::AlreadyRunning => {
            eprintln!("[single-instance] ya existe una instancia; señalando activación");
            signal_activate(SINGLE_INSTANCE_EVENT);
            false
        }
    }
}

/// Hilo que espera la señal de activación y muestra/enfoca la ventana
/// principal (la instancia segunda pidió "trae la ventana al frente").
#[cfg(windows)]
fn spawn_activation_watcher(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        use crate::win32::{create_activation_event, wait_event_forever};
        let event = create_activation_event(SINGLE_INSTANCE_EVENT);
        if event.is_null() {
            eprintln!("[single-instance] no se pudo crear el evento de activación");
            return;
        }
        loop {
            if wait_event_forever(event) {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
            }
        }
    });
}

/// Coloca la ventana principal dentro del área de trabajo del monitor que la
/// contiene. Se usa geometría física (píxeles) y `work_area()` para respetar
/// la barra de tareas y el escalado DPI, sin coordenadas fijas.
fn position_main_window(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(Some(monitor)) = window.current_monitor() else {
        return;
    };
    let Ok(window_size) = window.outer_size() else {
        return;
    };

    let work = monitor.work_area();
    let work_x = work.position.x;
    let work_y = work.position.y;
    let work_w = work.size.width as i64;
    let work_h = work.size.height as i64;
    let window_w = window_size.width as i64;
    let window_h = window_size.height as i64;

    let x = work_x + ((work_w - window_w).max(0) / 2) as i32;
    let y = work_y + ((work_h - window_h).max(0) / 2) as i32;

    eprintln!(
        "[window] work=({},{}) {}x{} window={}x{} scale={} computed=({},{})",
        work_x, work_y, work_w, work_h, window_w, window_h, monitor.scale_factor(), x, y
    );

    if let Err(err) = window.set_position(tauri::PhysicalPosition::new(x, y)) {
        eprintln!("[window] no se pudo posicionar la ventana principal: {err}");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Instancia única: si ya hay una instancia, se le señala que muestre su
    // ventana y este proceso termina antes de crear cualquier ventana.
    #[cfg(windows)]
    if !acquire_single_instance() {
        return;
    }

    tauri::Builder::default()
        // Registro desde Rust: no se exponen comandos del plugin al renderer y,
        // por tanto, no se añaden permisos ACL nuevos.
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        // F4.33: WebView2 deniega por defecto la captura de micrófono. Se concede
        // SOLO el micrófono y SOLO a la ventana principal (Voice Rooms), que es
        // de nuestra propia aplicación. Cámara, geolocalización, notificaciones
        // y cualquier otra ventana (p. ej. el vídeo de YouTube) se deniegan.
        .on_permission_request(|webview, kind| {
            use tauri::webview::{PermissionKind, PermissionResponse};
            let allowed = webview.label() == "main" && matches!(kind, PermissionKind::Microphone);
            let response = if allowed { PermissionResponse::Allow } else { PermissionResponse::Deny };
            // F4.34/F4.35: instrumentación segura (sin datos personales ni audio).
            // Se registra ANTES de devolver la decisión, en archivo temporal y stderr.
            micdiag::record(
                "permission-request",
                &format!(
                    "webview={} kind={:?} decision={}",
                    webview.label(),
                    kind,
                    if allowed { "Allow" } else { "Deny" }
                ),
            );
            response
        })
        // La ventana de práctica no debe sobrevivir al cierre de la principal:
        // al destruirse `main` se cierra la práctica y termina el proceso.
        .on_window_event(|window, event| {
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                practice::close_if_open(window.app_handle());
                window.app_handle().exit(0);
            }
        })
        .setup(|app| {
            // Ventana principal creada en código (antes en tauri.conf.json) para
            // poder fijar el perfil WebView2 en modo de pruebas. Atributos iguales
            // a la configuración anterior. Sin TEST_PROFILE_ENV no se añade
            // `data_directory` y Tauri usa su ruta habitual.
            let mut main_window = tauri::WebviewWindowBuilder::new(
                app.handle(),
                "main",
                tauri::WebviewUrl::default(),
            )
            .title("Tekken 8 Combo Overlay")
            .inner_size(1500.0, 860.0)
            .min_inner_size(400.0, 200.0)
            .transparent(true)
            .decorations(false)
            .shadow(false)
            .always_on_top(true)
            .skip_taskbar(false)
            .visible_on_all_workspaces(true)
            .resizable(true);
            if let Some(dir) = storage::webview_data_dir().map_err(|err| err.to_string())? {
                main_window = main_window.data_directory(dir);
            }
            main_window.build()?;
            // F4.35: deja constancia de que el diagnóstico está activo (archivo
            // temporal; el EXE es una app gráfica y puede no tener consola).
            micdiag::record("app-start", "mecanismo de diagnostico activo");
            tekken_watch::spawn(app.handle().clone());
            // Estado compartido por comandos y atajos globales. Debe existir
            // antes de registrar los atajos de práctica.
            app.manage(practice::PracticeState::default());
            // Mando Xbox: sondeo en segundo plano para el indicador de práctica
            gamepad::start(app.handle().clone());
            // Sin este registro, `open_video`/`get_pending_video` fallan con
            // «state not managed» y la ventana de vídeo nunca se abre.
            app.manage(video::VideoState::default());
            let handle = app.handle().clone();
            if let Err(err) = hotkeys::register_all(&handle) {
                eprintln!("[hotkeys] no se pudieron registrar los atajos al arrancar: {err}");
            }
            // Hilo que atiende la señal de "segunda instancia" para mostrar
            // y enfocar la ventana principal.
            #[cfg(windows)]
            spawn_activation_watcher(handle.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::fetch_combos,
            commands::get_library_status,
            commands::get_cache_freshness,
            commands::sync_all_characters,
            commands::get_favorites,
            commands::toggle_favorite,
            commands::toggle_learned,
            commands::get_learned_combos,
            commands::get_user_prefs,
            commands::set_user_pref,
            commands::clear_cache,
            commands::refresh_character_combos,
            commands::set_auto_launch,
            commands::get_auto_launch,
            commands::get_hotkeys,
            commands::set_hotkey,
            commands::get_tekken_status,
            commands::set_opacity,
            commands::toggle_click_through,
            commands::set_click_through_hover,
            commands::set_click_through_safe_height,
            commands::close_window,
            commands::minimize_window,
            commands::set_main_window_size,
            commands::get_main_window_size,
            commands::apply_ui_scale,
            commands::save_custom_note,
            commands::save_custom_image,
            commands::get_custom_image,
            commands::clear_custom_image,
            commands::discord_identity,
            commands::discord_start_login,
            commands::discord_logout,
            commands::mic_diagnostic,
            commands::mic_permission_reset,
            commands::get_pending_news,
            commands::get_mastery_progress,
            commands::get_routine_combos,
            commands::get_global_combos,
            commands::migrate_legacy_prefs,
            commands::get_dynamic_characters,
            commands::open_practice,
            commands::close_practice,
            commands::get_pending_practice_combo,
            commands::practice_navigate,
            commands::get_practice_mini,
            commands::toggle_practice_mini,
            commands::get_practice_stats,
            commands::practice_heartbeat,
            commands::toggle_practice_position,
            commands::open_video,
            commands::close_video,
            commands::get_pending_video,
            commands::open_external,
            commands::fetch_ewgf_battles,
            commands::fetch_ewgf_profile,
            updates::check_for_updates,
        ])
        .build(tauri::generate_context!())
        .expect("error al construir la aplicación Tauri")
        .run(|app, event| {
            if let tauri::RunEvent::Ready = event {
                position_main_window(app);
            }
        });
}
