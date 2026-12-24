use super::types::FaceAnalysisResult;
use anyhow::{Context, Result};
use lru::LruCache;
use std::fs;
use std::io::Write;
use std::num::NonZeroUsize;
use std::path::{Path, PathBuf};

/// Deterministic cache key per SPEC.md §6.3:
/// `<sha256_prefix>__<detector_ver>_<mesh_ver>`
pub fn make_vision_cache_key(
    sha256_prefix: &str,
    detector_ver: &str,
    mesh_ver: &str,
) -> String {
    format!("{sha256_prefix}__{detector_ver}_{mesh_ver}")
}

pub fn vision_cache_dir(image_path: &Path, cache_key: &str) -> Result<PathBuf> {
    let parent = image_path
        .parent()
        .context("Đường dẫn ảnh không có thư mục cha")?;
    let dir = parent.join(".qa_cache").join(cache_key);
    fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn load_analysis_from_disk(
    image_path: &Path,
    cache_key: &str,
) -> Result<Option<FaceAnalysisResult>> {
    let parent = match image_path.parent() {
        Some(p) => p,
        None => return Ok(None),
    };
    let meta_path = parent
        .join(".qa_cache")
        .join(cache_key)
        .join("face_analysis.json");
    if !meta_path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&meta_path)
        .with_context(|| format!("Không thể đọc cache landmarks: {}", meta_path.display()))?;
    let parsed: FaceAnalysisResult = serde_json::from_str(&content)?;
    Ok(Some(parsed))
}

pub fn save_analysis_atomic(image_path: &Path, result: &FaceAnalysisResult) -> Result<PathBuf> {
    let dir = vision_cache_dir(image_path, &result.cache_key)?;
    let target = dir.join("face_analysis.json");
    let tmp = dir.join("face_analysis.json.tmp");

    let json = serde_json::to_string_pretty(result)?;
    {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(json.as_bytes())?;
        f.sync_all()?;
    }
    fs::rename(&tmp, &target)?;
    Ok(target)
}

pub struct VisionMemoryCache {
    inner: LruCache<String, FaceAnalysisResult>,
}

impl VisionMemoryCache {
    pub fn new(capacity: usize) -> Self {
        let cap = NonZeroUsize::new(capacity.max(1)).unwrap();
        Self {
            inner: LruCache::new(cap),
        }
    }

    pub fn get(&mut self, key: &str) -> Option<FaceAnalysisResult> {
        self.inner.get(key).cloned()
    }

    pub fn put(&mut self, key: String, value: FaceAnalysisResult) {
        self.inner.put(key, value);
    }

    pub fn len(&self) -> usize {
        self.inner.len()
    }
}
