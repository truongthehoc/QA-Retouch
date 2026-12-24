use super::{DecodedImage, ImageDecoder};
use anyhow::{Context, Result};
use exif::{In, Tag};
use image::DynamicImage;
use std::fs::File;
use std::io::BufReader;
use std::path::Path;

pub struct JpegPngDecoder;

impl JpegPngDecoder {
    fn read_exif_orientation(path: &Path) -> u16 {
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

    fn apply_orientation(img: DynamicImage, orientation: u16) -> DynamicImage {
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
}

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
            Self::read_exif_orientation(path)
        } else {
            1
        };

        let raw_img = image::open(path)
            .with_context(|| format!("Không thể giải mã ảnh: {}", path.display()))?;
        let image = Self::apply_orientation(raw_img, orientation);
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
