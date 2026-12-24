//! Image export command supporting multiple formats (JPEG, PNG, WebP, TIFF),
//! quality levels, and color space conversions (sRGB, Display P3, Adobe RGB, ProPhoto RGB).

use anyhow::{bail, Context, Result};
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::codecs::tiff::TiffEncoder;
use image::codecs::webp::WebPEncoder;
use image::{ExtendedColorType, ImageEncoder};
use rayon::prelude::*;
use serde::Serialize;
use std::fs::File;
use std::io::BufWriter;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub output_path: String,
    pub bytes_written: u64,
    pub width: u32,
    pub height: u32,
    pub format: String,
    pub color_space: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportColorSpace {
    Srgb,
    DisplayP3,
    AdobeRgb,
    ProPhotoRgb,
}

impl ExportColorSpace {
    pub fn parse(s: &str) -> Result<Self> {
        match s.to_ascii_lowercase().as_str() {
            "srgb" => Ok(Self::Srgb),
            "display-p3" | "displayp3" | "p3" => Ok(Self::DisplayP3),
            "adobe-rgb" | "adobergb" | "adobe-rgb-1998" => Ok(Self::AdobeRgb),
            "prophoto-rgb" | "prophotorgb" | "romm" => Ok(Self::ProPhotoRgb),
            other => bail!("Hệ màu không được hỗ trợ: {other}"),
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Srgb => "sRGB",
            Self::DisplayP3 => "Display P3",
            Self::AdobeRgb => "Adobe RGB (1998)",
            Self::ProPhotoRgb => "ProPhoto RGB",
        }
    }
}

