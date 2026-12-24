use crate::core::sidecar::{load_sidecar as read_sidecar, save_sidecar_atomic};
use crate::vision::face_mesh::FaceMeshExtractor;
use crate::vision::models::{DETECTOR_MODEL_ID, MESH_MODEL_ID};
use crate::vision::types::{CropTransform, FaceAnalysisResult, FaceRecord, VisionStatus};
use crate::vision::VisionEngine;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;

fn sync_analysis_into_sidecar(image_path: &PathBuf, analysis: &FaceAnalysisResult) {
    if let Ok(Some(mut sidecar)) = read_sidecar(image_path) {
        sidecar.analysis_cache.status = analysis.status.clone();
        sidecar.analysis_cache.detector_model = Some(analysis.detector_model.clone());
        sidecar.analysis_cache.mesh_model = Some(analysis.mesh_model.clone());
        sidecar.analysis_cache.faces = analysis
            .faces
            .iter()
            .filter_map(|f| serde_json::to_value(f).ok())
            .collect();
        let _ = save_sidecar_atomic(image_path, &mut sidecar);
    }
}

#[tauri::command]
pub fn get_vision_status(engine: State<'_, Arc<VisionEngine>>) -> VisionStatus {
    engine.status()
}

#[tauri::command]
pub fn set_force_cpu_only(
    engine: State<'_, Arc<VisionEngine>>,
    enabled: bool,
) -> VisionStatus {
    engine.set_force_cpu_only(enabled)
}

#[tauri::command]
pub async fn get_cached_landmarks(
    engine: State<'_, Arc<VisionEngine>>,
    image_path: String,
) -> Result<Option<FaceAnalysisResult>, String> {
    let eng = engine.inner().clone();
    let pb = PathBuf::from(&image_path);
    tauri::async_runtime::spawn_blocking(move || eng.get_cached(&pb).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn analyze_faces(
    engine: State<'_, Arc<VisionEngine>>,
    image_path: String,
    force_reanalyze: Option<bool>,
) -> Result<FaceAnalysisResult, String> {
    let eng = engine.inner().clone();
    let pb = PathBuf::from(&image_path);
    let force = force_reanalyze.unwrap_or(false);

    tauri::async_runtime::spawn_blocking(move || {
        let result = eng.analyze_image(&pb, force).map_err(|e| e.to_string())?;
        sync_analysis_into_sidecar(&pb, &result);
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Places a calibrated portrait bbox (or multiple bboxes) into the deterministic cache
/// so developers/users can test the real-time WebGL2 Reshape warp shader and multi-face
/// overrides immediately before dropping `.onnx` weights into `assets/models/`.
#[tauri::command]
pub async fn seed_demo_face_landmarks(
    engine: State<'_, Arc<VisionEngine>>,
    image_path: String,
    bboxes_norm: Option<Vec<[f32; 4]>>,
) -> Result<FaceAnalysisResult, String> {
    let eng = engine.inner().clone();
    let pb = PathBuf::from(&image_path);

    tauri::async_runtime::spawn_blocking(move || {
        let boxes = bboxes_norm.unwrap_or_else(|| vec![[0.32, 0.16, 0.36, 0.56]]);
        let active_ep = eng.ep.ensure_initialized();
        let faces: Vec<FaceRecord> = boxes
            .into_iter()
            .enumerate()
            .map(|(idx, bbox)| FaceRecord {
                face_id: idx,
                confidence: 0.99,
                bbox_norm: bbox,
                crop_transform: CropTransform {
                    matrix2x3: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
                    crop_size: 256,
                },
                landmarks_file: None,
                landmarks_sample_norm: FaceMeshExtractor::approximate_anchors_from_bbox(bbox),
            })
            .collect();

        let analysis = FaceAnalysisResult {
            status: "calibrated".to_string(),
            cache_key: String::new(),
            detector_model: format!("{DETECTOR_MODEL_ID}_manual"),
            mesh_model: format!("{MESH_MODEL_ID}_manual"),
            execution_provider: active_ep.as_label().to_string(),
            from_cache: false,
            faces,
        };

        let stored = eng
            .store_custom_analysis(&pb, analysis)
            .map_err(|e| e.to_string())?;
        sync_analysis_into_sidecar(&pb, &stored);
        Ok(stored)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Persists real local MediaPipe FaceLandmarker (478-point) detection results
/// into the deterministic disk cache (`.qa_cache/<cache_key>/face_analysis.json`),
/// Memory LRU cache, and `.qaretouch.json` sidecar.
#[tauri::command]
pub async fn save_face_analysis(
    engine: State<'_, Arc<VisionEngine>>,
    image_path: String,
    analysis: FaceAnalysisResult,
) -> Result<FaceAnalysisResult, String> {
    let eng = engine.inner().clone();
    let pb = PathBuf::from(&image_path);

    tauri::async_runtime::spawn_blocking(move || {
        let stored = eng
            .store_custom_analysis(&pb, analysis)
            .map_err(|e| e.to_string())?;
        sync_analysis_into_sidecar(&pb, &stored);
        Ok(stored)
    })
    .await
    .map_err(|e| e.to_string())?
}
