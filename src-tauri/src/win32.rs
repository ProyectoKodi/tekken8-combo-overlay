//! FFI directo a APIs de Windows (user32, kernel32, advapi32) sin dependencias
//! externas. Las DLLs del sistema se enlazan por nombre con `#[link]`, por lo
//! que no es necesario añadir las crates `windows`/`windows-sys` (que en
//! F4.11.5 generaron conflictos de versiones con las dependencias transitivas
//! de Tauri: `windows-core` 0.58 vs 0.62).
//!
//! Todas las funciones declaran punteros crudos (`*mut c_void`) para no atarse a
//! tipos de la crate `windows`. En plataformas no Windows se compilan stubs que
//! no realizan ninguna acción real, para que el crate siga siendo portable.

// ---------------------------------------------------------------------------
// Utilidades de cadenas UTF-16 (todas las plataformas)
// ---------------------------------------------------------------------------

/// Convierte `&str` en un buffer UTF-16 terminado en nulo.
pub fn to_wide(s: &str) -> Vec<u16> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        std::ffi::OsStr::new(s)
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    }
    #[cfg(not(windows))]
    {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }
}

/// Convierte un buffer UTF-16 terminado en nulo a `String`.
pub fn from_wide(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len])
}

// ---------------------------------------------------------------------------
// Constantes comunes
// ---------------------------------------------------------------------------

/// Índice de `GetWindowLongPtrW` para los estilos extendidos.
pub const GWL_EXSTYLE: i32 = -20;
/// Estilo extendido que habilita la capa de transparencia.
pub const WS_EX_LAYERED: isize = 0x0008_0000;
/// Flag de `SetLayeredWindowAttributes`: usar el canal alfa global.
pub const LWA_ALPHA: u32 = 0x0000_0002;

/// `GetLastError()` devuelve esto cuando el objeto ya existía.
pub const ERROR_ALREADY_EXISTS: u32 = 183;
/// `WaitForSingleObject` devuelve esto cuando el objeto fue señalado.
pub const WAIT_OBJECT_0: u32 = 0;
/// Espera indefinida.
pub const INFINITE: u32 = 0xFFFF_FFFF;

/// Predefined key `HKEY_CURRENT_USER`.
pub const HKEY_CURRENT_USER: *mut core::ffi::c_void = 0x8000_0001usize as *mut core::ffi::c_void;
/// Acceso de lectura al Registro.
pub const KEY_READ: u32 = 0x0002_0019;
/// Acceso de escritura al Registro.
pub const KEY_WRITE: u32 = 0x0002_0006;
/// Tipo de valor `REG_SZ`.
pub const REG_SZ: u32 = 1;
pub const ERROR_SUCCESS: i32 = 0;
pub const ERROR_FILE_NOT_FOUND: i32 = 2;

/// Resultado de consultar un valor del Registro.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RegQuery {
    Present(String),
    Absent,
}

/// Resultado del intento de crear el mutex de instancia única.
pub enum SingleInstance {
    First { mutex: *mut core::ffi::c_void },
    AlreadyRunning,
}

// ---------------------------------------------------------------------------
// Implementación real (Windows)
// ---------------------------------------------------------------------------

#[cfg(windows)]
#[link(name = "user32")]
extern "system" {
    fn GetWindowLongPtrW(hwnd: *mut core::ffi::c_void, n_index: i32) -> isize;
    fn SetWindowLongPtrW(hwnd: *mut core::ffi::c_void, n_index: i32, dw_new_long: isize) -> isize;
    fn SetLayeredWindowAttributes(
        hwnd: *mut core::ffi::c_void,
        cr_key: u32,
        b_alpha: u8,
        dw_flags: u32,
    ) -> i32;
    fn GetLayeredWindowAttributes(
        hwnd: *mut core::ffi::c_void,
        pcr_key: *mut u32,
        pb_alpha: *mut u8,
        pdw_flags: *mut u32,
    ) -> i32;
}

#[cfg(windows)]
#[link(name = "kernel32")]
extern "system" {
    fn CreateMutexW(
        lp_mutex_attributes: *mut core::ffi::c_void,
        b_initial_owner: i32,
        lp_name: *const u16,
    ) -> *mut core::ffi::c_void;
    fn CreateEventW(
        lp_event_attributes: *mut core::ffi::c_void,
        b_manual_reset: i32,
        b_initial_state: i32,
        lp_name: *const u16,
    ) -> *mut core::ffi::c_void;
    fn OpenEventW(
        dw_desired_access: u32,
        b_inherit_handle: i32,
        lp_name: *const u16,
    ) -> *mut core::ffi::c_void;
    fn SetEvent(h_event: *mut core::ffi::c_void) -> i32;
    fn WaitForSingleObject(h_handle: *mut core::ffi::c_void, dw_milliseconds: u32) -> u32;
    fn GetLastError() -> u32;
    fn SetLastError(dw_err_code: u32);
    fn CloseHandle(h_object: *mut core::ffi::c_void) -> i32;
}

