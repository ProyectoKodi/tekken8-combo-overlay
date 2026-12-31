fn main() {
    tauri_build::build();

    // Copia WebView2Loader.dll (generado por webview2-com-sys) junto al
    // ejecutable de salida. Sin él, el EXE falla al iniciar con
    // "WebView2: Failed to find the WebView2 client dll at:" (0x8007007E).
    //
    // El build script de esta crate se ejecuta DESPUÉS de compilar todas las
    // dependencias, por lo que el OUT_DIR de webview2-com-sys ya contiene el
    // DLL en ese momento. Se copia al directorio del perfil activo
    // (target/<debug|release>/), que es donde Cargo coloca el ejecutable.
    let Ok(out_dir) = std::env::var("OUT_DIR") else {
        return;
    };
    let profile = std::env::var("PROFILE").unwrap_or_else(|_| "debug".to_string());
    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".to_string());

    // Directorio del perfil activo: <manifest>/target/<debug|release>.
    let profile_dir = std::path::Path::new(&manifest_dir)
        .join("target")
        .join(&profile);
    let _ = out_dir; // OUT_DIR solo se usa como evidencia de que el build script corrió.

    // Directorios intermedios de webview2-com-sys (el hash varía entre
    // builds/configuraciones: se itera sin fijarlo).
    let loader_base = profile_dir.join("build").join("webview2-com-sys");
    let Ok(entries) = std::fs::read_dir(&loader_base) else {
        eprintln!(
            "[build.rs] aviso: no se encontró {} (¿dependencia aún no compilada?)",
            loader_base.display()
        );
        return;
    };

    let mut copied = false;
    for entry in entries.flatten() {
        let dll = entry.path().join("out").join("x64").join("WebView2Loader.dll");
        if dll.exists() {
            let dest = profile_dir.join("WebView2Loader.dll");
            match std::fs::copy(&dll, &dest) {
                Ok(_) => {
                    eprintln!("[build.rs] WebView2Loader.dll copiado a {}", dest.display());
                    copied = true;
                }
                Err(err) => eprintln!("[build.rs] error al copiar el DLL: {err}"),
            }
            break;
        }
    }
    if !copied {
        eprintln!(
            "[build.rs] aviso: WebView2Loader.dll no encontrado bajo {}",
            loader_base.display()
        );
    }
}
