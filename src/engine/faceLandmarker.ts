import { FaceLandmarker, FilesetResolver, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import type { FaceAnalysisResult, FaceRecord, LandmarkSampleNorm } from "../schemas/editState";

export const MEDIAPIPE_DETECTOR_ID = "mediapipe_blazeface_v2";
export const MEDIAPIPE_MESH_ID = "mediapipe_facelandmarker_478_v1";

type DelegateKind = "GPU" | "CPU";

let cachedLandmarker: FaceLandmarker | null = null;
let cachedDelegate: DelegateKind | null = null;

function pt(lm: NormalizedLandmark[], idx: number): [number, number, number] {
  const p = lm[idx];
  if (!p) return [0.5, 0.5, 0];
  return [p.x, p.y, p.z ?? 0];
}

function avgPts(lm: NormalizedLandmark[], indices: number[]): [number, number, number] {
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let count = 0;
  for (const idx of indices) {
    const p = lm[idx];
    if (!p) continue;
    sx += p.x;
    sy += p.y;
    sz += p.z ?? 0;
    count++;
  }
  if (count === 0) return [0.5, 0.5, 0];
  return [sx / count, sy / count, sz / count];
}

/**
 * Extracts exact canonical MediaPipe 478 landmark anchors for QA-Retouch Reshape.
 */
function extractAnchors(lm: NormalizedLandmark[]): LandmarkSampleNorm {
  const hasIris = lm.length >= 478;
  return {
    leftEyeCenter: hasIris ? pt(lm, 468) : avgPts(lm, [33, 133, 159, 145]),
    rightEyeCenter: hasIris ? pt(lm, 473) : avgPts(lm, [362, 263, 386, 374]),
    noseTip: pt(lm, 1),
    leftNoseWing: pt(lm, 129),
    rightNoseWing: pt(lm, 358),
    leftCheek: avgPts(lm, [234, 123]),
    rightCheek: avgPts(lm, [454, 352]),
    leftJaw: avgPts(lm, [172, 136]),
    rightJaw: avgPts(lm, [397, 365]),
    mouthLeft: pt(lm, 61),
    mouthRight: pt(lm, 291),
    chinBottom: pt(lm, 152),
  };
}

function computeTightBbox(lm: NormalizedLandmark[]): [number, number, number, number] {
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const p of lm) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const w = Math.max(0.01, maxX - minX);
  const h = Math.max(0.01, maxY - minY);
  // Add small comfortable margin around the detected face
  const mx = w * 0.06;
  const my = h * 0.06;
  const x0 = Math.max(0, minX - mx);
  const y0 = Math.max(0, minY - my);
  const x1 = Math.min(1, maxX + mx);
  const y1 = Math.min(1, maxY + my);
  return [x0, y0, Math.max(0.01, x1 - x0), Math.max(0.01, y1 - y0)];
}

async function ensureLandmarker(forceCpuOnly: boolean): Promise<{
  landmarker: FaceLandmarker;
  delegate: DelegateKind;
}> {
  const desired: DelegateKind = forceCpuOnly ? "CPU" : "GPU";

  if (cachedLandmarker && (cachedDelegate === desired || (forceCpuOnly && cachedDelegate === "CPU"))) {
    return { landmarker: cachedLandmarker, delegate: cachedDelegate! };
  }

  // Re-initialize if user switched delegate preference
  if (cachedLandmarker) {
    cachedLandmarker.close();
    cachedLandmarker = null;
    cachedDelegate = null;
  }

  const vision = await FilesetResolver.forVisionTasks("/mediapipe/wasm");

  const createWithDelegate = async (delegate: DelegateKind) =>
    FaceLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "/mediapipe/face_landmarker.task",
        delegate,
      },
      runningMode: "IMAGE",
      numFaces: 5,
      minFaceDetectionConfidence: 0.4,
      minFacePresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
      outputFaceBlendshapes: false,
      outputFacialTransformationMatrixes: false,
    });

  if (forceCpuOnly) {
    cachedLandmarker = await createWithDelegate("CPU");
    cachedDelegate = "CPU";
    return { landmarker: cachedLandmarker, delegate: "CPU" };
  }

  // Safe auto-fallback: try GPU (WebGL2), automatically drop to CPU (WASM) on any error
  try {
    cachedLandmarker = await createWithDelegate("GPU");
    cachedDelegate = "GPU";
    return { landmarker: cachedLandmarker, delegate: "GPU" };
  } catch (err) {
    console.warn("[QA-Retouch] MediaPipe GPU delegate failed, falling back to CPU WASM:", err);
    cachedLandmarker = await createWithDelegate("CPU");
    cachedDelegate = "CPU";
    return { landmarker: cachedLandmarker, delegate: "CPU" };
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Không thể tải ảnh proxy để nhận diện khuôn mặt."));
    img.src = src;
  });
}

/**
 * Runs 100% local MediaPipe Face Landmarker (478 points, 0 API cost) on the given proxy image URL.
 */
export async function detectFacesLocally(
  imageUrl: string,
  forceCpuOnly: boolean
): Promise<FaceAnalysisResult> {
  const [{ landmarker, delegate }, img] = await Promise.all([
    ensureLandmarker(forceCpuOnly),
    loadImageElement(imageUrl),
  ]);

  const detection = landmarker.detect(img);
  const allFaces = detection.faceLandmarks ?? [];

  const faces: FaceRecord[] = allFaces.map((lm, idx) => ({
    faceId: idx,
    confidence: 0.98,
    bboxNorm: computeTightBbox(lm),
    cropTransform: {
      matrix2x3: [1, 0, 0, 0, 1, 0],
      cropSize: 256,
    },
    landmarksFile: null,
    landmarksSampleNorm: extractAnchors(lm),
  }));

  return {
    status: "ready",
    cacheKey: "",
    detectorModel: MEDIAPIPE_DETECTOR_ID,
    meshModel: MEDIAPIPE_MESH_ID,
    executionProvider: delegate === "GPU" ? "GPU (WebGL2)" : "CPU (WASM)",
    fromCache: false,
    faces,
  };
}
