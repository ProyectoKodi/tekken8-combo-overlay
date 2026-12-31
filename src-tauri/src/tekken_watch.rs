//! Detección de Tekken 8 por nombre de proceso (solo lectura).
//!
//! Lista los procesos del sistema con `CreateToolhelp32Snapshot` y compara
//! nombres de ejecutable. No abre ni lee la memoria del juego, no inyecta nada
//! y no consulta módulos ni ventanas.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{AppHandle, Emitter};

/// Evento Tauri con el estado (`true`/`false`) cuando cambia.
pub const EVENT_TEKKEN_STATUS: &str = "tekken-status";

/// Ejecutable del juego (Tekken 8 usa el código interno "Polaris").
pub const TEKKEN_PROCESS_NAMES: [&str; 1] = ["Polaris-Win64-Shipping.exe"];

const POLL_INTERVAL: Duration = Duration::from_secs(2);

static RUNNING: AtomicBool = AtomicBool::new(false);

/// Último estado detectado por el watcher.
pub fn current() -> bool {
    RUNNING.load(Ordering::Relaxed)
}

/// Compara un nombre de ejecutable con los de Tekken 8 (sin distinguir mayúsculas).
pub fn is_tekken_name(name: &str) -> bool {
    TEKKEN_PROCESS_NAMES
        .iter()
        .any(|known| known.eq_ignore_ascii_case(name))
}

/// Inicia el watcher en un hilo propio: consulta cada pocos segundos y emite
/// `tekken-status` solo cuando el estado cambia.
pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || loop {
        let now = scan_running();
        if RUNNING.swap(now, Ordering::Relaxed) != now {
            let _ = app.emit(EVENT_TEKKEN_STATUS, now);
        }
        std::thread::sleep(POLL_INTERVAL);
    });
}

#[cfg(windows)]
fn scan_running() -> bool {
    use std::ffi::c_void;

    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const INVALID_HANDLE_VALUE: *mut c_void = -1isize as *mut c_void;

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(flags: u32, process_id: u32) -> *mut c_void;
        fn Process32FirstW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(snapshot: *mut c_void, entry: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }

    // SAFETY: la instantánea y la estructura viven durante toda la iteración;
    // `dw_size` se rellena como exige la API y el handle se cierra siempre.
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot.is_null() || snapshot == INVALID_HANDLE_VALUE {
            return false;
        }
        let mut entry: ProcessEntry32W = std::mem::zeroed();
        entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
        let mut found = false;
        let mut ok = Process32FirstW(snapshot, &mut entry) != 0;
        while ok {
            let len = entry.sz_exe_file.iter().position(|&c| c == 0).unwrap_or(entry.sz_exe_file.len());
            let name = String::from_utf16_lossy(&entry.sz_exe_file[..len]);
            if is_tekken_name(&name) {
                found = true;
                break;
            }
            ok = Process32NextW(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
        found
    }
}

#[cfg(not(windows))]
fn scan_running() -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconoce_el_ejecutable_del_juego_sin_distinguir_mayusculas() {
        assert!(is_tekken_name("Polaris-Win64-Shipping.exe"));
        assert!(is_tekken_name("polaris-win64-shipping.EXE"));
        assert!(!is_tekken_name("explorer.exe"));
        assert!(!is_tekken_name(""));
    }
}
