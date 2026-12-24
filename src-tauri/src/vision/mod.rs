pub mod cache;
pub mod ep;
pub mod face_detector;
pub mod face_mesh;
pub mod models;
pub mod types;

use crate::core::cache::compute_sha256_prefix;
use crate::core::decoder::jpeg_png::JpegPngDecoder;
use crate::core::decoder::ImageDecoder;
use anyhow::Result;
use cache::{
    load_analysis_from_disk, make_vision_cache_key, save_analysis_atomic, VisionMemoryCache,
};
use ep::{EpManager, EpStatus};
use face_detector::FaceDetector;
use face_mesh::FaceMeshExtractor;
use models::{check_models_status, DETECTOR_MODEL_ID, MESH_MODEL_ID};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use types::{FaceAnalysisResult, VisionStatus};

pub struct VisionEngine {
    pub ep: EpManager,
    mem_cache: Mutex<VisionMemoryCache>,
    detector: FaceDetector,
    mesh: FaceMeshExtractor,
}

impl VisionEngine {
    pub fn new(models_dir: PathBuf) -> Self {
        let ep = EpManager::new(false);
        let detector = FaceDetector::new(models_dir.join(models::DETECTOR_FILE_NAME));
        let mesh = FaceMeshExtractor::new(models_dir.join(models::MESH_FILE_NAME));
        Self {
            ep,
            mem_cache: Mutex::new(VisionMemoryCache::new(64)),
            detector,
            mesh,
        }
    }

    pub fn resolve_models_dir() -> PathBuf {
        // Check repo-relative assets/models first, then executable-relative
        let candidates = [
            PathBuf::from("assets/models"),
            PathBuf::from("../assets/models"),
        ];
        for c in candidates {
            if c.exists() {
                return c;
            }
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                let candidate = dir.join("assets").join("models");
                if candidate.exists() {
                    return candidate;
                }
            }
        }
        PathBuf::from("assets/models")
    }

    pub fn status(&self) -> VisionStatus {
        let ep_status: EpStatus = self.ep.status();
        let models_dir = Self::resolve_models_dir();
        let models = check_models_status(&models_dir);
        let cached_count = self.mem_cache.lock().map(|c| c.len()).unwrap_or(0);
        VisionStatus {
            ep: ep_status,
            models,
            models_dir: models_dir.to_string_lossy().to_string(),
            cached_images_in_memory: cached_count,
            detector_model_id: DETECTOR_MODEL_ID.to_string(),
            mesh_model_id: MESH_MODEL_ID.to_string(),
            onnx_feature_enabled: cfg!(feature = "onnx"),
        }
    }

    pub fn set_force_cpu_only(&self, force: bool) -> VisionStatus {
        self.ep.set_force_cpu_only(force);
        self.status()
    }

    pub fn get_cached(&self, image_path: &Path) -> Result<Option<FaceAnalysisResult>> {
        let abs = image_path
            .canonicalize()
            .unwrap_or_else(|_| image_path.to_path_buf());
        let sha = compute_sha256_prefix(&abs)?;
        let cache_key = make_vision_cache_key(&sha, DETECTOR_MODEL_ID, MESH_MODEL_ID);

        if let Ok(mut mem) = self.mem_cache.lock() {
            if let Some(mut hit) = mem.get(&cache_key) {
                hit.from_cache = true;
                return Ok(Some(hit));
            }
        }

        if let Some(mut disk_hit) = load_analysis_from_disk(&abs, &cache_key)? {
            disk_hit.from_cache = true;
            if let Ok(mut mem) = self.mem_cache.lock() {
                mem.put(cache_key, disk_hit.clone());
            }
            return Ok(Some(disk_hit));
        }

        Ok(None)
    }

    pub fn analyze_image(
        &self,
        image_path: &Path,
        force_reanalyze: bool,
    ) -> Result<FaceAnalysisResult> {
        let abs = image_path
            .canonicalize()
            .unwrap_or_else(|_| image_path.to_path_buf());
        let sha = compute_sha256_prefix(&abs)?;
        let cache_key = make_vision_cache_key(&sha, DETECTOR_MODEL_ID, MESH_MODEL_ID);

        if !force_reanalyze {
            if let Some(cached) = self.get_cached(&abs)? {
                return Ok(cached);
            }
        }

        // Ensure EP is initialized safely (auto-fallback CUDA/DirectML/CoreML -> CPU, never panics)
        let active_ep = self.ep.ensure_initialized();

        // Decode image
        let decoder = JpegPngDecoder;
        let decoded = decoder.decode_full(&abs)?;

        // Run detector + mesh extractor
        let bboxes = self.detector.detect(&decoded, &active_ep)?;
        let faces = self.mesh.extract(&decoded, &bboxes, &active_ep)?;

        let result = FaceAnalysisResult {
            status: "ready".to_string(),
            cache_key: cache_key.clone(),
            detector_model: DETECTOR_MODEL_ID.to_string(),
            mesh_model: MESH_MODEL_ID.to_string(),
            execution_provider: active_ep.as_label().to_string(),
            from_cache: false,
            faces,
        };

        save_analysis_atomic(&abs, &result)?;
        if let Ok(mut mem) = self.mem_cache.lock() {
            mem.put(cache_key, result.clone());
        }

        Ok(result)
    }

    /// Saves a caller-provided landmark analysis (e.g., imported JSON or manual calibration)
    /// into the exact same deterministic disk + LRU cache.
    pub fn store_custom_analysis(
        &self,
        image_path: &Path,
        mut result: FaceAnalysisResult,
    ) -> Result<FaceAnalysisResult> {
        let abs = image_path
            .canonicalize()
            .unwrap_or_else(|_| image_path.to_path_buf());
        let sha = compute_sha256_prefix(&abs)?;
        let cache_key = make_vision_cache_key(&sha, DETECTOR_MODEL_ID, MESH_MODEL_ID);
        result.cache_key = cache_key.clone();
        result.from_cache = false;
        save_analysis_atomic(&abs, &result)?;
        if let Ok(mut mem) = self.mem_cache.lock() {
            mem.put(cache_key, result.clone());
        }
        Ok(result)
    }
}