#[cfg(windows)]
#[link(name = "advapi32")]
extern "system" {
    fn RegOpenKeyExW(
        h_key: *mut core::ffi::c_void,
        lp_sub_key: *const u16,
        ul_options: u32,
        sam_desired: u32,
        phk_result: *mut *mut core::ffi::c_void,
    ) -> i32;
    fn RegQueryValueExW(
        h_key: *mut core::ffi::c_void,
        lp_value_name: *const u16,
        lp_reserved: *mut u32,
        lp_type: *mut u32,
        lp_data: *mut u8,
        lpcb_data: *mut u32,
    ) -> i32;
    fn RegSetValueExW(
        h_key: *mut core::ffi::c_void,
        lp_value_name: *const u16,
        reserved: u32,
        dw_type: u32,
        lp_data: *const u8,
        cb_data: u32,
    ) -> i32;
    fn RegDeleteValueW(h_key: *mut core::ffi::c_void, lp_value_name: *const u16) -> i32;
    fn RegCloseKey(h_key: *mut core::ffi::c_void) -> i32;
}

/// Habilita `WS_EX_LAYERED` si no estaba activo. Devuelve `true` si el estilo
/// queda activo.
///
/// `SetWindowLongPtrW` devuelve el **valor anterior**, no el nuevo, por lo que
/// el resultado se comprueba volviendo a leer el estilo.
#[cfg(windows)]
pub fn ensure_layered_style(hwnd: *mut core::ffi::c_void) -> bool {
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if style & WS_EX_LAYERED != 0 {
            return true;
        }
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, style | WS_EX_LAYERED);
        let updated = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        updated & WS_EX_LAYERED != 0
    }
}

/// Lee el alfa actual de la ventana en capa. `None` si no es `WS_EX_LAYERED` o
/// si la API falla.
#[cfg(windows)]
pub fn read_layered_alpha(hwnd: *mut core::ffi::c_void) -> Option<u8> {
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
        if style & WS_EX_LAYERED == 0 {
            return None;
        }
        let mut alpha: u8 = 255;
        let mut flags: u32 = 0;
        let mut key: u32 = 0;
        if GetLayeredWindowAttributes(hwnd, &mut key, &mut alpha, &mut flags) != 0 {
            Some(alpha)
        } else {
            None
        }
    }
}

/// Aplica el alfa (0–255) a la ventana con capa. `true` si la llamada tuvo
/// éxito.
#[cfg(windows)]
pub fn set_layered_alpha(hwnd: *mut core::ffi::c_void, alpha: u8) -> bool {
    unsafe { SetLayeredWindowAttributes(hwnd, 0, alpha, LWA_ALPHA) != 0 }
}

/// Crea el mutex de instancia única. Si ya existía, devuelve `AlreadyRunning`.
#[cfg(windows)]
pub fn try_acquire_single_instance(mutex_name: &str) -> SingleInstance {
    unsafe {
        let name = to_wide(mutex_name);
        // `CreateMutexW` no garantiza un valor conocido de `GetLastError` cuando
        // crea el objeto; hay que limpiarlo antes para no confundir un valor
        // heredado del hilo con ERROR_ALREADY_EXISTS.
        SetLastError(0);
        let handle = CreateMutexW(std::ptr::null_mut(), 0, name.as_ptr());
        if handle.is_null() {
            // Sin mutex no se puede garantizar la exclusividad; se deja pasar
            // al proceso para no impedir el arranque.
            return SingleInstance::First {
                mutex: std::ptr::null_mut(),
            };
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            SingleInstance::AlreadyRunning
        } else {
            SingleInstance::First { mutex: handle }
        }
    }
}

/// Señala el evento de activación para que la instancia viva muestre su
/// ventana. `true` si se pudo señalar.
#[cfg(windows)]
pub fn signal_activate(event_name: &str) -> bool {
    const EVENT_MODIFY_STATE: u32 = 0x0002;
    unsafe {
        let name = to_wide(event_name);
        let handle = OpenEventW(EVENT_MODIFY_STATE, 0, name.as_ptr());
        if handle.is_null() {
            return false;
        }
        let ok = SetEvent(handle) != 0;
        CloseHandle(handle);
        ok
    }
}

/// Crea el evento de activación (con nombre). Devuelve el handle crudo o nulo.
#[cfg(windows)]
pub fn create_activation_event(event_name: &str) -> *mut core::ffi::c_void {
    unsafe {
        let name = to_wide(event_name);
        CreateEventW(std::ptr::null_mut(), 0, 0, name.as_ptr())
    }
}

