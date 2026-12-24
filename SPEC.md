# QA-Retouch — Technical Specification (`SPEC.md`)

> **Phiên bản tài liệu:** 1.0.0  
> **Triết lý cốt lõi:** Local-first • 0 đồng chi phí API/token • Xử lý real-time mượt mà • Non-destructive Editing  
> **Phạm vi tài liệu:** Kiến trúc hệ thống & thiết kế kỹ thuật chi tiết cho MVP (Phase 1 & Phase 2). **Chưa triển khai mã nguồn ở bước này.**

---

## 1. Tổng quan & Mục tiêu sản phẩm

**QA-Retouch** là ứng dụng desktop xử lý và retouch ảnh chân dung hàng loạt (tương tự MagiMir), hướng tới thợ chụp ảnh, studio cưới/lookbook và người làm hậu kỳ cá nhân cần tốc độ cao, bảo mật dữ liệu ảnh tuyệt đối và không phụ thuộc internet hay chi phí gọi API theo lượt.

### 1.1. Phạm vi tính năng MVP (Phase 1 & 2)

| Nhóm tính năng | Chi tiết MVP | Phase |
|---|---|---|
| **Import & Quản lý** | Đọc ảnh `JPEG`/`PNG` (kiến trúc mở sẵn adapter cho `RAW`: `.CR3`, `.ARW`, `.NEF`, `.DNG`). Hiển thị danh sách thumbnail (filmstrip/grid). Xem trước **Before/After** ở 2 chế độ: thanh trượt chia đôi (split view) và nhấn giữ chuột/phím (`Space` hoặc chuột phải) để xem ảnh gốc. | Phase 1 |
| **Chỉnh màu cơ bản** | Exposure, Contrast, Highlights, Shadows, White Balance (Temperature/Tint), HSL (8 dải màu), Curves (Master RGB + R/G/B), LUT 3D (`.cube`). **Batch Sync**: sao chép toàn bộ hoặc chọn lọc từng nhóm thông số sang nhiều ảnh. | Phase 1 |
| **Nắn mặt & Dáng (Liquify/Reshape)** | Tự động phát hiện điểm mốc khuôn mặt (Face Landmarks) để điều khiển bằng thanh trượt: thon hàm, gọn má, to mắt, thu nhỏ mũi, nâng khóe môi. Thiết kế mở để bổ sung nắn dáng/body ở giai đoạn sau. | Phase 2 |
| **Makeup tự động** | Son môi (màu, độ đậm, độ bóng), má hồng, phấn mắt, làm sáng/trắng răng, kẻ lông mày & eyeliner — giữ nguyên vân da/vân môi tự nhiên. | Phase 2 |
| **Batch Export** | Áp toàn bộ pipeline lên ảnh gốc full-resolution theo hàng đợi đa luồng, xuất `JPEG`/`PNG` tùy chỉnh chất lượng và quy tắc đặt tên. | Phase 2 |

### 1.2. Ràng buộc kiến trúc bắt buộc (Hard Constraints)

> [!CAUTION]
> Các ràng buộc sau là bất biến trong toàn bộ quá trình thiết kế và triển khai. Mọi đề xuất vi phạm đều bị từ chối ở bước code review.

1. **100% Local Processing:** Tuyệt đối **không** gọi LLM token hay bất kỳ API AI tạo sinh cloud nào (Replicate, fal.ai, OpenAI, v.v.) cho các tính năng MVP. Toàn bộ model CV được đóng gói nội bộ (bundled) hoặc tải 1 lần dưới dạng file `.onnx` local.
2. **Tách biệt Preview và Export:**
   - Khi người dùng kéo thanh trượt trên UI: chỉ render **real-time** trên ảnh **proxy** (cạnh dài tối đa `1280px` mặc định, tùy chọn `1600px` cho màn hình 2K/4K).
   - Khi người dùng bấm **Export**: chạy toàn bộ pipeline với cùng công thức toán học (parity) lên ảnh gốc **full-resolution**.
3. **Non-destructive Editing:** Không bao giờ ghi đè file ảnh gốc. Mọi thông số chỉnh sửa, cache landmarks và lịch sử trạng thái được lưu dưới dạng **JSON sidecar** (`.qaretouch.json`) kết hợp index project local, cho phép đóng/mở lại tiếp tục chỉnh sửa hoặc đồng bộ hàng loạt.

---

## 2. Đề xuất & Chốt Tech Stack

### 2.1. So sánh các phương án kiến trúc Desktop & Graphics

| Tiêu chí | Phương án A: **Tauri v2 (Rust) + React/Vite + WebGL2/GLSL + ONNX Runtime (`ort`)** | Phương án B: Electron + React + WebGL2 + Python Sidecar (FastAPI/MediaPipe) | Phương án C: Qt 6 / C++ Native + OpenGL/Vulkan + ONNX Runtime C++ |
|---|---|---|---|
| **Kích thước bộ cài** | **Rất nhẹ (~15–30 MB + ~40–60 MB models)** | Rất nặng (150 MB Electron + 400–800 MB Python env) | Nhẹ–Trung bình (~40–80 MB) |
| **Hiệu năng UI Preview** | **60 FPS real-time** (GPU WebGL2 trực tiếp trong WebView) | 60 FPS real-time, nhưng tốn RAM nền cao hơn | 60+ FPS tối ưu nhất |
| **Tốc độ phát triển UI** | **Nhanh** (React, TypeScript, Tailwind, hệ sinh thái UI phong phú) | Nhanh | Chậm (QML/C++ khó tùy biến slider/curve phức tạp) |
| **Inference Local (CV/AI)** | **Nhanh & gọn** (`ort` Rust gọi thẳng CoreML / DirectML / CUDA / CPU) | Dễ prototype, nhưng quản lý process Python & đóng gói PyInstaller rất dễ lỗi trên máy người dùng | Nhanh nhất, nhưng code tốn thời gian gấp 2–3× |
| **Full-res Batch Export** | **Đa luồng gốc bằng Rust (`rayon`) + headless GPU shader (`wgpu`/GLES)** | Phải truyền ảnh lớn qua IPC/HTTP local → nghẽn RAM & chậm | Tối ưu nhất |
| **Độ ổn định phân phối** | **Cao** (1 binary duy nhất + thư mục models) | Thấp hơn (xung đột DLL, antivirus cảnh báo Python sidecar) | Cao |

### 2.2. Tech Stack được chốt

- **Desktop Shell & Backend Core:** **Tauri v2** (Rust 1.80+)
  - Quản lý filesystem, đọc/ghi JSON sidecar, tạo proxy, hàng đợi Batch Export song song (`rayon` + `tokio`), và chạy inference CV.
- **Frontend UI:** **React 19 + TypeScript + Vite + Tailwind CSS + Zustand** (quản lý state edit non-destructive + undo/redo stack).
- **Real-time Preview Render Engine:** **WebGL2 + Custom GLSL ES 3.00 Shaders**
  - Chạy trực tiếp trên GPU của máy người dùng thông qua `<canvas>` WebGL2.
  - Chuỗi **multi-pass FBO Ping-Pong** đảm bảo độ trễ kéo thanh trượt `< 16ms` (60 FPS) ở độ phân giải proxy `1280px` / `1600px`.
