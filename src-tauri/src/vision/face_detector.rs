use super::ep::EpKind;
use crate::core::decoder::DecodedImage;
use anyhow::{bail, Result};
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct DetectedFaceBox {
    pub confidence: f32,
    /// Normalized [x, y, width, height] in [0, 1]
    pub bbox_norm: [f32; 4],
}

/// SCRFD / BlazeFace ONNX detector wrapper.
/// Returns clear actionable guidance when local `.onnx` model file or ONNX feature is absent.
pub struct FaceDetector {
    model_path: PathBuf,
}

impl FaceDetector {
    pub fn new(model_path: PathBuf) -> Self {
        Self { model_path }
    }

    pub fn detect(
        &self,
        _image: &DecodedImage,
        active_ep: &EpKind,
    ) -> Result<Vec<DetectedFaceBox>> {
        if !self.model_path.exists() {
            bail!(
                "Thiếu model local '{}'. Hãy đặt file SCRFD/BlazeFace ONNX vào assets/models/ (hoặc dùng nút 'Đặt khung mặt mẫu' để kiểm thử thuật toán nắn mặt WebGL2).",
                self.model_path.display()
            );
        }

        if !cfg!(feature = "onnx") {
            bail!(
                "Đã tìm thấy '{}' (EP dự kiến: {}), nhưng binary chưa bật feature '--features onnx'. Hãy xem assets/models/README.md để kích hoạt runtime ONNX hoặc dùng chế độ khung mặt mẫu để test Reshape.",
                self.model_path.display(),
                active_ep.as_label()
            );
        }

        // Hook point for `ort::Session` preprocessing (letterbox 320/640) -> inference -> NMS
        bail!("Chưa gắn session ort::Session cho SCRFD.")
    }
}
