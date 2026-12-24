//! Pure-Rust RAW embedded preview decoder.
//! Supports common camera RAW containers without requiring system LibRaw / C toolchains:
//! - Canon CR2 / CR3
//! - Sony ARW
//! - Nikon NEF / NRW
//! - Adobe / generic DNG
//! - Fujifilm RAF
//! - Olympus OM-System ORF
//! - Panasonic RW2
//! - Pentax PEF
//! - Samsung SRW
//! - Phase One IIQ / Hasselblad 3FR
//!
//! Extracts the largest embedded JPEG preview (preserving camera white balance & color profile)
//! for fast thumbnail/proxy generation, and applies EXIF orientation cleanly.

use super::{apply_orientation, read_exif_orientation, DecodedImage, ImageDecoder};
use anyhow::{bail, Context, Result};
use exif::{In, Tag};
use image::{DynamicImage, ImageFormat};
use std::io::Cursor;
use std::path::Path;

pub const RAW_EXTENSIONS: &[&str] = &[
    "cr2", "cr3", "arw", "nef", "nrw", "dng", "raf", "orf", "rw2", "pef", "srw", "iiq", "3fr",
];

pub fn is_raw_ext_str(ext: &str) -> bool {
    let lower = ext.to_ascii_lowercase();
    RAW_EXTENSIONS.iter().any(|&e| e == lower)
}

pub struct RawDecoder;

impl RawDecoder {
    /// Extract the embedded JPEG offset/length from a Fujifilm RAF header.
    fn extract_raf_jpeg(bytes: &[u8]) -> Option<&[u8]> {
        if bytes.len() < 92 || &bytes[0..15] != b"FUJIFILMCCD-RAW" {
            return None;
        }
        let offset = u32::from_be_bytes([bytes[84], bytes[85], bytes[86], bytes[87]]) as usize;
        let len = u32::from_be_bytes([bytes[88], bytes[89], bytes[90], bytes[91]]) as usize;
        if offset == 0 || len < 64 {
            return None;
        }
        let end = offset.checked_add(len)?;
        if end <= bytes.len() && bytes[offset] == 0xFF && bytes[offset + 1] == 0xD8 {
            Some(&bytes[offset..end])
        } else {
            None
        }
    }