- **Full-Resolution Export Render Engine:** **Rust + `wgpu` (Headless GPU Compute/Render)** với bộ shader được kiểm chứng **tương đương toán học (shader parity)** với WebGL2 GLSL thông qua chuẩn chuyển đổi `naga` (tích hợp sẵn trong hệ sinh thái `wgpu`), kèm **Tiled Processing** cho ảnh độ phân giải cực lớn (40–100 MP) và fallback CPU khi không có GPU.
- **Computer Vision / Local AI Runtime:** **Rust `ort` (ONNX Runtime)**
  - **Chiến lược Execution Provider (EP) an toàn & Auto-fallback (chống crash):**
    - Khởi tạo session `ort` bên trong khối kiểm tra lỗi an toàn theo thứ tự ưu tiên theo nền tảng:
      - **Windows:** `CUDA EP` → `DirectML EP` → **`CPU EP`**
      - **macOS:** `CoreML EP` → **`CPU EP`**
      - **Linux:** `CUDA EP` → **`CPU EP`**
    - Nếu thiếu DLL/runtime (ví dụ thiếu `cudart`/`cudnn`), driver GPU cũ, VRAM không đủ, hoặc tạo session GPU trả về lỗi → **tự động bắt lỗi (no panic/crash), ghi log chẩn đoán, đánh dấu session fallback và khởi tạo lại mượt mà bằng `CPU EP` đa luồng** kèm thông báo trạng thái nhẹ trên UI (chỉ báo nhỏ, không chặn luồng làm việc).
    - Hỗ trợ tùy chọn ép chế độ `CPU-only` trong cài đặt để gỡ lỗi hoặc chạy ổn định trên máy cấu hình yếu.
  - **Các model ONNX đóng gói local (0 đồng API):**
    1. **Face Detector:** `SCRFD` hoặc `MediaPipe BlazeFace Short/Full Range` (`.onnx`, ~1–4 MB) — tìm bounding box khuôn mặt nhanh.
    2. **Face Landmarks:** **MediaPipe Face Landmarker / FaceMesh V2** (`.onnx`, ~4–12 MB) — xuất **468 điểm mốc khuôn mặt** (+ 10 điểm mống mắt = 478 điểm) với tọa độ `(x, y, z)` chuẩn hóa.
    3. **Face Parsing / Semantic Segmentation:** **BiSeNet (ResNet18/MobileNet backbone)** (`.onnx`, ~20–50 MB, FP16/INT8) — phân vùng 19 lớp khuôn mặt trên ảnh crop `512×512` (da, môi trên/dưới, răng/trong miệng, mắt, lông mày, mũi, tóc, v.v.).
- **Giải mã ảnh & Lưu trữ:**
  - `image` + `zune-jpeg` / `turbojpeg` (giải mã & nén JPEG siêu nhanh), `fast_image_resize` (tạo proxy chất lượng cao Lanczos3/CatmullRom).
  - **Mở rộng RAW (tương lai):** Thiết kế trait `ImageDecoder` trừu tượng ở tầng Rust để cắm `LibRaw` (`libraw-rs`) mà không thay đổi pipeline phía sau.
  - **Cơ sở dữ liệu Project:** `rusqlite` (chỉ lưu index danh sách ảnh, trạng thái cache, lịch sử project) + **file JSON sidecar** đặt cạnh ảnh gốc hoặc trong thư mục project để đảm bảo tính di động và non-destructive.

> [!TIP]
> **Ghi chú thực tế khi làm MVP V0.3:** Nếu nhóm cần kiểm chứng nhanh chất lượng model BiSeNet/MediaPipe trước khi viết phần pre/post-processing bằng Rust, có thể dùng một script Python nhỏ **chỉ ở môi trường dev** để xuất/so khớp trọng số `.onnx` và tensor output chuẩn (golden test fixtures), sau đó sản phẩm cuối vẫn chạy 100% bằng Rust `ort` — không đóng gói Python runtime vào app.

---

## 3. Kiến trúc tổng thể & Luồng dữ liệu

```mermaid
flowchart TB
    subgraph UI["Frontend (React + TypeScript + WebGL2)"]
        Gallery["Thumbnail Filmstrip & Batch Sync UI"]
        State["Zustand Store (Non-destructive Edit JSON)"]
        Preview["WebGL2 Real-Time Engine (GLSL ES 3.00)"]
        Controls["Sliders: Color / Reshape / Makeup"]
        Controls --> State
        State -->|Uniforms & LUTs < 16ms| Preview
        Gallery --> State
    end

    subgraph Core["Rust Core (Tauri v2 Backend)"]
        Decoder["ImageDecoder (JPEG/PNG, future RAW)"]
        Proxy["Proxy Generator (max 1280/1600px)"]
        CV["ONNX Runtime Pool (FaceMesh 478 + BiSeNet)"]
        Store["Sidecar JSON Manager (.qaretouch.json)"]
        Cache["Local Disk Cache (Proxy, Landmarks, Masks)"]
        Exporter["Batch Export Queue (wgpu / Tiled Full-Res)"]
    end

    Disk["Original Images (Read-Only)"] --> Decoder
    Decoder --> Proxy --> Cache
    Proxy --> CV --> Cache
    Cache -->|Proxy Texture + Mask Atlas + Landmarks| Preview
    State <-->|Debounced Read/Write| Store
    Store -->|Edit JSON| Exporter
    Disk -->|Full-Res Pixels| Exporter
    Cache -->|Landmarks & Upscaled Masks| Exporter
    Exporter --> Out["Exported Output Folder (Never overwrites source)"]
```

### 3.1. Ba luồng thực thi tách biệt (Decoupled Execution Lanes)

1. **Interactive UI / Render Lane (60 FPS):** Chỉ đọc proxy texture, mask atlas và `edit_state` trong RAM/VRAM. Kéo thanh trượt **không bao giờ** gọi lại Rust backend hay chạy lại model AI.
2. **Background CV & Proxy Lane:** Khi import 100 ảnh, Rust tạo thumbnail + proxy trước (ưu tiên ảnh đang được chọn), sau đó chạy hàng đợi Face Detection → FaceMesh → BiSeNet theo worker pool giới hạn số luồng để không giật UI. Kết quả được lưu cache xuống đĩa.
3. **Batch Export Lane:** Chạy độc lập theo `rayon` queue, đọc ảnh gốc full-res theo từng ảnh (hoặc tile), tái dựng biến dạng lưới + mask + shader pipeline trên full-res, ghi file kết quả và báo progress qua Tauri event.

---

## 4. Cấu trúc thư mục dự án (Project Structure)

