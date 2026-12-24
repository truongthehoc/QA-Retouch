//! Placeholder extension point for future RAW formats (.CR3, .ARW, .NEF, .DNG) via LibRaw.
//! Not implemented in Milestone V0.1 per SPEC.md.

use super::{DecodedImage, ImageDecoder};
use anyhow::{bail, Result};
use std::path::Path;

#[allow(dead_code)]
pub struct RawDecoderStub;

impl ImageDecoder for RawDecoderStub {
    fn can_decode(&self, ext: &str) -> bool {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "cr3" | "cr2" | "arw" | "nef" | "dng"
        )
    }

    fn decode_full(&self, path: &Path) -> Result<DecodedImage> {
        bail!(
            "Định dạng RAW chưa được hỗ trợ ở V0.1: {}",
            path.display()
        )
    }
}