    /// Recursively collect JPEG candidates inside ISO BMFF boxes (used by Canon CR3: PRVW / THMB / mdat).
    fn collect_cr3_jpeg_candidates<'a>(bytes: &'a [u8], out: &mut Vec<&'a [u8]>) {
        // Canon CR3 starts with ISO BMFF `ftyp` box whose major brand is `crx `
        if bytes.len() < 16 || &bytes[4..8] != b"ftyp" {
            return;
        }
        Self::walk_isobmff_boxes(bytes, 0, bytes.len(), out);
    }

    fn walk_isobmff_boxes<'a>(
        bytes: &'a [u8],
        start: usize,
        end: usize,
        out: &mut Vec<&'a [u8]>,
    ) {
        let mut pos = start;
        while pos + 8 <= end {
            let size32 =
                u32::from_be_bytes([bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]])
                    as usize;
            let box_type = &bytes[pos + 4..pos + 8];
            let (header_len, box_size) = if size32 == 1 {
                if pos + 16 > end {
                    break;
                }
                let size64 = u64::from_be_bytes([
                    bytes[pos + 8],
                    bytes[pos + 9],
                    bytes[pos + 10],
                    bytes[pos + 11],
                    bytes[pos + 12],
                    bytes[pos + 13],
                    bytes[pos + 14],
                    bytes[pos + 15],
                ]) as usize;
                (16, size64)
            } else if size32 == 0 {
                (8, end - pos)
            } else {
                (8, size32)
            };

            if box_size < header_len {
                break;
            }
            let box_end = match pos.checked_add(box_size) {
                Some(e) if e <= end => e,
                _ => break,
            };
            let payload_start = pos + header_len;

            match box_type {
                b"PRVW" => {
                    // Canon CR3 PRVW box: 16 bytes header + JPEG payload
                    let payload = &bytes[payload_start..box_end];
                    if let Some(jpos) = Self::find_jpeg_soi(payload) {
                        if let Some(jend) = Self::find_jpeg_end(&payload[jpos..]) {
                            out.push(&payload[jpos..jpos + jend]);
                        }
                    }
                }
                b"THMB" => {
                    // Canon CR3 THMB box: thumbnail JPEG payload
                    let payload = &bytes[payload_start..box_end];
                    if let Some(jpos) = Self::find_jpeg_soi(payload) {
                        if let Some(jend) = Self::find_jpeg_end(&payload[jpos..]) {
                            out.push(&payload[jpos..jpos + jend]);
                        }
                    }
                }
                b"uuid" => {
                    // Canon's CR3 metadata uuid box wraps nested boxes (e.g. PRVW) after 16-byte UUID
                    if payload_start + 16 < box_end {
                        Self::walk_isobmff_boxes(bytes, payload_start + 16, box_end, out);
                    }
                }
                b"moov" | b"trak" | b"mdia" | b"minf" | b"stbl" | b"meta" => {
                    let inner_start = if box_type == b"meta" && payload_start + 4 < box_end {
                        payload_start + 4
                    } else {
                        payload_start
                    };
                    Self::walk_isobmff_boxes(bytes, inner_start, box_end, out);
                }
                _ => {}
            }

            pos = box_end;
        }
    }

    fn find_jpeg_soi(slice: &[u8]) -> Option<usize> {
        let mut i = 0;
        while i + 3 < slice.len() {
            if slice[i] == 0xFF && slice[i + 1] == 0xD8 && slice[i + 2] == 0xFF {
                let m = slice[i + 3];
                if matches!(m, 0xE0..=0xEF | 0xDB | 0xC0 | 0xC2 | 0xC4 | 0xFE) {
                    return Some(i);
                }
            }
            i += 1;
        }
        None
    }

    /// Walk JPEG marker segments from SOI (`bytes[0..2] == 0xFF 0xD8`) to the matching EOI (`0xFF 0xD9`).
    /// Returns the total byte length of the JPEG stream if valid.
    fn find_jpeg_end(bytes: &[u8]) -> Option<usize> {
        if bytes.len() < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8 {
            return None;
        }
        let mut pos = 2;
        let len = bytes.len();

        while pos + 1 < len {
            // Find marker prefix 0xFF
            if bytes[pos] != 0xFF {
                return None;
            }
            // Skip fill bytes (0xFF padding)
            while pos < len && bytes[pos] == 0xFF {
                pos += 1;
            }
            if pos >= len {
                return None;
            }
            let marker = bytes[pos];
            pos += 1;

            // EOI
            if marker == 0xD9 {
                return Some(pos);
            }
            // Standalone markers with no length field
            if marker == 0x01 || (0xD0..=0xD8).contains(&marker) {
                continue;
            }
            // Read 2-byte big-endian segment length (includes the 2 length bytes)
            if pos + 2 > len {
                return None;
            }
            let seg_len = u16::from_be_bytes([bytes[pos], bytes[pos + 1]]) as usize;
            if seg_len < 2 || pos + seg_len > len {
                return None;
            }
            pos += seg_len;

            // After SOS (Start of Scan), scan entropy-coded data until real EOI
            if marker == 0xDA {
                while pos + 1 < len {
                    if bytes[pos] == 0xFF {
                        let next = bytes[pos + 1];
                        if next == 0x00 || (0xD0..=0xD7).contains(&next) {
                            pos += 2;
                            continue;
                        }
                        if next == 0xFF {
                            pos += 1;
                            continue;
                        }
                        if next == 0xD9 {
                            return Some(pos + 2);
                        }
                        // Unexpected marker inside scan; abort this candidate
                        if matches!(next, 0xC0..=0xCF | 0xDA | 0xDB | 0xDC | 0xDD | 0xE0..=0xEF) {
                            return None;
                        }
                    }
                    pos += 1;
                }
                return None;
            }
        }
        None
    }

    /// Scan arbitrary TIFF/RAW binary bytes for embedded JPEG streams (outside nested EXIF segments).
    fn scan_embedded_jpegs<'a>(bytes: &'a [u8], out: &mut Vec<&'a [u8]>) {
        const ENOUGH_PREVIEW_BYTES: usize = 1024 * 1024;
        let mut i = 0;
        let len = bytes.len();
        while i + 3 < len {
            let Some(rel) = bytes[i..].iter().position(|&b| b == 0xFF) else {
                break;
            };
            i += rel;
            if i + 3 >= len {
                break;
            }
            if bytes[i + 1] == 0xD8 && bytes[i + 2] == 0xFF {
                let m = bytes[i + 3];
                if matches!(m, 0xE0..=0xEF | 0xDB | 0xC0 | 0xC2 | 0xC4) {
                    if let Some(jlen) = Self::find_jpeg_end(&bytes[i..]) {
                        // Filter out tiny fragments; keep real thumbnails/previews (>= 4 KB)
                        if jlen >= 4096 {
                            out.push(&bytes[i..i + jlen]);
                            if jlen >= ENOUGH_PREVIEW_BYTES {
                                // Already found a high-res preview (>= 1 MB); skip scanning sensor data.
                                break;
                            }
                        }
                        i += jlen;
                        continue;
                    }
                }
            }
            i += 1;
        }
    }

    fn read_jpeg_orientation(jpeg_bytes: &[u8]) -> Option<u16> {
        let mut cursor = Cursor::new(jpeg_bytes);
        let exif_data = exif::Reader::new().read_from_container(&mut cursor).ok()?;
        exif_data
            .get_field(Tag::Orientation, In::PRIMARY)
            .and_then(|field| field.value.get_uint(0))
            .map(|v| v as u16)
    }

    fn decode_best_preview(bytes: &[u8], path: &Path) -> Result<(DynamicImage, u16)> {
        let mut candidates: Vec<&[u8]> = Vec::new();

        // 1. Fujifilm RAF direct offset
        if let Some(raf_jpeg) = Self::extract_raf_jpeg(bytes) {
            candidates.push(raf_jpeg);
        }

        // 2. Canon CR3 ISOBMFF box walker
        if candidates.is_empty() {
            Self::collect_cr3_jpeg_candidates(bytes, &mut candidates);
        }

        // 3. General TIFF/EXIF JPEG stream scan (CR2, ARW, NEF, NRW, DNG, ORF, RW2, PEF, SRW, IIQ, 3FR, CR3 fallback)
        if candidates.iter().all(|c| c.len() < 32_768) {
            Self::scan_embedded_jpegs(bytes, &mut candidates);
        }

        // Sort largest JPEG preview first (e.g. full-res preview before tiny 160x120 EXIF thumb)
        candidates.sort_by(|a, b| b.len().cmp(&a.len()));

        for candidate in candidates {
            if let Ok(img) = image::load_from_memory_with_format(candidate, ImageFormat::Jpeg) {
                let orientation = Self::read_jpeg_orientation(candidate)
                    .unwrap_or_else(|| read_exif_orientation(path));
                return Ok((img, orientation));
            }
        }

        // Last-resort attempt if a DNG/RAW file is readable directly by `image`
        if let Ok(img) = image::open(path) {
            let orientation = read_exif_orientation(path);
            return Ok((img, orientation));
        }

        bail!(
            "Không tìm thấy ảnh preview JPEG nhúng hợp lệ trong file RAW: {}",
            path.display()
        )
    }
}

