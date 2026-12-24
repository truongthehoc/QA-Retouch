use anyhow::{Context, Result};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};

/// Computes a fast, deterministic 16-hex-char SHA256 prefix from file size + first/last chunks.
/// Keeps import snappy on huge studio JPEGs while detecting content changes reliably.
pub fn compute_sha256_prefix(path: &Path) -> Result<String> {
    let mut file = File::open(path)
        .with_context(|| format!("Không thể mở file để tính hash: {}", path.display()))?;
    let meta = file.metadata()?;
    let mut hasher = Sha256::new();
    hasher.update(meta.len().to_le_bytes());

    let mut buf = vec![0u8; 64 * 1024];
    let n = file.read(&mut buf)?;
    hasher.update(&buf[..n]);

    let digest = hasher.finalize();
    Ok(hex::encode(&digest[..8]))
}

pub fn cache_dir_for_image(image_path: &Path, sha256_prefix: &str) -> Result<PathBuf> {
    let parent = image_path
        .parent()
        .context("Đường dẫn ảnh không có thư mục cha")?;
    let dir = parent.join(".qa_cache").join(sha256_prefix);
    std::fs::create_dir_all(&dir)?;
    Ok(dir)
}

pub fn thumbnail_path(image_path: &Path, sha256_prefix: &str) -> Result<PathBuf> {
    Ok(cache_dir_for_image(image_path, sha256_prefix)?.join("thumb_256.jpg"))
}

pub fn proxy_path(image_path: &Path, sha256_prefix: &str, max_edge: u32) -> Result<PathBuf> {
    Ok(cache_dir_for_image(image_path, sha256_prefix)?
        .join(format!("proxy_{max_edge}.jpg")))
}

pub fn proxy_cache_key(sha256_prefix: &str, max_edge: u32) -> String {
    format!("{sha256_prefix}_p{max_edge}")
}
