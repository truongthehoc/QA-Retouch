use anyhow::{Context, Result};
use fast_image_resize::images::Image;
use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::{codecs::jpeg::JpegEncoder, DynamicImage, RgbaImage};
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

pub fn resize_image(img: &DynamicImage, max_edge: u32) -> Result<DynamicImage> {
    let (dst_w, dst_h) = compute_fit_dimensions(img.width(), img.height(), max_edge);
    if dst_w == img.width() && dst_h == img.height() {
        return Ok(img.clone());
    }

    let rgba = img.to_rgba8();
    let src_image = Image::from_vec_u8(rgba.width(), rgba.height(), rgba.into_raw(), PixelType::U8x4)
        .context("Lỗi tạo buffer ảnh nguồn khi resize")?;
    let mut dst_image = Image::new(dst_w, dst_h, PixelType::U8x4);

    let mut resizer = Resizer::new();
    let options = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::CatmullRom));
    resizer
        .resize(&src_image, &mut dst_image, &options)
        .context("Lỗi resize ảnh proxy/thumbnail")?;

    let out_buf = RgbaImage::from_raw(dst_w, dst_h, dst_image.into_vec())
        .context("Lỗi chuyển buffer RGBA sau resize")?;
    Ok(DynamicImage::ImageRgba8(out_buf))
}

/// Write JPEG atomically (.tmp -> rename) for cache safety.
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
        let rgb = img.to_rgb8();
        encoder
            .encode(rgb.as_raw(), rgb.width(), rgb.height(), image::ExtendedColorType::Rgb8)
            .context("Lỗi mã hóa JPEG cache")?;
    }
    std::fs::rename(&tmp_path, target)
        .with_context(|| format!("Lỗi ghi atomic file cache: {}", target.display()))?;
    Ok(())
}