/// Espera indefinidamente a que el evento se señale.
#[cfg(windows)]
pub fn wait_event_forever(event: *mut core::ffi::c_void) -> bool {
    unsafe { WaitForSingleObject(event, INFINITE) == WAIT_OBJECT_0 }
}

/// Consulta un valor `REG_SZ` bajo `HKCU`.
#[cfg(windows)]
pub fn reg_query_sz(sub_key: &str, value_name: &str) -> Result<RegQuery, i32> {
    unsafe {
        let mut key: *mut core::ffi::c_void = std::ptr::null_mut();
        let sub = to_wide(sub_key);
        let open = RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_READ, &mut key);
        if open != ERROR_SUCCESS {
            return if open as u32 == ERROR_FILE_NOT_FOUND as u32 {
                Ok(RegQuery::Absent)
            } else {
                Err(open)
            };
        }

        let name = to_wide(value_name);
        let mut size: u32 = 0;
        let mut kind: u32 = 0;

        // Primera llamada: solo tamaño.
        let probe = RegQueryValueExW(
            key,
            name.as_ptr(),
            std::ptr::null_mut(),
            &mut kind,
            std::ptr::null_mut(),
            &mut size,
        );
        if probe as u32 == ERROR_FILE_NOT_FOUND as u32 {
            RegCloseKey(key);
            return Ok(RegQuery::Absent);
        }
        if probe != ERROR_SUCCESS {
            RegCloseKey(key);
            return Err(probe);
        }

        // Segunda llamada: datos.
        let mut buf = vec![0u8; size as usize];
        let read = RegQueryValueExW(
            key,
            name.as_ptr(),
            std::ptr::null_mut(),
            &mut kind,
            buf.as_mut_ptr(),
            &mut size,
        );
        RegCloseKey(key);
        if read != ERROR_SUCCESS {
            return Err(read);
        }
        let wide: Vec<u16> = buf
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .collect();
        Ok(RegQuery::Present(from_wide(&wide)))
    }
}

/// Escribe un valor `REG_SZ` bajo `HKCU`.
#[cfg(windows)]
pub fn reg_set_sz(sub_key: &str, value_name: &str, data: &str) -> Result<bool, i32> {
    unsafe {
        let mut key: *mut core::ffi::c_void = std::ptr::null_mut();
        let sub = to_wide(sub_key);
        let open = RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_WRITE, &mut key);
        if open != ERROR_SUCCESS {
            return Err(open);
        }
        let name = to_wide(value_name);
        let wide = to_wide(data);
        let bytes =
            std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * size_of::<u16>());
        let result = RegSetValueExW(
            key,
            name.as_ptr(),
            0,
            REG_SZ,
            bytes.as_ptr(),
            (wide.len() * 2) as u32,
        );
        RegCloseKey(key);
        Ok(result == ERROR_SUCCESS)
    }
}

/// Borra un valor bajo `HKCU`. `Ok(false)` si el valor no existía.
#[cfg(windows)]
pub fn reg_delete_value(sub_key: &str, value_name: &str) -> Result<bool, i32> {
    unsafe {
        let mut key: *mut core::ffi::c_void = std::ptr::null_mut();
        let sub = to_wide(sub_key);
        let open = RegOpenKeyExW(HKEY_CURRENT_USER, sub.as_ptr(), 0, KEY_WRITE, &mut key);
        if open != ERROR_SUCCESS {
            return if open as u32 == ERROR_FILE_NOT_FOUND as u32 {
                Ok(false)
            } else {
                Err(open)
            };
        }
        let name = to_wide(value_name);
        let result = RegDeleteValueW(key, name.as_ptr());
        RegCloseKey(key);
        match result {
            ERROR_SUCCESS => Ok(true),
            e if e as u32 == ERROR_FILE_NOT_FOUND as u32 => Ok(false),
            other => Err(other),
        }
    }
}

// ---------------------------------------------------------------------------
// Stubs (no Windows): compilan, pero no hacen nada real
// ---------------------------------------------------------------------------

#[cfg(not(windows))]
pub fn ensure_layered_style(_hwnd: *mut core::ffi::c_void) -> bool {
    false
}

#[cfg(not(windows))]
pub fn read_layered_alpha(_hwnd: *mut core::ffi::c_void) -> Option<u8> {
    None
}

#[cfg(not(windows))]
pub fn set_layered_alpha(_hwnd: *mut core::ffi::c_void, _alpha: u8) -> bool {
    false
}

#[cfg(not(windows))]
pub fn try_acquire_single_instance(_mutex_name: &str) -> SingleInstance {
    SingleInstance::AlreadyRunning
}

#[cfg(not(windows))]
pub fn signal_activate(_event_name: &str) -> bool {
    false
}

#[cfg(not(windows))]
pub fn create_activation_event(_event_name: &str) -> *mut core::ffi::c_void {
    std::ptr::null_mut()
}