```text
QA-Retouch/
├── SPEC.md                        # Tài liệu đặc tả kỹ thuật (file này)
├── package.json
├── pnpm-lock.yaml
├── vite.config.ts
├── tsconfig.json
├── index.html
│
├── src/                           # Frontend React + TypeScript + WebGL2
│   ├── main.tsx
│   ├── App.tsx
│   ├── components/
│   │   ├── workspace/             # Canvas viewport, Before/After split view, zoom/pan
│   │   ├── filmstrip/             # Danh sách thumbnail, chọn nhiều ảnh, filter trạng thái
│   │   ├── inspector/             # Panel thanh trượt: Color, Curves, HSL, Reshape, Makeup
│   │   ├── modals/                # Import dialog, Batch Sync modal, Export modal
│   │   └── common/                # Slider, ColorPicker, CurveEditor, Histogram
│   ├── engine/                    # Real-time WebGL2 Rendering Engine
│   │   ├── WebGLPipeline.ts       # Quản lý context, FBO Ping-Pong, textures, render loop
│   │   ├── MeshWarper.ts          # Dựng lưới tam giác / displacement field từ landmarks
│   │   ├── LutLoader.ts           # Parser file 3D LUT (.cube) -> 3D Texture / 2D Strip
│   │   ├── CurveEvaluator.ts      # Cubic Spline interpolation -> 1D LUT 256×1
│   │   ├── shaders/               # Nguồn shader GLSL ES 3.00
│   │   │   ├── common.glsl
│   │   │   ├── pass_reshape.vert  # Vertex warp cho Nắn mặt
│   │   │   ├── pass_reshape.frag
│   │   │   ├── pass_color.frag    # WB, Exposure, Contrast, H/S, HSL, Curves, LUT3D
│   │   │   ├── pass_freq_sep.frag # Blur tách tần số High-pass / Low-pass
│   │   │   ├── pass_makeup.frag   # Son, má hồng, phấn mắt, răng, mày/eyeliner
│   │   │   └── pass_output.frag   # Before/After split, zoom, sRGB encode
│   │   └── types.ts
│   ├── store/
│   │   ├── useProjectStore.ts     # Danh sách ảnh, ảnh active, selection cho batch sync
│   │   ├── useEditStore.ts        # Edit JSON hiện tại + Undo/Redo command stack
│   │   └── useExportStore.ts      # Trạng thái hàng đợi export
│   ├── schemas/
│   │   └── editState.ts           # TypeScript types + Zod validator khớp Data Schema
│   └── utils/
│       └── tauriBridge.ts         # Wrapper invoke Tauri commands an toàn type
│
├── src-tauri/                     # Rust Backend (Tauri v2)
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── capabilities/
│   └── src/
│       ├── main.rs
│       ├── lib.rs
│       ├── commands/              # Tauri IPC commands
│       │   ├── import.rs          # Quét thư mục, decode, tạo proxy & thumbnail
│       │   ├── project.rs         # Đọc/ghi sidecar JSON, Batch Sync
│       │   ├── vision.rs          # Trigger FaceMesh / BiSeNet, trả cache path
│       │   └── export.rs          # Quản lý job queue Batch Export
│       ├── core/
│       │   ├── decoder/
│       │   │   ├── mod.rs         # Trait ImageDecoder (extension point cho RAW)
│       │   │   ├── jpeg_png.rs    # zune-jpeg / turbojpeg / image crate
│       │   │   └── raw_stub.rs    # Placeholder adapter cho LibRaw sau này
│       │   ├── proxy.rs           # Resize proxy (1280/1600px) & thumbnail (256px)
│       │   ├── color_math.rs      # Quản lý sRGB/Linear & ICC/EXIF orientation
│       │   ├── sidecar.rs         # Đọc/ghi atomic `.qaretouch.json` + migration version
│       │   └── cache.rs           # Quản lý disk cache & LRU cleanup
│       ├── vision/
│       │   ├── mod.rs             # OnnxSession pool & Execution Provider selector
│       │   ├── face_detector.rs   # SCRFD / BlazeFace ONNX wrapper
│       │   ├── face_mesh.rs       # MediaPipe FaceMesh 478 điểm ONNX wrapper
│       │   ├── face_parsing.rs    # BiSeNet 19-class ONNX wrapper + crop/unwarp
│       │   └── mask_builder.rs    # Đóng gói mask thành Texture Atlas PNG 8-bit
│       ├── export/
│       │   ├── mod.rs             # Pipeline export full-res
│       │   ├── gpu_renderer.rs    # Headless wgpu renderer (WGSL parity)
│       │   ├── tiling.rs          # Chia tile + overlap border cho ảnh 40-100MP
│       │   └── writer.rs          # Xuất JPEG/PNG + ghi EXIF metadata cơ bản
│       └── models/
│           └── edit_state.rs      # Serde structs khớp 100% với Data Schema JSON
│
├── assets/
│   ├── models/                    # Local ONNX models (git-lfs hoặc download script 1 lần)
│   │   ├── face_detector.onnx
│   │   ├── face_mesh_478.onnx
│   │   └── bisenet_face_parsing_512.onnx
│   ├── luts/                      # LUT .cube mẫu đi kèm
│   └── canonical_mesh/            # Topology tam giác chuẩn MediaPipe (indices.json)
│
├── scripts/
│   └── verify_onnx_models.py      # Dev-only: kiểm thử model & tạo golden fixtures
│
└── tests/
    ├── golden_images/             # Ảnh chân dung test mẫu + expected checksums
    └── schema_migration.spec.ts   # Kiểm tra tương thích ngược file JSON sidecar
```

---

## 5. Cơ chế dữ liệu (Data Schema)

### 5.1. Chiến lược lưu trữ Non-destructive

- **File ảnh gốc:** Chỉ mở ở chế độ `READ_ONLY`.
- **Sidecar JSON:** Lưu theo đường dẫn `<image_name>.<ext>.qaretouch.json` (tùy chọn cấu hình lưu cạnh ảnh gốc hoặc gom chung trong `<project_dir>/.qaretouch/sidecars/<hash>.json` để giữ sạch thư mục khách hàng).
- **Atomic Write:** Ghi ra file `.tmp` trước rồi `rename` đè lên file sidecar cũ để tránh hỏng dữ liệu khi mất điện/crash.
- **Tách riêng Cache AI:** Dữ liệu nặng (proxy PNG/JPEG, texture mask BiSeNet) lưu ở thư mục cache (`<project_dir>/.qa_cache/<image_hash>/`). Trong JSON sidecar chỉ lưu **hash & đường dẫn tương đối** của landmarks/mask để file JSON luôn nhỏ gọn, dễ sao lưu và đồng bộ hàng loạt.

### 5.2. Mẫu JSON Sidecar đầy đủ (`v1.0`)

```json
{
  "schemaVersion": "1.0.0",
  "appVersion": "0.1.0",
  "updatedAt": "2026-12-24T06:00:00Z",

  "source": {
    "fileName": "IMG_2048.JPG",
    "absolutePath": "/path/to/shoot/IMG_2048.JPG",
    "sha256Prefix": "a1b2c3d4e5f67890",
    "width": 6000,
    "height": 4000,
    "orientation": 1,
    "format": "jpeg",
    "colorSpace": "srgb"
  },

  "proxy": {
    "maxEdge": 1280,
    "width": 1280,
    "height": 853,
    "cacheKey": "a1b2c3d4e5f67890_p1280"
  },

  "color": {
    "enabled": true,
    "whiteBalance": {
      "temperature": 0.12,
      "tint": -0.04
    },
    "basic": {
      "exposure": 0.35,
      "contrast": 0.15,
      "highlights": -0.25,
      "shadows": 0.30
    },
    "hsl": {
      "red":     { "hue": 0.0,  "sat": 0.05,  "lum": 0.02 },
      "orange":  { "hue": 0.02, "sat": -0.08, "lum": 0.10 },
      "yellow":  { "hue": 0.0,  "sat": -0.10, "lum": 0.05 },
      "green":   { "hue": 0.0,  "sat": -0.05, "lum": 0.0 },
      "aqua":    { "hue": 0.0,  "sat": 0.0,   "lum": 0.0 },
      "blue":    { "hue": 0.0,  "sat": 0.05,  "lum": -0.05 },
      "purple":  { "hue": 0.0,  "sat": 0.0,   "lum": 0.0 },
      "magenta": { "hue": 0.0,  "sat": 0.0,   "lum": 0.0 }
    },
    "curves": {
      "master": [[0.0, 0.0], [0.25, 0.22], [0.75, 0.79], [1.0, 1.0]],
      "red":    [[0.0, 0.0], [1.0, 1.0]],
      "green":  [[0.0, 0.0], [1.0, 1.0]],
      "blue":   [[0.0, 0.0], [1.0, 1.0]]
    },
    "lut": {
      "enabled": true,
      "id": "film_portrait_soft",
      "filePath": "assets/luts/film_portrait_soft.cube",
      "intensity": 0.45
    }
  },

  "portrait": {
    "reshape": {
      "enabled": true,
      "applyMode": "all_faces",
      "global": {
        "jawSlim": 0.35,
        "cheekSlim": 0.25,
        "eyeEnlarge": 0.18,
        "noseNarrow": 0.20,
        "smileLift": 0.15
      },
      "perFaceOverrides": {}
    },
    "makeup": {
      "enabled": true,
      "applyMode": "all_faces",
      "global": {
        "lipstick": {
          "enabled": true,
          "colorHex": "#C85A60",
          "intensity": 0.42,
          "blendMode": "multiply",
          "gloss": 0.20,
          "texturePreserve": 0.85
        },
        "blush": {
          "enabled": true,
          "colorHex": "#E08A8A",
          "intensity": 0.28,
          "blendMode": "soft_light",
          "spread": 0.65
        },
        "eyeshadow": {
          "enabled": true,
          "colorHex": "#9B6B5A",
          "intensity": 0.30,
          "blendMode": "soft_light"
        },
        "teethWhitening": {
          "enabled": true,
          "intensity": 0.40,
          "desaturateYellow": 0.55,
          "brightness": 0.18
        },
        "eyebrow": {
          "enabled": false,
          "colorHex": "#3A2C24",
          "intensity": 0.25,
          "blendMode": "multiply"
        },
        "eyeliner": {
          "enabled": false,
          "colorHex": "#1E1A18",
          "intensity": 0.35,
          "thickness": 0.40
        }
      },
      "perFaceOverrides": {}
    }
  },

  "analysisCache": {
    "status": "ready",
    "detectorModel": "scrfd_2.5g_v1",
    "meshModel": "mediapipe_facemesh_478_v2",
    "parsingModel": "bisenet_face19_512_fp16",
    "maskAtlasPath": ".qa_cache/a1b2c3d4e5f67890/mask_atlas.png",
    "maskAtlasChannels": {
      "r": "skin_and_face",
      "g": "lips_upper_lower",
      "b": "teeth_and_mouth_interior",
      "a": "eyes_and_brows"
    },
    "faces": [
      {
        "faceId": 0,
        "confidence": 0.992,
        "bboxNorm": [0.38, 0.18, 0.22, 0.34],
        "cropTransform": {
          "matrix2x3": [1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
          "cropSize": 512
        },
        "landmarksFile": ".qa_cache/a1b2c3d4e5f67890/face_0_landmarks_478.json",
        "landmarksSampleNorm": {
          "noseTip": [0.491, 0.356, -0.042],
          "chinBottom": [0.493, 0.488, -0.008],
          "leftEyeCenter": [0.442, 0.298, -0.015],
          "rightEyeCenter": [0.541, 0.295, -0.014],
          "mouthLeft": [0.453, 0.422, -0.005],
          "mouthRight": [0.531, 0.420, -0.004]
        }
      }
    ]
  },

  "syncMetadata": {
    "lastSyncedFrom": null,
    "lockedGroups": []
  }
}
```