#[inline]
fn srgb_to_linear(v: f32) -> f32 {
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

#[inline]
fn linear_to_srgb(v: f32) -> f32 {
    let c = v.clamp(0.0, 1.0);
    if c <= 0.0031308 {
        c * 12.92
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    }
}

#[inline]
fn linear_to_gamma(v: f32, gamma: f32) -> f32 {
    v.clamp(0.0, 1.0).powf(1.0 / gamma)
}

#[inline]
fn mul3(m: [[f32; 3]; 3], r: f32, g: f32, b: f32) -> (f32, f32, f32) {
    (
        m[0][0] * r + m[0][1] * g + m[0][2] * b,
        m[1][0] * r + m[1][1] * g + m[1][2] * b,
        m[2][0] * r + m[2][1] * g + m[2][2] * b,
    )
}

// Standard sRGB (D65) -> Display P3 (D65) linear matrix
const SRGB_TO_DISPLAY_P3: [[f32; 3]; 3] = [
    [0.8224621, 0.1775380, 0.0000000],
    [0.0331941, 0.9668058, 0.0000000],
    [0.0170827, 0.0723974, 0.9105199],
];

// Standard sRGB (D65) -> Adobe RGB (1998) (D65) linear matrix
const SRGB_TO_ADOBE_RGB: [[f32; 3]; 3] = [
    [0.7151522, 0.2848478, 0.0000000],
    [0.0000000, 1.0000000, 0.0000000],
    [0.0000000, 0.0411657, 0.9588343],
];

// Standard sRGB (D65) -> ProPhoto RGB / ROMM (D50, Bradford adapted) linear matrix
const SRGB_TO_PROPHOTO_RGB: [[f32; 3]; 3] = [
    [0.529317, 0.330092, 0.140588],
    [0.098368, 0.873465, 0.028169],
    [0.016879, 0.117663, 0.865457],
];

/// Convert RGBA8 (in sRGB) to packed RGB8 in the target color space.
pub fn convert_rgba_srgb_to_rgb(rgba: &[u8], color_space: ExportColorSpace) -> Vec<u8> {
    let pixel_count = rgba.len() / 4;
    let mut rgb = vec![0u8; pixel_count * 3];

    if color_space == ExportColorSpace::Srgb {
        rgb.par_chunks_mut(3)
            .enumerate()
            .for_each(|(i, out)| {
                let idx = i * 4;
                out[0] = rgba[idx];
                out[1] = rgba[idx + 1];
                out[2] = rgba[idx + 2];
            });
        return rgb;
    }

    rgb.par_chunks_mut(3)
        .enumerate()
        .for_each(|(i, out)| {
            let idx = i * 4;
            let lr = srgb_to_linear(rgba[idx] as f32 / 255.0);
            let lg = srgb_to_linear(rgba[idx + 1] as f32 / 255.0);
            let lb = srgb_to_linear(rgba[idx + 2] as f32 / 255.0);

            let (tr, tg, tb) = match color_space {
                ExportColorSpace::DisplayP3 => {
                    let (r, g, b) = mul3(SRGB_TO_DISPLAY_P3, lr, lg, lb);
                    (linear_to_srgb(r), linear_to_srgb(g), linear_to_srgb(b))
                }
                ExportColorSpace::AdobeRgb => {
                    let (r, g, b) = mul3(SRGB_TO_ADOBE_RGB, lr, lg, lb);
                    (
                        linear_to_gamma(r, 2.19921875),
                        linear_to_gamma(g, 2.19921875),
                        linear_to_gamma(b, 2.19921875),
                    )
                }
                ExportColorSpace::ProPhotoRgb => {
                    let (r, g, b) = mul3(SRGB_TO_PROPHOTO_RGB, lr, lg, lb);
                    (
                        linear_to_gamma(r, 1.8),
                        linear_to_gamma(g, 1.8),
                        linear_to_gamma(b, 1.8),
                    )
                }
                ExportColorSpace::Srgb => unreachable!(),
            };

            out[0] = (tr * 255.0).round().clamp(0.0, 255.0) as u8;
            out[1] = (tg * 255.0).round().clamp(0.0, 255.0) as u8;
            out[2] = (tb * 255.0).round().clamp(0.0, 255.0) as u8;
        });

    rgb
}

fn write_encoded_atomic(
    output_path: &Path,
    rgb: &[u8],
    width: u32,
    height: u32,
    format: &str,
    quality: u8,
) -> Result<u64> {
    if let Some(parent) = output_path.parent() {
        std::fs::create_dir_all(parent)?;
    }

    let tmp_name = format!(
        "{}.tmp",
        output_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("export")
    );
    let tmp_path = output_path.with_file_name(tmp_name);

    {
        let file = File::create(&tmp_path)
            .with_context(|| format!("Không thể tạo file tạm: {}", tmp_path.display()))?;
        let writer = BufWriter::new(file);

        match format {
            "jpeg" | "jpg" => {
                let q = quality.clamp(1, 100);
                let mut encoder = JpegEncoder::new_with_quality(writer, q);
                encoder
                    .encode(rgb, width, height, ExtendedColorType::Rgb8)
                    .context("Lỗi mã hóa ảnh JPEG")?;
            }
            "png" => {
                let encoder = PngEncoder::new(writer);
                encoder
                    .write_image(rgb, width, height, ExtendedColorType::Rgb8)
                    .context("Lỗi mã hóa ảnh PNG")?;
            }
            "webp" => {
                let encoder = WebPEncoder::new_lossless(writer);
                encoder
                    .encode(rgb, width, height, ExtendedColorType::Rgb8)
                    .context("Lỗi mã hóa ảnh WebP")?;
            }
            "tiff" | "tif" => {
                let encoder = TiffEncoder::new(writer);
                encoder
                    .write_image(rgb, width, height, ExtendedColorType::Rgb8)
                    .context("Lỗi mã hóa ảnh TIFF")?;
            }
            other => bail!("Định dạng xuất không được hỗ trợ: {other}"),
        }
    }

    std::fs::rename(&tmp_path, output_path)
        .with_context(|| format!("Lỗi ghi atomic file xuất: {}", output_path.display()))?;

    let bytes_written = std::fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
    Ok(bytes_written)
}

#[tauri::command]
pub async fn export_rendered_image(
    output_path: String,
    width: u32,
    height: u32,
    rgba_bytes: Vec<u8>,
    format: String,
    quality: u8,
    color_space: String,
) -> Result<ExportResult, String> {
    if width == 0 || height == 0 {
        return Err("Kích thước ảnh xuất không hợp lệ.".to_string());
    }
    let expected_len = (width as usize)
        .checked_mul(height as usize)
        .and_then(|p| p.checked_mul(4))
        .ok_or_else(|| "Kích thước buffer ảnh vượt giới hạn.".to_string())?;
    if rgba_bytes.len() != expected_len {
        return Err(format!(
            "Kích thước dữ liệu ảnh không khớp ({} != {}).",
            rgba_bytes.len(),
            expected_len
        ));
    }

    let fmt_lower = format.to_ascii_lowercase();
    let cs = ExportColorSpace::parse(&color_space).map_err(|e| e.to_string())?;

    tauri::async_runtime::spawn_blocking(move || {
        let rgb = convert_rgba_srgb_to_rgb(&rgba_bytes, cs);
        let out_path = Path::new(&output_path);
        let bytes_written =
            write_encoded_atomic(out_path, &rgb, width, height, &fmt_lower, quality)
                .map_err(|e| e.to_string())?;

        Ok(ExportResult {
            output_path,
            bytes_written,
            width,
            height,
            format: fmt_lower,
            color_space: cs.label().to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_srgb_identity() {
        let rgba = vec![120, 60, 200, 255, 0, 255, 128, 255];
        let rgb = convert_rgba_srgb_to_rgb(&rgba, ExportColorSpace::Srgb);
        assert_eq!(rgb, vec![120, 60, 200, 0, 255, 128]);
    }

    #[test]
    fn converts_wide_gamut_preserves_white_and_black() {
        let rgba = vec![0, 0, 0, 255, 255, 255, 255, 255];
        for cs in [
            ExportColorSpace::DisplayP3,
            ExportColorSpace::AdobeRgb,
            ExportColorSpace::ProPhotoRgb,
        ] {
            let rgb = convert_rgba_srgb_to_rgb(&rgba, cs);
            assert_eq!(&rgb[0..3], &[0, 0, 0], "Black must stay black for {cs:?}");
            for &ch in &rgb[3..6] {
                assert!(ch >= 254, "White must stay ~255 for {cs:?}, got {ch}");
            }
        }
    }
}
