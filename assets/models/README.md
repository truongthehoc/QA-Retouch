# Local ONNX Models (`assets/models/`)

QA-Retouch runs **100% local AI** with **0 API cost**. Place the following quantized/FP16 `.onnx` models in this folder:

| File name | Model | Input | Purpose |
|---|---|---|---|
| `face_detector.onnx` | SCRFD 2.5G (`scrfd_2.5g_v1`) or BlazeFace | `320×320` / `640×640` | Face bounding boxes (multi-face) |
| `face_mesh_478.onnx` | MediaPipe FaceMesh V2 (`mediapipe_facemesh_478_v2`) | `256×256` crop | 468 face + 10 iris landmarks |
| `bisenet_face_parsing_512.onnx` | BiSeNet 19-class *(V0.4)* | `512×512` crop | Semantic masks for Makeup |

### Execution Provider Fallback
The Rust `VisionEngine` automatically selects the fastest safe Execution Provider and falls back cleanly without crashing:
- **Windows:** `CUDA → DirectML → CPU`
- **macOS:** `CoreML → CPU`
- **Linux:** `CUDA → CPU`

You can also toggle **Force CPU-only** directly inside the **Nắn mặt (V0.3)** Inspector tab.

### Testing Reshape Shader without `.onnx` files
In V0.3, if the `.onnx` weights are not yet present in this folder, click **Đặt khung mặt mẫu** inside the **Nắn mặt** tab to seed calibrated normalized face anchors into `.qa_cache/` and test all 5 real-time WebGL2 warp sliders (`jawSlim`, `cheekSlim`, `eyeEnlarge`, `noseNarrow`, `smileLift`) immediately.
