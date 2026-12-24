mod commands;
mod core;
mod models;
mod vision;

use std::sync::Arc;
use vision::VisionEngine;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let models_dir = VisionEngine::resolve_models_dir();
    let vision_engine = Arc::new(VisionEngine::new(models_dir));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(vision_engine)
        .invoke_handler(tauri::generate_handler![
            commands::import::import_image,
            commands::import::import_folder,
            commands::import::load_image_proxy,
            commands::project::load_sidecar,
            commands::project::save_sidecar,
            commands::project::read_lut_file,
            commands::project::batch_sync_color,
            commands::project::restore_batch_sync_color,
            commands::vision::get_vision_status,
            commands::vision::set_force_cpu_only,
            commands::vision::get_cached_landmarks,
            commands::vision::analyze_faces,
            commands::vision::seed_demo_face_landmarks,
            commands::export::export_rendered_image,
            commands::vision::save_face_analysis,
        ])
        .run(tauri::generate_context!())
        .expect("error while running QA-Retouch");
}