### 5.3. Quy ước giá trị & Batch Sync

- **Chuẩn hóa thanh trượt:** Mọi thông số slider dùng dải chuẩn hóa (`[-1.0, 1.0]` cho thông số hai chiều như Exposure/Contrast/Temp/Tint/HSL, hoặc `[0.0, 1.0]` cho cường độ đơn chiều như makeup/reshape), ngoại trừ `exposure` hiển thị UI theo EV (`-3.0` đến `+3.0` được ánh xạ tuyến tính ở shader).
- **Tọa độ Landmarks:** Toàn bộ điểm mốc lưu ở hệ tọa độ **chuẩn hóa `[0.0, 1.0]`** theo kích thước ảnh đã xoay đúng EXIF (`width`, `height`). Nhờ đó, **một bộ landmarks duy nhất** dùng được cho cả Preview proxy `1280px` lẫn Export gốc `6000px`.
- **Cơ chế Batch Sync:** Khi đồng bộ từ ảnh nguồn `A` sang các ảnh đích `[B, C, D]`, hệ thống **chỉ sao chép** nhánh `color` và/hoặc `portrait.reshape.global` + `portrait.makeup.global` theo checkbox người dùng chọn. **Tuyệt đối không ghi đè** `source`, `proxy`, `analysisCache` của ảnh đích.

---

## 6. Kiến trúc kỹ thuật từng module

### 6.1. Module Import, Proxy & Non-destructive Pipeline

- **Decode & EXIF Orientation:** Luôn áp xoay EXIF (tags 1–8) ngay khi decode để hệ tọa độ Preview, Landmarks, Mask và Export thống nhất 1 chiều duy nhất.
- **Không gian màu nội bộ (Working Color Space):**
  - Ảnh đầu vào `sRGB` được chuyển sang **Linear RGB** (`pow(c, 2.2)` hoặc công thức IEC 61966-2-1 chính xác) trước khi tính Exposure, White Balance, Highlights/Shadows.
  - Cuối pipeline encode ngược về `sRGB` để hiển thị / xuất file.
- **Proxy Pyramid:**
  - `thumb_256`: cho filmstrip cuộn mượt hàng trăm ảnh.
  - `proxy_1280` (mặc định) / `proxy_1600`: texture chính cho WebGL2.
- **Mở rộng RAW (Future-proof):** Trait Rust:
  ```rust
  // Design interface only (chưa triển khai)
  pub trait ImageDecoder {
      fn can_decode(&self, ext: &str) -> bool;
      fn decode_full(&self, path: &Path) -> Result<DecodedImage>;
      fn decode_preview(&self, path: &Path, max_edge: u32) -> Result<DecodedImage>;
  }
  ```
  Cho phép cắm `LibRaw` / `rawpy`-equivalent crate ở giai đoạn sau mà giữ nguyên toàn bộ WebGL/Export pipeline.

### 6.2. Module Chỉnh màu (Color Grading Pipeline)

> [!NOTE]
> **Nguyên tắc giai đoạn V0.1–V0.2 (Single Source of Truth):** Giữ Color Pipeline ở mức tối giản và chốt rõ **một file đặc tả công thức toán học chuẩn duy nhất** (dùng chung hằng số, hệ số ma trận, hàm chuyển đổi không gian màu) **trước khi** tách song song mã nguồn shader sang GLSL (WebGL2 Preview) và WGSL (`wgpu` Export). Không tự ý tinh chỉnh riêng ở một phía.

Thứ tự thực thi trong shader `pass_color.frag` (bắt buộc cố định để Preview và Export khớp 100%):

1. **sRGB → Linear RGB** (chuyển đổi chuẩn IEC 61966-2-1).
2. **White Balance (Temperature & Tint):** Áp hệ số gain kênh màu theo ma trận thích nghi sắc độ đơn giản hóa trong không gian LMS/Bradford (tránh lệch màu xanh/vàng gắt ở vùng sáng).
3. **Exposure (EV):** `color *= exp2(exposure_ev)`.
4. **Highlights & Shadows:** Tính luminance `L = dot(color, vec3(0.2126, 0.7152, 0.0722))`. Dùng hàm `smoothstep` tạo weight mask mềm cho vùng tối (`shadows`) và vùng sáng (`highlights`), điều chỉnh bằng đường cong lũy thừa để giữ chi tiết không bị cháy/bết.
5. **Contrast:** Áp đường cong S-curve quanh điểm xám giữa (`0.18` ở linear hoặc `0.5` sau log-like mapping).
6. **Highlight Roll-off / Soft Tone Mapping (Linear Space — chống cháy da):**
   - Áp ngay **sau** `Exposure`, `Highlights`, `Shadows`, `Contrast` khi giá trị màu còn ở không gian Linear (có thể vượt `1.0`).
   - Sử dụng đường cong nén vai mềm **Shoulder Roll-off / Reinhard-modified** theo **luminance** (giữ nguyên tỷ lệ sắc độ `RGB / L` để da mặt không bị ngả vàng/xám bệch ở gò má/trán):
     $$L_{\text{out}} = \begin{cases} L & \text{if } L \le t_{\text{knee}} \\ t_{\text{knee}} + (1 - t_{\text{knee}}) \cdot \frac{L - t_{\text{knee}}}{(L - t_{\text{knee}}) + k} & \text{if } L > t_{\text{knee}} \end{cases}$$
     (với ngưỡng `knee` mặc định `t_knee ≈ 0.80` và độ nén `k` mượt để vùng sáng da tiệm cận mềm `1.0`, tránh hard-clip trước khi đi vào các bước sau).
   - Chỉ `clamp(color, 0.0, 1.0)` sau bước roll-off.