impl ImageDecoder for RawDecoder {
    fn can_decode(&self, ext: &str) -> bool {
        is_raw_ext_str(ext)
    }

    fn decode_full(&self, path: &Path) -> Result<DecodedImage> {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("raw")
            .to_ascii_lowercase();

        let bytes = std::fs::read(path)
            .with_context(|| format!("Không thể đọc file RAW: {}", path.display()))?;

        let (raw_img, orientation) = Self::decode_best_preview(&bytes, path)?;
        let image = apply_orientation(raw_img, orientation);
        let width = image.width();
        let height = image.height();

        Ok(DecodedImage {
            image,
            width,
            height,
            orientation,
            format: ext,
            color_space: "srgb".to_string(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{codecs::jpeg::JpegEncoder, RgbImage};

    fn make_jpeg(w: u32, h: u32) -> Vec<u8> {
        let img = RgbImage::from_fn(w, h, |x, y| {
            image::Rgb([(x % 255) as u8, (y % 255) as u8, 128])
        });
        let mut buf = Vec::new();
        let mut enc = JpegEncoder::new_with_quality(&mut buf, 85);
        enc.encode(img.as_raw(), w, h, image::ExtendedColorType::Rgb8)
            .unwrap();
        buf
    }

    #[test]
    fn recognizes_raw_extensions() {
        assert!(is_raw_ext_str("CR3"));
        assert!(is_raw_ext_str("arw"));
        assert!(is_raw_ext_str("NEF"));
        assert!(is_raw_ext_str("dng"));
        assert!(is_raw_ext_str("raf"));
        assert!(!is_raw_ext_str("jpg"));
        assert!(!is_raw_ext_str("png"));
    }

    #[test]
    fn extracts_raf_embedded_jpeg() {
        let jpeg = make_jpeg(160, 120);
        let mut raw = vec![0u8; 128];
        raw[0..15].copy_from_slice(b"FUJIFILMCCD-RAW");
        let offset = 128u32;
        let len = jpeg.len() as u32;
        raw[84..88].copy_from_slice(&offset.to_be_bytes());
        raw[88..92].copy_from_slice(&len.to_be_bytes());
        raw.extend_from_slice(&jpeg);

        let extracted = RawDecoder::extract_raf_jpeg(&raw).expect("RAF JPEG should extract");
        assert_eq!(extracted.len(), jpeg.len());
    }

    #[test]
    fn extracts_largest_tiff_embedded_jpeg() {
        let small = make_jpeg(80, 60);
        let large = make_jpeg(640, 480);
        assert!(large.len() > 4096);

        let mut blob = vec![0x49, 0x49, 0x2A, 0x00]; // TIFF LE magic
        blob.extend_from_slice(&vec![0u8; 64]);
        blob.extend_from_slice(&small);
        blob.extend_from_slice(&vec![0xAA; 64]);
        blob.extend_from_slice(&large);
        blob.extend_from_slice(&vec![0u8; 32]);

        let mut candidates = Vec::new();
        RawDecoder::scan_embedded_jpegs(&blob, &mut candidates);
        candidates.sort_by(|a, b| b.len().cmp(&a.len()));
        assert!(!candidates.is_empty());
        assert_eq!(candidates[0].len(), large.len());
    }

    #[test]
    fn extracts_cr3_prvw_jpeg() {
        let jpeg = make_jpeg(320, 240);
        // Build minimal ftyp + PRVW box
        let mut blob = Vec::new();
        blob.extend_from_slice(&20u32.to_be_bytes());
        blob.extend_from_slice(b"ftypcrx ");
        blob.extend_from_slice(&[0u8; 8]);

        let prvw_size = (8 + 16 + jpeg.len()) as u32;
        blob.extend_from_slice(&prvw_size.to_be_bytes());
        blob.extend_from_slice(b"PRVW");
        blob.extend_from_slice(&[0u8; 16]);
        blob.extend_from_slice(&jpeg);

        let mut candidates = Vec::new();
        RawDecoder::collect_cr3_jpeg_candidates(&blob, &mut candidates);
        assert_eq!(candidates.len(), 1);
        assert_eq!(candidates[0].len(), jpeg.len());
    }
}
