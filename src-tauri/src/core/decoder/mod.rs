pub mod jpeg_png;
pub mod raw;
pub mod raw_stub;

use anyhow::Result;
use exif::{In, Tag};
use image::DynamicImage;
use std::fs::File;
use std::io::BufReader;
use std::path::Path;

pub struct DecodedImage {
    pub image: DynamicImage,
    pub width: u32,
    pub height: u32,
    pub orientation: u16,
    pub format: String,
    pub color_space: String,
}

/// Abstract image decoder trait (implemented by JpegPngDecoder and RawDecoder).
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

pub fn read_exif_orientation(path: &Path) -> u16 {
    let Ok(file) = File::open(path) else {
        return 1;
    };
    let mut reader = BufReader::new(file);
    let Ok(exif_data) = exif::Reader::new().read_from_container(&mut reader) else {
        return 1;
    };
    exif_data
        .get_field(Tag::Orientation, In::PRIMARY)
        .and_then(|field| field.value.get_uint(0))
        .map(|v| v as u16)
        .unwrap_or(1)
}

pub fn apply_orientation(img: DynamicImage, orientation: u16) -> DynamicImage {
    match orientation {
        2 => img.fliph(),
        3 => img.rotate180(),
        4 => img.flipv(),
        5 => img.rotate90().fliph(),
        6 => img.rotate90(),
        7 => img.rotate270().fliph(),
        8 => img.rotate270(),
        _ => img,
    }
}

pub fn is_raw_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(raw::is_raw_ext_str)
        .unwrap_or(false)
}

pub fn is_supported_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|ext| {
            matches!(ext.to_ascii_lowercase().as_str(), "jpg" | "jpeg" | "png")
                || raw::is_raw_ext_str(ext)
        })
        .unwrap_or(false)
}

pub fn decode_image_path(path: &Path) -> Result<DecodedImage> {
    if is_raw_extension(path) {
        raw::RawDecoder.decode_full(path)
    } else {
        jpeg_png::JpegPngDecoder.decode_full(path)
    }
}
