use anyhow::{Context, Result};
use fast_image_resize::images::{Image, ImageRef};
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::{codecs::jpeg::JpegEncoder, DynamicImage, RgbImage};
use std::fs::File;
use std::io::BufWriter;
use std::path::Path;

pub const THUMB_MAX_EDGE: u32 = 256;
pub const DEFAULT_PROXY_MAX_EDGE: u32 = 1280;

pub fn compute_fit_dimensions(src_w: u32, src_h: u32, max_edge: u32) -> (u32, u32) {
    let longest = src_w.max(src_h);
    if longest <= max_edge || longest == 0 {
        return (src_w.max(1), src_h.max(1));
    }
    let scale = max_edge as f64 / longest as f64;
    let dst_w = ((src_w as f64 * scale).round() as u32).max(1);
    let dst_h = ((src_h as f64 * scale).round() as u32).max(1);
    (dst_w, dst_h)
}

/// Fast RGB8 resize using SIMD-accelerated bilinear convolution (no wasted RGBA alpha pass).
pub fn resize_image(img: &DynamicImage, max_edge: u32) -> Result<DynamicImage> {
    let (dst_w, dst_h) = compute_fit_dimensions(img.width(), img.height(), max_edge);
    if dst_w == img.width() && dst_h == img.height() {
        return Ok(img.clone());
    }

    let rgb_owned;
    let rgb_ref: &RgbImage = match img.as_rgb8() {
        Some(r) => r,
        None => {
            rgb_owned = img.to_rgb8();
            &rgb_owned
        }
    };

    let src_image = ImageRef::new(
        rgb_ref.width(),
        rgb_ref.height(),
        rgb_ref.as_raw(),
        PixelType::U8x3,
    )
    .context("Lỗi tạo buffer ảnh nguồn RGB8 khi resize")?;
    let mut dst_image = Image::new(dst_w, dst_h, PixelType::U8x3);

    let mut resizer = Resizer::new();
    let options = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Bilinear));
    resizer
        .resize(&src_image, &mut dst_image, &options)
        .context("Lỗi resize ảnh proxy/thumbnail")?;

    let out_buf = RgbImage::from_raw(dst_w, dst_h, dst_image.into_vec())
        .context("Lỗi chuyển buffer RGB sau resize")?;
    Ok(DynamicImage::ImageRgb8(out_buf))
}

/// Write JPEG atomically (.tmp -> rename) for cache safety, borrowing RGB8 directly when available.
pub fn write_jpeg_atomic(img: &DynamicImage, target: &Path, quality: u8) -> Result<()> {
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp_path = target.with_extension("jpg.tmp");
    {
        let file = File::create(&tmp_path)
            .with_context(|| format!("Không thể tạo file tạm: {}", tmp_path.display()))?;
        let writer = BufWriter::new(file);
        let mut encoder = JpegEncoder::new_with_quality(writer, quality);
        if let Some(rgb) = img.as_rgb8() {
            encoder
                .encode(
                    rgb.as_raw(),
                    rgb.width(),
                    rgb.height(),
                    image::ExtendedColorType::Rgb8,
                )
                .context("Lỗi mã hóa JPEG cache")?;
        } else {
            let rgb = img.to_rgb8();
            encoder
                .encode(
                    rgb.as_raw(),
                    rgb.width(),
                    rgb.height(),
                    image::ExtendedColorType::Rgb8,
                )
                .context("Lỗi mã hóa JPEG cache")?;
        }
    }
    std::fs::rename(&tmp_path, target)
        .with_context(|| format!("Lỗi ghi atomic file cache: {}", target.display()))?;
    Ok(())
}