7. **Linear RGB → sRGB** (tiền xử lý cho các bước perceptual, đảm bảo đầu vào sạch cho `HSL`, `Curves`, `3D LUT` và `Makeup`).
8. **HSL (8 dải màu):** Chuyển `RGB → HSL`, tính trọng số góc Hue hình thang/Gaussian cho 8 tâm màu (Red `0°`, Orange `30°`, Yellow `60°`, Green `120°`, Aqua `180°`, Blue `240°`, Purple `270°`, Magenta `300°`), áp `ΔH`, `ΔS`, `ΔL`, chuyển ngược `HSL → RGB`.
9. **Curves (Master RGB + R, G, B):** Frontend dùng **Monotone Cubic Spline** (Fritsch-Carlson) tránh overshoot lấy mẫu các điểm điều khiển thành bảng **1D LUT `256×1` RGBA texture**. Fragment shader chỉ cần 4 phép lookup `texture()` siêu nhanh.
10. **3D LUT (`.cube`):** Parser chuyển file `.cube` (kích thước phổ biến `33×33×33`) thành `TEXTURE_3D` (hoặc 2D atlas strip nếu cần tương thích). Dùng **trilinear interpolation** của phần cứng GPU rồi `mix(color, lutColor, intensity)`.
11. **Lớp Makeup (`pass_makeup.frag`):** Thực thi sau bước màu cơ bản (trên dữ liệu đã roll-off mượt ở sRGB) để son môi/má hồng không bị đẩy cháy sáng hoặc lệch tông bởi `Exposure`/`Highlights`. *(Hoặc cấu hình tùy chọn áp 3D LUT sau Makeup nếu muốn LUT hòa quyện cả lớp son môi).*

### 6.3. Module Face Mesh (468/478 điểm) & Face Parsing (BiSeNet ONNX)

#### Bước 1: Phát hiện khuôn mặt & Landmark Extraction
1. Thu nhỏ proxy về kích thước input của **Face Detector** (`320×320` hoặc `640×640`) → lấy danh sách `bbox[]` khuôn mặt (hỗ trợ ảnh nhóm nhiều người).
2. Với mỗi `bbox`, mở rộng thêm margin `25–35%` (hình vuông), crop và resize về `256×256` (hoặc `192×192` tùy checkpoint).
3. Chạy **MediaPipe FaceMesh V2 ONNX** → thu được **468 điểm mốc khuôn mặt** (+ 10 điểm mống mắt = 478 điểm) ở tọa độ crop, sau đó biến đổi ngược (inverse affine) về tọa độ ảnh chuẩn hóa `[0.0, 1.0]`.
   - Các cụm index cốt lõi được định nghĩa thành hằng số: Jawline contour, Left/Right Cheek, Left/Right Eye & Iris, Nose bridge/alae, Upper/Lower Lip outer & inner contour, Mouth interior, Left/Right Eyebrow.

#### Bước 2: Semantic Mask chính xác bằng BiSeNet ONNX
1. Dùng chính vùng `bbox` đã mở rộng (margin `35–45%` để bao gồm đủ trán/cằm/đường viền mặt), crop vuông và resize về `512×512`, chuẩn hóa ImageNet mean/std.
2. Chạy **BiSeNet (19 classes) ONNX** → đầu ra là logits tensor `[1, 19, 512, 512]`.
3. Lấy `argmax` (hoặc **softmax probability** cho vùng biên mềm — rất quan trọng cho son môi và da!) cho các lớp cần thiết:
   - `1`: Skin (da mặt)
   - `2, 3`: Left/Right Eyebrow (lông mày)
   - `4, 5`: Left/Right Eye (mắt)
   - `10`: Nose (mũi)
   - `11`: Mouth interior / Teeth (khoang miệng & răng)
   - `12, 13`: Upper/Lower Lip (môi trên & môi dưới)
4. **Hậu xử lý Mask (Anti-aliasing & Edge Refinement):**
   - Inverse warp các kênh xác suất mềm từ `512×512` về tọa độ ảnh gốc (với `bilinear`).
   - Áp **feathering / Gaussian blur nhẹ** hoặc **Fast Guided Filter** (dẫn hướng bởi ảnh gốc) để biên mask bám sát đường viền môi/mắt mà không tạo viền răng cưa khi phóng to.
   - Đóng gói 4 nhóm mask chính vào **1 file Texture Atlas `RGBA` (`mask_atlas.png`)** để GPU chỉ phải bind **1 texture duy nhất** khi render:
     - `R`: Skin mask
     - `G`: Lips mask (upper + lower)
     - `B`: Teeth/mouth interior mask (kết hợp giao với đa giác `lip inner contour` từ 468 landmarks để loại trừ lưỡi/vùng tối)
     - `A`: Eyes & Eyebrows mask (tách vùng chính xác bằng đa giác landmarks ở fragment shader nếu cần)

> [!IMPORTANT]
> **Xử lý khi ảnh gốc có độ phân giải rất cao (Export):** Mask BiSeNet `512×512` trên vùng crop mặt tương ứng với độ phân giải rất sắc nét (ví dụ mặt chiếm 1200×1200 px → upscale nhẹ + **Guided Filter theo ảnh gốc** sẽ cho biên sắc như cắt tay mà vẫn chạy nhanh trên CPU/GPU).

#### Bước 3: Cơ chế Cache Landmarks & `mask_atlas.png` (chống khựng UI)
- **Cache Key xác định (Deterministic Key):**
  ```text
  cache_key = sha256(image_bytes_prefix_or_full) + "__" + detector_ver + "_" + mesh_ver + "_" + parsing_ver
  ```
- **Lưu trữ 2 tầng:**
  - **Disk Cache (`.qa_cache/<cache_key>/`):** Lưu `face_<id>_landmarks_478.json`, `mask_atlas.png` và `meta.json` (model version, bbox, cropTransform). Ghi theo kiểu atomic (`.tmp` → `rename`).
  - **Memory LRU Cache:** Giữ sẵn landmarks & texture mask của `N` ảnh gần nhất đang duyệt trên filmstrip để chuyển qua lại giữa các ảnh không đọc lại đĩa hay chạy lại inference.
- **Quy tắc Invalidation:**
  - Nếu người dùng mở lại project hoặc chọn lại ảnh đã có cache khớp `cache_key` → **bỏ qua toàn bộ inference `ort`**, nạp thẳng từ cache (< 30 ms).
  - Chỉ tự động chạy lại inference khi: (a) nội dung file ảnh thay đổi (hash khác), (b) nâng cấp phiên bản model (`.onnx` version khác), hoặc (c) người dùng bấm "Re-analyze Face" thủ công.
  - Quản lý dung lượng cache bằng giới hạn LRU (ví dụ mặc định tối đa `2 GB` có nút xóa cache an toàn — không ảnh hưởng file sidecar JSON).

### 6.4. Module Nắn mặt & Dáng (Liquify / Reshape)

#### So sánh lựa chọn thuật toán biến dạng

| Thuật toán | Chất lượng biến dạng | Tốc độ Real-time trên GPU | Nguy cơ rách biên / méo nền |
|---|---|---|---|
| **2D Triangle Mesh (Delaunay / Canonical 478)** | Rất tốt trong vùng mặt | **Rất nhanh** (Vertex Shader) | Trung bình — cần thêm vòng điểm neo cố định xung quanh mặt |
| **Thin-Plate Spline (TPS)** | Mượt toàn cục | Chậm với nhiều điểm (>100 điểm phải giải ma trận $O(N^3)$) | Cao — dễ kéo cong phông nền |
| **Moving Least Squares (MLS - Rigid/Similarity)** | Tự nhiên nhất, bảo toàn tỷ lệ góc | Trung bình–Nhanh nếu tính trên lưới thưa `64×64` | Thấp khi có boundary pins |

#### Kiến trúc được chốt: **Hybrid Anchor Mesh + Local Displacement Field (MLS/RBF-inspired)**

Để vừa đạt độ mượt tự nhiên như MLS vừa chạy 60 FPS cực nhẹ trên GPU cho mọi độ phân giải:

1. **Dựng lưới biến dạng (Warped Mesh):**
   - Tạo lưới **Uniform Grid** (ví dụ `64×64` phủ vùng ảnh, dày hơn quanh mỗi `face bbox` bằng lưới phụ hoặc **Canonical Face Mesh** kèm vòng **Anchor Pins cố định** ở khoảng cách `1.6× bbox` để khóa chặt hậu cảnh).
   - Hoặc với số lượng biến dạng cục bộ nhỏ (5 thanh trượt × số mặt), truyền trực tiếp **mảng vector điều khiển (control points + radii + weights)** vào `pass_reshape.frag` để thực hiện **inverse UV warp** ở mỗi pixel.
   - *Thiết kế tối ưu cho QA-Retouch:*
     - **Preview & Export** đều dùng **một công thức Inverse Warp Field nhất quán** trong shader (`uControlPoints`, tối đa hỗ trợ đồng thời nhiều khuôn mặt).
     - Với những biến dạng phức tạp diện rộng (Phase 2+: bóp eo, kéo dài chân), kết hợp thêm **2D Triangle Mesh Warp** trên Vertex Shader.

2. **Công thức toán học cho từng thanh trượt (Normalized by `faceWidth` $W_f$):**
   Với mỗi pixel có tọa độ chuẩn hóa $p$ (sau khi quy về tỷ lệ đẳng hướng aspect-corrected):
   - **Thon hàm (`jawSlim`):** Dọc hai bên viền hàm trái/phải từ điểm dưới tai xuống gần cằm, đặt các cặp vector kéo hướng vào **tâm trục cằm–mũi** $\mathbf{c}_{jaw}$. Trọng số suy giảm theo hàm mượt:
     $$w(d) = \left(1 - \text{clamp}\left(\frac{d}{R}, 0, 1\right)\right)^2$$
     với bán kính ảnh hưởng $R \approx 0.35 W_f$, chỉ tác động khi $\text{dot}(p - q, \text{dir}) \ge 0$ nhẹ để không kéo lệch răng/miệng.
   - **Gọn má (`cheekSlim`):** Tương tự `jawSlim` nhưng đặt điểm neo ở cụm landmarks gò má dưới/má giữa hướng về trục dọc khuôn mặt, bán kính $R \approx 0.32 W_f$.
   - **To mắt (`eyeEnlarge`):** Biến dạng phình hướng tâm (**Radial Pinch/Expand**) quanh tâm mống mắt $\mathbf{c}_{eye}$ (trái & phải riêng biệt), bán kính $R \approx 0.16 W_f$:
     $$p' = \mathbf{c}_{eye} + (p - \mathbf{c}_{eye}) \cdot \left(1 - k \cdot \left(1 - \frac{d^2}{R^2}\right)^2\right) \quad (d < R)$$
     *(Lưu ý dấu trừ vì đây là **inverse mapping**: lấy mẫu gần tâm hơn → mắt hiển thị to hơn.)*
   - **Thu nhỏ mũi (`noseNarrow`):** Hai cặp điểm đối xứng tại cánh mũi trái/phải kéo hướng vào sống mũi/đỉnh mũi, bán kính nhỏ $R \approx 0.12 W_f$ để giữ nguyên khoảng cách hai khóe mắt.
   - **Nâng khóe môi (`smileLift`):** Đặt vector kéo ngược nhẹ (inverse mapping) hướng lên trên và hơi ra ngoài tại hai khóe môi (`mouthLeft`, `mouthRight`), bán kính $R \approx 0.10 W_f$.

3. **Thứ tự quan trọng:** **Reshape luôn chạy TRƯỚC Makeup** (hoặc warp đồng bộ cả **ảnh gốc lẫn `mask_atlas.png`** bằng cùng một UV warped!). Nhờ vậy, khi người dùng kéo hàm/mắt/môi, son môi và phấn mắt **tự động bám khít** theo khuôn mặt đã biến dạng mà **không cần chạy lại BiSeNet**.

### 6.5. Module Makeup tự động (Blend Modes & Frequency Separation)

> [!IMPORTANT]
> **Nguyên tắc vàng cho Makeup tự nhiên:** Không bao giờ tô một lớp màu phẳng (solid color alpha blend) đè lên môi/da vì sẽ làm mất lỗ chân lông và vân môi (hiệu ứng "mặt nhựa"). Bắt buộc kết hợp **High-pass Frequency Separation** + **Blend Modes**.

#### Bước 1: Tách tần số (Frequency Separation) trong GPU
Trong pass `pass_freq_sep.frag` (chỉ tính trên vùng mặt có mask > 0):
- Tạo lớp **Low-Frequency (`L`)**: Gaussian blur bán kính nhỏ–vừa (`σ` tỉ lệ theo `faceWidth`, ví dụ `≈ 0.008 × faceWidth`, dùng separable horizontal + vertical pass để siêu nhanh).
- Tạo lớp **High-Frequency (`H`)**:
  $$H = I_{\text{orig}} - L + 0.5$$
  (`H` lưu giữ toàn bộ chi tiết vi mô: vân môi, lỗ chân lông, sợi lông mày).

#### Bước 2: Công thức các Blend Modes (GLSL)
Với màu nền $B$ (Base) và màu makeup $S$ (Source):
- **Multiply** *(phù hợp Son lì, Kẻ mày, Eyeliner)*:
  $$f_{\text{mul}}(B, S) = B \cdot S$$
- **Soft Light** *(phù hợp Má hồng, Phấn mắt, Tạo khối nhẹ — giữ độ sáng tự nhiên)*:
  $$f_{\text{soft}}(B, S) = (1 - 2S)B^2 + 2SB$$
- **Overlay** *(phù hợp Son bóng nhẹ, highlight, tăng chiều sâu màu)*:
  $$f_{\text{ovl}}(B, S) = \begin{cases} 2BS & \text{if } B < 0.5 \\ 1 - 2(1 - B)(1 - S) & \text{otherwise} \end{cases}$$

#### Bước 3: Khôi phục vân da / vân môi
Sau khi blend màu makeup với lớp nền `B` tạo ra `C_blend`:
- Áp `high_pass_detail = (H - 0.5) * texturePreserve`.
- Với vùng môi/da: kết quả cuối cùng pha thêm phần chi tiết vi mô (hoặc blend lớp màu chỉ vào **Low-Frequency `L`** rồi cộng trả `H - 0.5` theo Linear Light / Add) và clamp `[0.0, 1.0]`:
  $$C_{\text{final}} = \text{mix}\!\left(I_{\text{orig}},\; \text{clamp}\!\left(\text{blend}(L, S) + (H - 0.5) \cdot t,\; 0.0,\; 1.0\right),\; \alpha_{\text{mask}} \cdot \text{intensity}\right)$$

#### Thiết kế riêng cho từng tính năng Makeup

| Tính năng | Mask nguồn | Blend Mode mặc định | Chi tiết kỹ thuật |
|---|---|---|---|
| **Son môi** | `mask_atlas.g` (Upper/Lower lip) giao với kiểm tra loại trừ khe miệng | `Multiply` (lì) / `Soft Light` (tự nhiên) | Tách riêng `H` với `texturePreserve ≈ 0.85`. Nếu `gloss > 0`, trích xuất vùng specular (luminance gốc > ngưỡng trên đường cong môi dưới) và nâng sáng nhẹ. |
| **Má hồng** | `mask_atlas.r` (Skin) × **Gaussian Ellipse** quanh neo gò má (tính từ landmarks mắt–mũi–má) | `Soft Light` | Phải nhân với Skin mask để má hồng **không lem lên tóc, mắt hay nền**. Độ lan tỏa điều khiển bởi bán kính `spread`. |
| **Phấn mắt** | Đa giác bầu mắt trên dựng từ Eye/Eyebrow landmarks + feather dọc hướng trên, trừ vùng lòng mắt | `Soft Light` / `Multiply` | Áp gradient đậm dần về phía mí trên (lash line) và nhạt dần về dưới chân mày. |
| **Làm sáng/trắng răng** | `mask_atlas.b` (Mouth interior) giao với đa giác `lip inner contour`, lọc ngưỡng màu sáng/ít đỏ để **loại trừ lưỡi & nướu** | Desaturate + Gain | Chuyển cục bộ sang HSL/HSV → giảm Saturation kênh vàng (`yellow`), tăng nhẹ Luminance; giới hạn để răng không trắng bệch phát sáng. |
| **Kẻ lông mày** | Vùng mask Eyebrow (hoặc đa giác landmarks lông mày + feather) | `Multiply` | Giữ `H` rất cao (`0.9+`) để từng sợi lông mày thật vẫn rõ nét. |
| **Eyeliner** | Đường cong **Catmull-Rom / Quadratic Bezier** nối các điểm mốc mí mắt trên (nhấn đậm góc ngoài) | `Multiply` / Alpha Darken | Vẽ signed-distance-field (SDF) trực tiếp trong fragment shader với biên khử răng cưa `smoothstep` theo độ dày `thickness`. |

