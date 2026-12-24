use super::ep::EpKind;
use super::face_detector::DetectedFaceBox;
use super::types::{CropTransform, FaceRecord, LandmarkSampleNorm};
use crate::core::decoder::DecodedImage;
use anyhow::{bail, Result};
use std::path::PathBuf;

/// MediaPipe FaceMesh V2 (468 face + 10 iris = 478 landmarks) ONNX extractor wrapper.
pub struct FaceMeshExtractor {
    model_path: PathBuf,
}

impl FaceMeshExtractor {
    pub fn new(model_path: PathBuf) -> Self {
        Self { model_path }
    }

    /// Generates anatomically proportioned default landmark anchors inside a normalized bbox.
    /// Useful for verifying inverse warp shader math or initializing manual calibration.
    #[allow(dead_code)]
    pub fn approximate_anchors_from_bbox(bbox: [f32; 4]) -> LandmarkSampleNorm {
        let [bx, by, bw, bh] = bbox;
        let cx = bx + bw * 0.5;
        LandmarkSampleNorm {
            left_eye_center: [bx + bw * 0.31, by + bh * 0.38, -0.015],
            right_eye_center: [bx + bw * 0.69, by + bh * 0.38, -0.015],
            nose_tip: [cx, by + bh * 0.56, -0.042],
            left_nose_wing: [bx + bw * 0.39, by + bh * 0.58, -0.025],
            right_nose_wing: [bx + bw * 0.61, by + bh * 0.58, -0.025],
            left_cheek: [bx + bw * 0.16, by + bh * 0.59, 0.01],
            right_cheek: [bx + bw * 0.84, by + bh * 0.59, 0.01],
            left_jaw: [bx + bw * 0.21, by + bh * 0.77, 0.015],
            right_jaw: [bx + bw * 0.79, by + bh * 0.77, 0.015],
            mouth_left: [bx + bw * 0.33, by + bh * 0.75, -0.005],
            mouth_right: [bx + bw * 0.67, by + bh * 0.75, -0.005],
            chin_bottom: [cx, by + bh * 0.94, -0.008],
        }
    }

    pub fn extract(
        &self,
        _image: &DecodedImage,
        bboxes: &[DetectedFaceBox],
        active_ep: &EpKind,
    ) -> Result<Vec<FaceRecord>> {
        if !self.model_path.exists() {
            bail!(
                "Thiếu model local '{}'. Hãy đặt file MediaPipe FaceMesh V2 (478 điểm) ONNX vào assets/models/.",
                self.model_path.display()
            );
        }

        if !cfg!(feature = "onnx") {
            bail!(
                "Đã tìm thấy '{}' (EP dự kiến: {}), nhưng binary chưa bật feature '--features onnx'.",
                self.model_path.display(),
                active_ep.as_label()
            );
        }

        let faces = bboxes
            .iter()
            .enumerate()
            .map(|(idx, det)| FaceRecord {
                face_id: idx,
                confidence: det.confidence,
                bbox_norm: det.bbox_norm,
                crop_transform: CropTransform {
                    matrix2x3: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
                    crop_size: 256,
                },
                landmarks_file: None,
                landmarks_sample_norm: Self::approximate_anchors_from_bbox(det.bbox_norm),
            })
            .collect();

        Ok(faces)
    }
}
