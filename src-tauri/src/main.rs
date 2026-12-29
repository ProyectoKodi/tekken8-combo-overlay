//! Punto de entrada del binario principal.
//! Llamada a la estructura propuesta en lib.rs (plantilla oficial de Tauri v2).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    app_lib::run();
}