### 6.6. Cơ chế Parity giữa Preview (WebGL2) và Full-Resolution Export (`wgpu`)

1. **Single Source of Truth (Một nguồn công thức toán học chuẩn):**
   - Trong giai đoạn **V0.1–V0.2**, toàn bộ hằng số màu, ma trận thích nghi sắc độ WB, đường cong highlight roll-off, hệ số HSL và blend modes được chuẩn hóa trong một tài liệu/module hằng số duy nhất trước khi tách song song thành GLSL ES 3.00 (WebGL2 Preview) và WGSL (`wgpu` Export).
   - **Cấm** sửa logic toán học hoặc hằng số màu chỉ ở 1 phía (chỉ GLSL hoặc chỉ WGSL). Mọi thay đổi bắt buộc cập nhật đồng thời và qua test parity.
2. **Quy trình kiểm chứng Shader bằng `naga`:**
   - Tích hợp bước kiểm tra tự động trong build/CI (chạy `naga` CLI hoặc unit test Rust dùng crate `naga`):
     1. Parse & validate toàn bộ file WGSL dùng cho `wgpu` Export (đảm bảo không lỗi kiểu dữ liệu, precision hoặc binding layout).
     2. Validate song song nguồn GLSL (hoặc biên dịch thử GLSL ↔ WGSL qua `naga` frontend/backend) để phát hiện sớm sai khác giữa hai shader, đặc biệt ở các phép nội suy texture, `smoothstep`, `pow(x, y)` với `x ≤ 0`, và thứ tự swizzle/coordinate Y.
     3. Lưu ý xử lý nhất quán chuẩn **Y-axis origin** (WebGL2 UV `(0,0)` dưới-trái vs `wgpu` UV `(0,0)` trên-trái) và **texture filtering/clamping** (`CLAMP_TO_EDGE`, linear).
3. **Golden Image Tests (Tiêu chí đo sai số bắt buộc):**
   - Bộ ảnh chuẩn (`tests/golden_images/`) gồm tối thiểu: (a) ảnh chân dung đủ sáng, (b) ảnh chân dung highlight gắt vùng da (test roll-off), (c) ảnh có nhiều khuôn mặt/nền đường thẳng (test reshape), (d) ảnh cận môi/răng (test makeup + texture preserve).
   - Chạy cùng một file JSON preset trên cả **WebGL2 Preview** và **`wgpu` Export** (resize về cùng độ phân giải `1280px` để so khớp) và kiểm tra các ngưỡng:
     - **Sai số màu cảm nhận trung bình:** `ΔE2000 (mean) ≤ 1.0`
     - **Sai số màu cực đại (P99):** `ΔE2000 (p99) ≤ 2.5`
     - **Sai số pixel kênh 8-bit trung bình (MAE):** `≤ 2.0 / 255`
     - **Độ tương đồng cấu trúc:** `SSIM ≥ 0.995`
4. **Scale-invariant Parameters:** Mọi bán kính kernel (Gaussian blur cho Frequency Separation, bán kính feather mask, bán kính biến dạng Reshape) đều được tính theo **tỷ lệ của `faceWidth` hoặc cạnh dài ảnh**, tuyệt đối không dùng số pixel cứng.
5. **Tiled Full-Res Export:** Với ảnh lớn hơn `4096px` (ví dụ ảnh studio `6000×4000` hoặc `100MP`), Export Engine chia ảnh thành các tile `1024×1024` hoặc `2048×2048` với **padding/overlap 128px** (phủ đủ bán kính Gaussian blur và Reshape displacement lớn nhất) để không xuất hiện đường nối tile và giới hạn đỉnh VRAM `< 1.5 GB`.

---

## 7. Ngân sách hiệu năng (Performance Budget)

Mục tiêu đo trên máy cấu hình phổ thông (CPU 6–8 nhân, GPU tích hợp Intel Iris/Apple M1 hoặc RTX 3050, RAM 16 GB):

| Tác vụ | Mục tiêu hiệu năng |
|---|---|
| Render Preview khi kéo slider (`1280px` proxy) | **≤ 16 ms / frame (≥ 60 FPS)** |
| Render Preview trên màn hình HiDPI (`1600px` proxy) | **≤ 25 ms / frame (≥ 40 FPS)** |
| Chuyển đổi ảnh đang chọn (đã cache proxy) | **≤ 120 ms** |
| Chạy CV Pipeline (Detector + FaceMesh + BiSeNet) cho 1 ảnh | **≤ 350 ms (GPU/CoreML/DirectML)** / **≤ 1.2 s (CPU)** |
| Export 1 ảnh `24MP` (`6000×4000`) đầy đủ pipeline | **≤ 1.5 s (GPU)** / **≤ 4.0 s (CPU fallback)** |
| Bộ nhớ RAM khi mở album 200 ảnh | **≤ 1.2 GB** (chỉ giữ LRU cache thumbnail/texture đang xem) |

---

## 8. Lộ trình triển khai (Milestones có thể chạy thử từng bước)

### Milestone V0.1 — Khung UI & Pipeline Render ảnh Proxy (Phase 1A)
- **Mục tiêu:** Ứng dụng desktop chạy được, import ảnh JPEG/PNG, xem mượt, so sánh Before/After.
- **Công việc:**
  - Khởi tạo project Tauri v2 + React/Vite/TypeScript + Tailwind + Zustand.
  - Xây dựng Rust `ImageDecoder` (JPEG/PNG) + tạo thumbnail `256px` & proxy `1280px`.
  - Dựng `WebGLPipeline.ts` render ảnh cơ bản + Zoom/Pan + Before/After (split slider & nhấn giữ xem gốc).
  - Xây dựng cơ chế đọc/ghi file sidecar `.qaretouch.json` (bản rút gọn).
- **Tiêu chí nghiệm thu:** Import thư mục 50 ảnh JPEG/PNG trong < 3s, chuyển ảnh mượt không giật, đóng/mở lại nhớ danh sách ảnh, file gốc không bị thay đổi byte nào.

### Milestone V0.2 — Pipeline Chỉnh màu & Batch Sync (Phase 1B)
- **Mục tiêu:** Hoàn thiện bộ công cụ chỉnh màu chuyên nghiệp 60 FPS + đồng bộ hàng loạt trên nền **Single Source of Truth**.
- **Công việc:**
  - Chốt tài liệu/module hằng số & công thức toán học chuẩn (Single Source of Truth) trước khi nhân bản sang WGSL ở V0.5.
  - Viết `pass_color.frag` tối giản & chuẩn xác: WB (Temp/Tint), Exposure, Highlights/Shadows, Contrast, **Highlight Roll-off / Soft Tone Mapping (Linear space)** → encode sRGB → HSL 8 dải màu.
  - Tích hợp `CurveEvaluator.ts` (Monotone Cubic Spline → 1D LUT `256×1`) + widget kéo điểm Curves trực quan.
  - Tích hợp `LutLoader.ts` đọc file `.cube` 3D LUT + slider opacity.
  - Hoàn thiện Undo/Redo stack & tính năng **Batch Sync** (modal chọn nhóm thông số để copy sang N ảnh).
