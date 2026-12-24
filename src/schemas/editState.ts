export const CURRENT_SCHEMA_VERSION = "1.0.0";

export interface SourceMeta {
  fileName: string;
  absolutePath: string;
  sha256Prefix: string;
  width: number;
  height: number;
  orientation: number;
  format: string;
  colorSpace: string;
}

export interface ProxyMeta {
  maxEdge: number;
  width: number;
  height: number;
  cacheKey: string;
}

export interface HslBand {
  hue: number;
  sat: number;
  lum: number;
}

export interface ColorPresenceState {
  vibrance: number;
  saturation: number;
  dehaze: number;
}

export interface DetailState {
  sharpen: number;
  clarity: number;
  noiseReduction: number;
}

export interface LensState {
  distortion: number;
  chromaticAberration: number;
  vignette: number;
}

export interface ColorWheelValue {
  hue: number; // 0..360 degrees
  sat: number; // 0..1
  lum: number; // -1..1
}

export interface ColorGradingState {
  shadows: ColorWheelValue;
  midtones: ColorWheelValue;
  highlights: ColorWheelValue;
  blending: number; // 0..1
  balance: number;  // -1..1
}

export interface EffectsState {
  grainAmount: number;    // 0..1
  grainSize: number;      // 0..1
  grainRoughness: number; // 0..1
  glow: number;           // 0..1 (Orton soft glow)
  fade: number;           // 0..1 (lift blacks matte film look)
}

export interface CalibrationState {
  shadowTint: number; // -1..1 (green <-> magenta)
  redHue: number;     // -1..1
  redSat: number;     // -1..1
  greenHue: number;   // -1..1
  greenSat: number;   // -1..1
  blueHue: number;    // -1..1
  blueSat: number;    // -1..1
}

export interface ColorState {
  enabled: boolean;
  whiteBalance: {
    temperature: number;
    tint: number;
  };
  basic: {
    exposure: number;
    contrast: number;
    highlights: number;
    shadows: number;
    whites?: number;
    blacks?: number;
  };
  presence?: ColorPresenceState;
  detail?: DetailState;
  lens?: LensState;
  colorGrading?: ColorGradingState;
  effects?: EffectsState;
  calibration?: CalibrationState;
  hsl: {
    red: HslBand;
    orange: HslBand;
    yellow: HslBand;
    green: HslBand;
    aqua: HslBand;
    blue: HslBand;
    purple: HslBand;
    magenta: HslBand;
  };
  curves: {
    master: [number, number][];
    red: [number, number][];
    green: [number, number][];
    blue: [number, number][];
  };
  lut: {
    enabled: boolean;
    id: string | null;
    filePath: string | null;
    intensity: number;
  };
}

export interface ReshapeParams {
  jawSlim: number;
  cheekSlim: number;
  eyeEnlarge: number;
  noseNarrow: number;
  smileLift: number;
}

export interface PortraitState {
  reshape: {
    enabled: boolean;
    applyMode: "all_faces" | "selected";
    global: ReshapeParams;
    perFaceOverrides: Record<string, ReshapeParams>;
  };
  makeup: {
    enabled: boolean;
    applyMode: "all_faces" | "selected";
    global: {
      lipstick: {
        enabled: boolean;
        colorHex: string;
        intensity: number;
        blendMode: string;
        gloss: number;
        texturePreserve: number;
      };
      blush: {
        enabled: boolean;
        colorHex: string;
        intensity: number;
        blendMode: string;
        spread: number;
      };
      eyeshadow: {
        enabled: boolean;
        colorHex: string;
        intensity: number;
        blendMode: string;
      };
      teethWhitening: {
        enabled: boolean;
        intensity: number;
        desaturateYellow: number;
        brightness: number;
      };
      eyebrow: {
        enabled: boolean;
        colorHex: string;
        intensity: number;
        blendMode: string;
      };
      eyeliner: {
        enabled: boolean;
        colorHex: string;
        intensity: number;
        thickness: number;
      };
    };
    perFaceOverrides: Record<string, unknown>;
  };
}

export interface LandmarkSampleNorm {
  noseTip: [number, number, number];
  chinBottom: [number, number, number];
  leftEyeCenter: [number, number, number];
  rightEyeCenter: [number, number, number];
  mouthLeft: [number, number, number];
  mouthRight: [number, number, number];
  leftJaw: [number, number, number];
  rightJaw: [number, number, number];
  leftCheek: [number, number, number];
  rightCheek: [number, number, number];
  leftNoseWing: [number, number, number];
  rightNoseWing: [number, number, number];
}

export interface FaceRecord {
  faceId: number;
  confidence: number;
  bboxNorm: [number, number, number, number];
  cropTransform: {
    matrix2x3: [number, number, number, number, number, number];
    cropSize: number;
  };
  landmarksFile: string | null;
  landmarksSampleNorm: LandmarkSampleNorm;
}

export interface FaceAnalysisResult {
  status: string;
  cacheKey: string;
  detectorModel: string;
  meshModel: string;
  executionProvider: string;
  fromCache: boolean;
  faces: FaceRecord[];
}

export interface EpStatus {
  activeEp: "cuda" | "directml" | "coreml" | "cpu";
  activeLabel: string;
  forceCpuOnly: boolean;
  preferredChain: string[];
  fallbackReason: string | null;
}

export interface ModelFileStatus {
  id: string;
  fileName: string;
  path: string;
  exists: boolean;
  sizeBytes: number;
}

export interface VisionStatus {
  ep: EpStatus;
  models: ModelFileStatus[];
  modelsDir: string;
  cachedImagesInMemory: number;
  detectorModelId: string;
  meshModelId: string;
  onnxFeatureEnabled: boolean;
}

export interface AnalysisCacheState {
  status: string;
  detectorModel: string | null;
  meshModel: string | null;
  parsingModel: string | null;
  maskAtlasPath: string | null;
  maskAtlasChannels: {
    r: string;
    g: string;
    b: string;
    a: string;
  } | null;
  faces: FaceRecord[];
}

export interface SyncMetadata {
  lastSyncedFrom: string | null;
  lockedGroups: string[];
}

export interface EditState {
  schemaVersion: string;
  appVersion: string;
  updatedAt: string;
  source: SourceMeta;
  proxy: ProxyMeta;
  color: ColorState;
  portrait: PortraitState;
  analysisCache: AnalysisCacheState;
  syncMetadata: SyncMetadata;
}

export interface ImageEntry {
  id: string;
  fileName: string;
  absolutePath: string;
  sidecarPath: string;
  hasSidecar: boolean;
  sha256Prefix: string;
  width: number;
  height: number;
  orientation: number;
  format: string;
  thumbPath: string;
  /** Used in browser preview fallback when Tauri runtime is absent */
  objectUrl?: string;
}

export interface LoadedProxyResult {
  entry: ImageEntry;
  proxyPath: string;
  proxyWidth: number;
  proxyHeight: number;
  proxyMaxEdge: number;
  sidecar: EditState;
}
