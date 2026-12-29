//! F4.35 — Registro temporal de diagnóstico del micrófono.
//!
//! El ejecutable es una aplicación gráfica de Windows: `eprintln!` puede no
//! tener consola asociada, así que la evidencia se escribe en un archivo:
//!
//!   `%TEMP%\T8CO-microphone-diagnostic.log`
//!
//! Solo se registran nombres de evento y detalles técnicos acotados (etiqueta
//! de ventana, tipo de permiso, decisión, nombre/mensaje de error de
//! `getUserMedia`). Nunca audio, tokens, credenciales ni datos personales.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub const MIC_DIAG_FILE: &str = "T8CO-microphone-diagnostic.log";

/// Longitud máxima del detalle registrado.
pub const MAX_DETAIL: usize = 300;

/// Serializa las escrituras entre hilos (el callback de permisos puede llegar
/// desde el hilo de WebView2 mientras el renderer invoca el comando).
fn write_lock() -> &'static Mutex<()> {
    static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| Mutex::new(()))
}

/// Milisegundos desde epoch (0 si el reloj no es válido).
pub fn now_ms() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

/// Línea final: una sola, sin saltos embebidos y con el detalle acotado.
pub fn format_event(now_ms: u128, event: &str, detail: &str) -> String {
    let clean = |text: &str| -> String {
        text.chars()
            .map(|c| if c == '\n' || c == '\r' { ' ' } else { c })
            .take(MAX_DETAIL)
            .collect()
    };
    let detail = clean(detail);
    if detail.is_empty() {
        format!("[{now_ms}] {}\n", clean(event))
    } else {
        format!("[{now_ms}] {} {}\n", clean(event), detail)
    }
}

/// Añade un evento al archivo indicado (crea el archivo si no existe).
pub fn append_event(path: &Path, event: &str, detail: &str) -> std::io::Result<()> {
    let line = format_event(now_ms(), event, detail);
    let mut file = std::fs::OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(line.as_bytes())?;
    file.flush()
}

/// Ruta del registro dentro del directorio temporal del sistema.
pub fn log_path() -> PathBuf {
    std::env::temp_dir().join(MIC_DIAG_FILE)
}

/// Registra un evento en el archivo temporal. Si la escritura falla, el error
/// se informa por stderr (nunca se pierde en silencio) y se mantiene la salida
/// complementaria por consola.
pub fn record(event: &str, detail: &str) {
    let _guard = write_lock().lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let path = log_path();
    if let Err(err) = append_event(&path, event, detail) {
        eprintln!("[mic-diag] no se pudo escribir {}: {err}", path.display());
    }
    eprintln!("[mic-diag] {} {}", event, detail);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            use std::sync::atomic::{AtomicU64, Ordering};
            static COUNTER: AtomicU64 = AtomicU64::new(0);
            let path = std::env::temp_dir().join(format!(
                "t8co-micdiag-{tag}-{}-{}",
                std::process::id(),
                COUNTER.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir_all(&path).unwrap();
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

    #[test]
    fn formatea_en_una_sola_linea_y_acota_el_detalle() {
        let line = format_event(123, "gum-error", "NotAllowedError\nmessage: denegado\r\n");
        assert!(line.starts_with("[123] gum-error "));
        assert_eq!(line.matches('\n').count(), 1, "solo el salto final");
        assert!(line.contains("NotAllowedError message: denegado"));
        // Detalle largo: se recorta.
        let long = format_event(1, "e", &"x".repeat(1000));
        assert!(long.len() <= MAX_DETAIL + 20);
        // Detalle vacío: sin espacio sobrante.
        assert_eq!(format_event(1, "app-start", ""), "[1] app-start\n");
    }

    #[test]
    fn escribe_y_anexa_eventos() {
        let tmp = TempDir::new("append");
        let path = tmp.path().join(MIC_DIAG_FILE);
        append_event(&path, "app-start", "").unwrap();
        append_event(&path, "permission-request", "webview=main kind=Microphone decision=Allow").unwrap();
        let content = std::fs::read_to_string(&path).unwrap();
        let lines: Vec<&str> = content.lines().collect();
        assert_eq!(lines.len(), 2);
        assert!(lines[0].contains("app-start"));
        assert!(lines[1].contains("decision=Allow"));
    }

    #[test]
    fn escrituras_concurrentes_no_se_pierden() {
        let tmp = TempDir::new("concurrent");
        let path = tmp.path().join(MIC_DIAG_FILE);
        let path = std::sync::Arc::new(path);
        let lock = std::sync::Arc::new(Mutex::new(()));
        let mut handles = Vec::new();
        for i in 0..8 {
            let path = path.clone();
            let lock = lock.clone();
            handles.push(std::thread::spawn(move || {
                for j in 0..5 {
                    let _guard = lock.lock().unwrap();
                    append_event(&path, "evento", &format!("hilo={i} n={j}")).unwrap();
                }
            }));
        }
        for handle in handles {
            handle.join().unwrap();
        }
        let content = std::fs::read_to_string(&*path).unwrap();
        assert_eq!(content.lines().count(), 40, "todas las líneas completas");
        for line in content.lines() {
            assert!(line.ends_with('}') || line.contains("n="), "línea sin mezclar: {line}");
        }
    }

    #[test]
    fn error_de_escritura_se_devuelve_sin_panico() {
        let tmp = TempDir::new("error");
        // Un directorio no se puede abrir como archivo en modo append.
        assert!(append_event(tmp.path(), "evento", "detalle").is_err());
    }
}
