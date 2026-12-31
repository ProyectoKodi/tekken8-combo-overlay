// DPI Units Audit Test
// Purpose: Determine whether Tauri APIs return physical or logical pixels
// Run: cargo test dpi_units_test -- --nocapture

use std::thread;
use std::time::Duration;
use tauri::Manager;

#[test]
fn test_window_units() {
    let app = tauri::Builder::default()
        .setup(|app| {
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("build");

    let handle = app.handle();
    let window = handle.get_webview_window("main").expect("window");

    // Give window time to initialize
    thread::sleep(Duration::from_millis(500));

    // Get monitor - current_monitor returns Result<Option<Monitor>>
    let monitor = window.current_monitor()
        .expect("failed to get monitor")
        .expect("monitor should exist");
    let work = monitor.work_area();
    println!("=== MONITOR WORK_AREA ===");
    println!("work.position: ({}, {})", work.position.x, work.position.y);
    println!("work.size: {}x{}", work.size.width, work.size.height);
    println!("monitor.scale_factor: {}", monitor.scale_factor());

    // Get window outer_size
    let outer = window.outer_size().expect("outer_size");
    println!("\n=== WINDOW outer_size ===");
    println!("outer: {}x{}", outer.width, outer.height);

    // Set position and verify
    window.set_position(tauri::PhysicalPosition::new(100, 100)).expect("set pos");
    thread::sleep(Duration::from_millis(200));

    // Core DPI calculation
    let physical_w = (outer.width as f64 * monitor.scale_factor()).round() as i64;
    let physical_h = (outer.height as f64 * monitor.scale_factor()).round() as i64;
    println!("\n=== DPI CONVERSION ===");
    println!("outer.width {} x scale {} = expected physical {}", outer.width, monitor.scale_factor(), physical_w);
    println!("outer.height {} x scale {} = expected physical {}", outer.height, monitor.scale_factor(), physical_h);

    // If outer_size returns LOGICAL pixels, then physical = width * scale
    // If outer_size returns PHYSICAL pixels, then physical ≈ width
    // Check: if they differ, outer_size is likely logical
    let width_diff = (physical_w - outer.width as i64).abs();
    let height_diff = (physical_h - outer.height as i64).abs();
    println!("\n=== DIFFERENCE ANALYSIS ===");
    println!("width diff (physical - logical): {} pixels", width_diff);
    println!("height diff (physical - logical): {} pixels", height_diff);

    // Decision: if difference is significant (> 1 pixel), outer_size is likely logical
    let is_logical = width_diff > 1 || height_diff > 1;
    println!("CONCLUSION: outer_size appears {}", if is_logical { "LOGICAL pixels" } else { "PHYSICAL pixels" });

    // Documentation output
    eprintln!("[dpi_audit] scale_factor={}", monitor.scale_factor());
    eprintln!("[dpi_audit] outer={}x{}", outer.width, outer.height);
    eprintln!("[dpi_audit] physical_est={}x{}", physical_w, physical_h);
    eprintln!("[dpi_audit] is_logical={}", is_logical);
}