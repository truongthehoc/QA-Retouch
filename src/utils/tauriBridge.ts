import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { ColorState, EditState, ImageEntry, LoadedProxyResult } from "../schemas/editState";
import type { SyncColorGroups } from "../engine/colorSpec";

export interface BatchSyncTargetBackup {
  imagePath: string;
  previousColor: ColorState;
  previousSyncedFrom: string | null;
}

export interface BatchSyncResult {
  updatedCount: number;
  backups: BatchSyncTargetBackup[];
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function resolveLocalImageUrl(path: string, fallbackObjectUrl?: string): string {
  if (fallbackObjectUrl) return fallbackObjectUrl;
  if (!isTauriRuntime()) return path;
  return convertFileSrc(path);
}

export const RAW_EXTENSIONS = [
  "cr2",
  "cr3",
  "arw",
  "nef",
  "nrw",
  "dng",
  "raf",
  "orf",
  "rw2",
  "pef",
  "srw",
  "iiq",
  "3fr",
] as const;

export function isRawFormat(format: string): boolean {
  return RAW_EXTENSIONS.includes(format.toLowerCase() as (typeof RAW_EXTENSIONS)[number]);
}

export async function pickImageFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const rawExts = [...RAW_EXTENSIONS, ...RAW_EXTENSIONS.map((e) => e.toUpperCase())];
  const stdExts = ["jpg", "jpeg", "png", "JPG", "JPEG", "PNG"];
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [
      {
        name: "Ảnh (JPEG / PNG / RAW)",
        extensions: [...stdExts, ...rawExts],
      },
      {
        name: "Ảnh RAW",
        extensions: rawExts,
      },
      {
        name: "Ảnh JPEG / PNG",
        extensions: stdExts,
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickImageFolder(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    multiple: false,
    directory: true,
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickCubeLutFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    multiple: false,
    directory: false,
    filters: [
      {
        name: "3D LUT (.cube)",
        extensions: ["cube", "CUBE"],
      },
    ],
  });
  return typeof selected === "string" ? selected : null;
}

export async function importImageCmd(path: string): Promise<ImageEntry> {
  return invoke<ImageEntry>("import_image", { path });
}

export async function importFolderCmd(folderPath: string): Promise<ImageEntry[]> {
  return invoke<ImageEntry[]>("import_folder", { folderPath });
}

export async function loadImageProxyCmd(
  imagePath: string,
  maxEdge: number
): Promise<LoadedProxyResult> {
  return invoke<LoadedProxyResult>("load_image_proxy", { imagePath, maxEdge });
}

export async function loadSidecarCmd(imagePath: string): Promise<EditState | null> {
  return invoke<EditState | null>("load_sidecar", { imagePath });
}

export async function saveSidecarCmd(
  imagePath: string,
  state: EditState
): Promise<string> {
  return invoke<string>("save_sidecar", { imagePath, state });
}

export async function readLutFileCmd(path: string): Promise<string> {
  return invoke<string>("read_lut_file", { path });
}

export async function batchSyncColorCmd(
  sourceColor: ColorState,
  sourceName: string,
  targetPaths: string[],
  groups: SyncColorGroups
): Promise<BatchSyncResult> {
  return invoke<BatchSyncResult>("batch_sync_color", {
    sourceColor,
    sourceName,
    targetPaths,
    groups,
  });
}

export async function restoreBatchSyncColorCmd(
  items: BatchSyncTargetBackup[]
): Promise<number> {
  return invoke<number>("restore_batch_sync_color", { items });
}

export async function getVisionStatusCmd(): Promise<import("../schemas/editState").VisionStatus> {
  return invoke("get_vision_status");
}

export async function setForceCpuOnlyCmd(
  enabled: boolean
): Promise<import("../schemas/editState").VisionStatus> {
  return invoke("set_force_cpu_only", { enabled });
}

export async function getCachedLandmarksCmd(
  imagePath: string
): Promise<import("../schemas/editState").FaceAnalysisResult | null> {
  return invoke("get_cached_landmarks", { imagePath });
}

export async function analyzeFacesCmd(
  imagePath: string,
  forceReanalyze = false
): Promise<import("../schemas/editState").FaceAnalysisResult> {
  return invoke("analyze_faces", { imagePath, forceReanalyze });
}

export async function seedDemoFaceLandmarksCmd(
  imagePath: string,
  bboxesNorm?: [number, number, number, number][]
): Promise<import("../schemas/editState").FaceAnalysisResult> {
  return invoke("seed_demo_face_landmarks", { imagePath, bboxesNorm });
}

export async function saveFaceAnalysisCmd(
  imagePath: string,
  analysis: import("../schemas/editState").FaceAnalysisResult
): Promise<import("../schemas/editState").FaceAnalysisResult> {
  return invoke("save_face_analysis", { imagePath, analysis });
}

export type ExportFormat = "jpeg" | "png" | "webp" | "tiff";
export type ExportColorSpace = "srgb" | "display-p3" | "adobe-rgb" | "prophoto-rgb";

export interface ExportResult {
  outputPath: string;
  bytesWritten: number;
  width: number;
  height: number;
  format: string;
  colorSpace: string;
}

export async function pickExportFilePath(
  defaultFileName: string,
  format: ExportFormat
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const filterMap: Record<ExportFormat, { name: string; extensions: string[] }> = {
    jpeg: { name: "JPEG Image", extensions: ["jpg", "jpeg"] },
    png: { name: "PNG Image", extensions: ["png"] },
    webp: { name: "WebP Image", extensions: ["webp"] },
    tiff: { name: "TIFF Image", extensions: ["tif", "tiff"] },
  };
  const selected = await save({
    defaultPath: defaultFileName,
    filters: [filterMap[format]],
  });
  return typeof selected === "string" ? selected : null;
}

export async function exportRenderedImageCmd(params: {
  outputPath: string;
  width: number;
  height: number;
  rgbaBytes: Uint8Array;
  format: ExportFormat;
  quality: number;
  colorSpace: ExportColorSpace;
}): Promise<ExportResult> {
  return invoke<ExportResult>("export_rendered_image", {
    outputPath: params.outputPath,
    width: params.width,
    height: params.height,
    rgbaBytes: Array.from(params.rgbaBytes),
    format: params.format,
    quality: params.quality,
    colorSpace: params.colorSpace,
  });
}