#[cfg(not(windows))]
pub fn wait_event_forever(_event: *mut core::ffi::c_void) -> bool {
    false
}

#[cfg(not(windows))]
pub fn reg_query_sz(_sub_key: &str, _value_name: &str) -> Result<RegQuery, i32> {
    Ok(RegQuery::Absent)
}

#[cfg(not(windows))]
pub fn reg_set_sz(_sub_key: &str, _value_name: &str, _data: &str) -> Result<bool, i32> {
    Ok(false)
}

#[cfg(not(windows))]
pub fn reg_delete_value(_sub_key: &str, _value_name: &str) -> Result<bool, i32> {
    Ok(false)
}

// ---------------------------------------------------------------------------
// Apertura de URLs en el navegador del sistema (F4.21-D)
// ---------------------------------------------------------------------------

/// Abre `url` con el navegador predeterminado del usuario.
///
/// En Windows se usa `ShellExecuteW` (shell32): es la forma nativa de abrir una
/// URL sin depender de una ventana de la app. Antes, `open_external_url` solo
/// emitía un evento a la ventana de vídeo, que nadie escuchaba: el navegador
/// nunca se abría.
#[cfg(windows)]
#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(
        hwnd: *mut core::ffi::c_void,
        operation: *const u16,
        file: *const u16,
        parameters: *const u16,
        directory: *const u16,
        show_cmd: i32,
    ) -> isize;
}

#[cfg(windows)]
pub fn shell_open(url: &str) -> Result<(), String> {
    const SW_SHOWNORMAL: i32 = 1;
    let operation = to_wide("open");
    let file = to_wide(url);
    // > 32 indica éxito; <= 32 es un código de error de ShellExecute.
    let result = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            operation.as_ptr(),
            file.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if result > 32 {
        Ok(())
    } else {
        Err(format!("ShellExecuteW no pudo abrir la URL (código {result})"))
    }
}

#[cfg(not(windows))]
pub fn shell_open(url: &str) -> Result<(), String> {
    let (program, args): (&str, &[&str]) = if cfg!(target_os = "macos") { ("open", &[]) } else { ("xdg-open", &[]) };
    std::process::Command::new(program)
        .arg(url)
        .arg(args.first().unwrap_or(&""))
        .spawn()
        .map(|_| ())
        .map_err(|err| err.to_string())
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wide_roundtrip() {
        let wide = to_wide("Tekken 8 Combo Overlay");
        assert_eq!(wide.last(), Some(&0));
        assert_eq!(from_wide(&wide), "Tekken 8 Combo Overlay");
    }

    #[test]
    fn wide_vacio() {
        let wide = to_wide("");
        assert_eq!(wide, vec![0]);
        assert_eq!(from_wide(&wide), "");
    }

    #[test]
    fn from_wide_sin_terminador() {
        assert_eq!(from_wide(&[0x54, 0x38]), "T8");
    }

    /// La primera toma crea el mutex; la segunda detecta que ya existe.
    #[cfg(windows)]
    #[test]
    fn mutex_segunda_instancia() {
        let name = format!("Local\\Tekken8ComboOverlayProTest-{}", std::process::id());
        match try_acquire_single_instance(&name) {
            SingleInstance::First { mutex } => assert!(!mutex.is_null()),
            SingleInstance::AlreadyRunning => panic!("la primera toma no debía existir"),
        }
        match try_acquire_single_instance(&name) {
            SingleInstance::AlreadyRunning => {}
            SingleInstance::First { .. } => panic!("la segunda toma debía detectar la primera"),
        }
    }

    /// Ronda completa de Registro en una clave existente y con un nombre de
    /// valor propio (`HKCU\Software\Tekken8ComboOverlayProSelfTest`), eliminado
    /// siempre al terminar, incluso si el test falla.
    #[cfg(windows)]
    #[test]
    fn registro_ronda_completa() {
        const SUB: &str = "Software";
        const NAME: &str = "Tekken8ComboOverlayProSelfTest";

        struct Cleanup;
        impl Drop for Cleanup {
            fn drop(&mut self) {
                let _ = reg_delete_value(SUB, NAME);
            }
        }
        let _cleanup = Cleanup;

        let _ = reg_delete_value(SUB, NAME);
        assert_eq!(reg_query_sz(SUB, NAME), Ok(RegQuery::Absent));

        assert_eq!(reg_set_sz(SUB, NAME, "Tekken 8 probe"), Ok(true));
        assert_eq!(
            reg_query_sz(SUB, NAME),
            Ok(RegQuery::Present("Tekken 8 probe".to_string()))
        );

        assert_eq!(reg_delete_value(SUB, NAME), Ok(true));
        assert_eq!(reg_query_sz(SUB, NAME), Ok(RegQuery::Absent));
        assert_eq!(reg_delete_value(SUB, NAME), Ok(false));
    }
}
