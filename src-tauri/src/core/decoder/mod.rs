pub mod jpeg_png;
pub mod raw_stub;

use anyhow::Result;
use image::DynamicImage;
use std::path::Path;

pub struct DecodedImage {
    pub image: DynamicImage,
    pub width: u32,
    pub height: u32,
    pub orientation: u16,
    pub format: String,
    pub color_space: String,
}

/// Abstract image decoder trait (extension point for future RAW formats such as LibRaw).
pub trait ImageDecoder: Send + Sync {
    #[allow(dead_code)]
    fn can_decode(&self, ext: &str) -> bool;
    fn decode_full(&self, path: &Path) -> Result<DecodedImage>;
    #[allow(dead_code)]
    fn decode_preview(&self, path: &Path, max_edge: u32) -> Result<DecodedImage> {
        let mut decoded = self.decode_full(path)?;
        let longest = decoded.width.max(decoded.height);
        if longest > max_edge {
            decoded.image = crate::core::proxy::resize_image(&decoded.image, max_edge)?;
            decoded.width = decoded.image.width();
            decoded.height = decoded.image.height();
        }
        Ok(decoded)
    }
}

pub fn is_supported_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| matches!(ext.to_ascii_lowercase().as_str(), "jpg" | "jpeg" | "png"))
        .unwrap_or(false)
}
