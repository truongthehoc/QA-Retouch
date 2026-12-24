use super::{apply_orientation, read_exif_orientation, DecodedImage, ImageDecoder};
use anyhow::{Context, Result};
use std::path::Path;

pub struct JpegPngDecoder;

impl ImageDecoder for JpegPngDecoder {
    fn can_decode(&self, ext: &str) -> bool {
        matches!(ext.to_ascii_lowercase().as_str(), "jpg" | "jpeg" | "png")
    }

    fn decode_full(&self, path: &Path) -> Result<DecodedImage> {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();

        let orientation = if ext == "jpg" || ext == "jpeg" {
            read_exif_orientation(path)
        } else {
            1
        };

        let raw_img = image::open(path)
            .with_context(|| format!("Không thể giải mã ảnh: {}", path.display()))?;
        let image = apply_orientation(raw_img, orientation);
        let width = image.width();
        let height = image.height();
        let format = if ext == "png" { "png" } else { "jpeg" }.to_string();

        Ok(DecodedImage {
            image,
            width,
            height,
            orientation,
            format,
            color_space: "srgb".to_string(),
        })
    }
}