- **Tiêu chí nghiệm thu:** Kéo đồng thời thanh trượt màu/curves đạt ≥ 55 FPS trên proxy `1280px`; kéo `Exposure +2.0` trên ảnh chân dung sáng không làm cháy bệch vùng da gò má/trán (roll-off mượt); copy màu sang 30 ảnh hoàn tất < 500 ms; lưu và mở lại giữ nguyên thông số.

### Milestone V0.3 — Local Face Mesh (478 điểm) & Nắn mặt (Phase 2A)
- **Mục tiêu:** Tự động nhận diện mặt local (0 API) và nắn mặt real-time mượt mà.
- **Công việc:**
  - Tích hợp Rust `ort` (ONNX Runtime) với cơ chế **auto-fallback EP an toàn** (`CUDA`/`DirectML`/`CoreML` → `CPU EP`, tuyệt đối không crash khi thiếu DLL/driver cũ).
  - Tích hợp `SCRFD`/`BlazeFace` + `MediaPipe FaceMesh V2 (478 điểm)`.
  - Lưu cache landmarks chuẩn hóa `[0, 1]` theo khóa `sha256(image) + model_version` vào `.qa_cache/` + Memory LRU cache.
  - Viết shader `pass_reshape.frag` thực hiện inverse warp field cho 5 thanh trượt: `jawSlim`, `cheekSlim`, `eyeEnlarge`, `noseNarrow`, `smileLift`.
  - Hỗ trợ ảnh nhiều khuôn mặt (chọn tất cả hoặc override từng mặt).
- **Tiêu chí nghiệm thu:** Không cần internet vẫn nhận diện chính xác ảnh chân dung chính diện & nghiêng nhẹ; ép chế độ `CPU-only` hoặc giả lập lỗi GPU EP vẫn tự hạ về CPU mượt mà không crash; chuyển qua lại ảnh đã phân tích không chạy lại inference; kéo thanh trượt nắn mặt đạt ≥ 50 FPS, hậu cảnh quanh đầu/vai không bị kéo méo khó chịu.

### Milestone V0.4 — BiSeNet Face Parsing & Makeup tự động (Phase 2B)
- **Mục tiêu:** Makeup tự nhiên giữ nguyên vân da/vân môi.
- **Công việc:**
  - Tích hợp `BiSeNet 19-class ONNX` trên crop `512×512`, đóng gói `mask_atlas.png` (có inverse warp + feather/guided filter) và cache theo `sha256(image) + model_version`.
  - Viết `pass_freq_sep.frag` (separable blur + High-pass texture).
  - Viết `pass_makeup.frag`: Son môi (lì/bóng), má hồng, phấn mắt, làm trắng răng, kẻ lông mày & eyeliner (SDF spline).
  - Đảm bảo **Reshape warp áp đồng bộ lên cả ảnh và mask atlas**.
- **Tiêu chí nghiệm thu:** Zoom 200% vào môi/da thấy rõ vân môi và lỗ chân lông thật; kéo `jawSlim` hoặc `smileLift` son môi vẫn bám khít viền môi không bị lệch mask; mở lại project cũ nạp thẳng `mask_atlas.png` từ cache (< 30 ms).

### Milestone V0.5 — Full-Resolution Batch Export & Parity Verification (Phase 2C)
- **Mục tiêu:** Hoàn thiện quy trình xuất ảnh hàng loạt chất lượng studio, sẵn sàng phát hành beta nội bộ.
- **Công việc:**
  - Xây dựng Rust Export Engine (`wgpu` headless + WGSL shader parity + tiling cho ảnh > 4K + CPU fallback).
  - Tích hợp kiểm chứng shader tự động bằng **`naga`** (validate WGSL và đối chiếu GLSL frontend/backend).
  - Xây dựng UI hàng đợi Batch Export: chọn thư mục đích, format (`JPEG`/`PNG`), chất lượng, tiền tố/hậu tố tên file, hủy/tạm dừng job.
  - Chạy bộ kiểm thử **Golden Image Parity Tests** giữa Preview (WebGL2) và Export (`wgpu`).
  - Đóng gói bộ cài đặt desktop (macOS `.dmg` / Windows `.msi` hoặc `.exe`).
- **Definition of Done (Tiêu chí nghiệm thu bắt buộc):**
  - Xuất liên tiếp 50 ảnh 24MP ổn định, không tràn RAM/VRAM (đỉnh `< 1.5 GB`).
  - Toàn bộ shader vượt qua bước kiểm tra **`naga`** không có lỗi/cảnh báo kiểu dữ liệu.
  - Toàn bộ ảnh trong `tests/golden_images/` đạt ngưỡng sai số parity: **`ΔE2000 (mean) ≤ 1.0`**, **`ΔE2000 (p99) ≤ 2.5`**, **`MAE ≤ 2.0/255`**, **`SSIM ≥ 0.995`**.

---

## 9. Rủi ro kỹ thuật & Chiến lược giảm thiểu

| Rủi ro | Tác động | Giải pháp giảm thiểu |
|---|---|---|
| **Lệch màu/kết quả giữa Preview (WebGL2) và Export (`wgpu`/CPU)** | Cao | Chốt Single Source of Truth từ V0.1–V0.2; cấm cứng pixel constant; kiểm chứng shader tự động bằng **`naga`** và chạy **Golden Image Tests** (`ΔE2000`, `MAE`, `SSIM`) ở V0.5. |
| **Cháy sáng / bệch màu da khi kéo Exposure hoặc Highlights mạnh** | Trung bình | Áp **Highlight Roll-off / Soft Tone Mapping** theo luminance trong không gian Linear trước khi chuyển về sRGB đi vào HSL/Curves/LUT/Makeup. |
| **Biên mask BiSeNet bị lem hoặc răng cưa trên ảnh lớn** | Trung bình | Lưu xác suất softmax mềm thay vì nhị phân `0/1`, áp **Fast Guided Filter** hướng dẫn bởi ảnh gốc ở bước tạo mask & export. |
| **Phông nền thẳng (tường, khung cửa) bị cong khi thon hàm** | Trung bình | Áp suy giảm bán kính $R$ tỉ lệ theo `faceWidth` với hàm mũ bậc 2/3 về `0` ở rìa + boundary anchor lock. |
| **Crash khi khởi tạo GPU EP (thiếu DLL CUDA, driver cũ, thiếu VRAM)** | Cao | Bọc khởi tạo `ort` bằng chuỗi **auto-fallback an toàn** (`CUDA`/`DirectML`/`CoreML` → `CPU EP` đa luồng), ghi log và hiện thông báo nhẹ trên UI, tuyệt đối không crash. |
| **Khựng UI khi chuyển ảnh hoặc mở lại project do chạy lại AI** | Trung bình | Cache 2 tầng (Disk `.qa_cache/` + Memory LRU) theo khóa `sha256(image) + model_version`; chỉ re-run khi đổi ảnh, đổi version model hoặc yêu cầu thủ công. |
| **Thay đổi schema JSON khi nâng cấp phiên bản sau** | Thấp | Bắt buộc có trường `schemaVersion` ngay từ V0.1 và viết hàm migration tuần tự (`v1.0 -> v1.1 -> ...`) trong `sidecar.rs`. |

---

## 10. Hướng mở rộng sau MVP (Phase 3+)

- **Hỗ trợ file RAW (`.CR3`, `.ARW`, `.NEF`, `.DNG`):** Cắm `LibRaw` vào trait `ImageDecoder` + demosaic chất lượng cao.
- **Nắn dáng (Body Liquify):** Tích hợp model pose estimation ONNX (`MoveNet` / `RTMPose` / `BlazePose`) để thon eo, gọn tay, kéo dài chân.
- **Xử lý da chuyên sâu (Skin Retouch):** Tách tần số chuyên nghiệp (auto blemish/mụn cục bộ, làm đều màu da, giảm dầu bóng).
- **Preset Marketplace / Import-Export Preset:** Chia sẻ file `.qapreset` (trích xuất từ JSON `color` + `makeup` không kèm cache).
