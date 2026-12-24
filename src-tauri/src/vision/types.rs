use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LandmarkSampleNorm {
    pub nose_tip: [f32; 3],
    pub chin_bottom: [f32; 3],
    pub left_eye_center: [f32; 3],
    pub right_eye_center: [f32; 3],
    pub mouth_left: [f32; 3],
    pub mouth_right: [f32; 3],
    pub left_jaw: [f32; 3],
    pub right_jaw: [f32; 3],
    pub left_cheek: [f32; 3],
    pub right_cheek: [f32; 3],
    pub left_nose_wing: [f32; 3],
    pub right_nose_wing: [f32; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropTransform {
    pub matrix2x3: [f32; 6],
    pub crop_size: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceRecord {
    pub face_id: usize,
    pub confidence: f32,
    /// Normalized [x, y, width, height] in [0, 1]
    pub bbox_norm: [f32; 4],
    pub crop_transform: CropTransform,
    pub landmarks_file: Option<String>,
    pub landmarks_sample_norm: LandmarkSampleNorm,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceAnalysisResult {
    pub status: String,
    pub cache_key: String,
    pub detector_model: String,
    pub mesh_model: String,
    pub execution_provider: String,
    pub from_cache: bool,
    pub faces: Vec<FaceRecord>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelFileStatus {
    pub id: String,
    pub file_name: String,
    pub path: String,
    pub exists: bool,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VisionStatus {
    pub ep: super::ep::EpStatus,
    pub models: Vec<ModelFileStatus>,
    pub models_dir: String,
    pub cached_images_in_memory: usize,
    pub detector_model_id: String,
    pub mesh_model_id: String,
    pub onnx_feature_enabled: bool,
}
