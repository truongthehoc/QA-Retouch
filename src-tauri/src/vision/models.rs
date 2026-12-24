use super::types::ModelFileStatus;
use std::path::Path;

pub const DETECTOR_MODEL_ID: &str = "scrfd_2.5g_v1";
pub const DETECTOR_FILE_NAME: &str = "face_detector.onnx";

pub const MESH_MODEL_ID: &str = "mediapipe_facemesh_478_v2";
pub const MESH_FILE_NAME: &str = "face_mesh_478.onnx";

pub fn check_models_status(models_dir: &Path) -> Vec<ModelFileStatus> {
    let items = [
        (DETECTOR_MODEL_ID, DETECTOR_FILE_NAME),
        (MESH_MODEL_ID, MESH_FILE_NAME),
    ];

    items
        .iter()
        .map(|(id, file_name)| {
            let path = models_dir.join(file_name);
            let exists = path.exists() && path.is_file();
            let size_bytes = if exists {
                std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0)
            } else {
                0
            };
            ModelFileStatus {
                id: (*id).to_string(),
                file_name: (*file_name).to_string(),
                path: path.to_string_lossy().to_string(),
                exists,
                size_bytes,
            }
        })
        .collect()
}
