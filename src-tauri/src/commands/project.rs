use crate::core::cache::{compute_sha256_prefix, proxy_cache_key};
use crate::core::decoder::jpeg_png::JpegPngDecoder;
use crate::core::decoder::ImageDecoder;
use crate::core::proxy::{compute_fit_dimensions, DEFAULT_PROXY_MAX_EDGE};
use crate::core::sidecar::{
    load_or_create_sidecar, load_sidecar as read_sidecar, save_sidecar_atomic,
};
use crate::models::edit_state::{ColorState, EditState, ProxyMeta, SourceMeta};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncColorGroups {
    pub white_balance: bool,
    pub basic: bool,
    #[serde(default)]
    pub presence: bool,
    #[serde(default)]
    pub detail: bool,
    #[serde(default)]
    pub lens: bool,
    pub hsl: bool,
    #[serde(default)]
    pub color_grading: bool,
    #[serde(default)]
    pub effects: bool,
    #[serde(default)]
    pub calibration: bool,
    pub curves: bool,
    pub lut: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchSyncTargetBackup {
    pub image_path: String,
    pub previous_color: ColorState,
    pub previous_synced_from: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchSyncResult {
    pub updated_count: usize,
    pub backups: Vec<BatchSyncTargetBackup>,
}

#[tauri::command]
pub async fn load_sidecar(image_path: String) -> Result<Option<EditState>, String> {
    let pb = PathBuf::from(&image_path);
    tauri::async_runtime::spawn_blocking(move || read_sidecar(&pb).map_err(|e| e.to_string()))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn save_sidecar(image_path: String, mut state: EditState) -> Result<String, String> {
    let pb = PathBuf::from(&image_path);
    tauri::async_runtime::spawn_blocking(move || {
        save_sidecar_atomic(&pb, &mut state)
            .map(|p| p.to_string_lossy().to_string())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_lut_file(path: String) -> Result<String, String> {
    let pb = PathBuf::from(&path);
    tauri::async_runtime::spawn_blocking(move || {
        if !pb.exists() || !pb.is_file() {
            return Err(format!("Không tìm thấy file LUT: {}", pb.display()));
        }
        std::fs::read_to_string(&pb).map_err(|e| format!("Không thể đọc file LUT: {e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn ensure_sidecar_for_sync(pb: &PathBuf) -> Result<EditState, String> {
    if let Some(existing) = read_sidecar(pb).map_err(|e| e.to_string())? {
        return Ok(existing);
    }
    let abs_path = pb.canonicalize().unwrap_or_else(|_| pb.clone());
    let file_name = abs_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown")
        .to_string();
    let sha = compute_sha256_prefix(&abs_path).map_err(|e| e.to_string())?;
    let decoder = JpegPngDecoder;
    let decoded = decoder.decode_full(&abs_path).map_err(|e| e.to_string())?;
    let (pw, ph) = compute_fit_dimensions(decoded.width, decoded.height, DEFAULT_PROXY_MAX_EDGE);
    let source = SourceMeta {
        file_name,
        absolute_path: abs_path.to_string_lossy().to_string(),
        sha256_prefix: sha.clone(),
        width: decoded.width,
        height: decoded.height,
        orientation: decoded.orientation,
        format: decoded.format,
        color_space: decoded.color_space,
    };
    let proxy = ProxyMeta {
        max_edge: DEFAULT_PROXY_MAX_EDGE,
        width: pw,
        height: ph,
        cache_key: proxy_cache_key(&sha, DEFAULT_PROXY_MAX_EDGE),
    };
    let (state, _) = load_or_create_sidecar(&abs_path, source, proxy).map_err(|e| e.to_string())?;
    Ok(state)
}

#[tauri::command]
pub async fn batch_sync_color(
    source_color: ColorState,
    source_name: String,
    target_paths: Vec<String>,
    groups: SyncColorGroups,
) -> Result<BatchSyncResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut backups = Vec::with_capacity(target_paths.len());
        let mut updated_count = 0usize;

        for target_path in target_paths {
            let pb = PathBuf::from(&target_path);
            if !pb.exists() {
                continue;
            }
            let mut state = ensure_sidecar_for_sync(&pb)?;
            backups.push(BatchSyncTargetBackup {
                image_path: target_path.clone(),
                previous_color: state.color.clone(),
                previous_synced_from: state.sync_metadata.last_synced_from.clone(),
            });

            state.color.enabled = source_color.enabled;
            if groups.white_balance {
                state.color.white_balance = source_color.white_balance.clone();
            }
            if groups.basic {
                state.color.basic = source_color.basic.clone();
            }
            if groups.presence {
                state.color.presence = source_color.presence.clone();
            }
            if groups.detail {
                state.color.detail = source_color.detail.clone();
            }
            if groups.lens {
                state.color.lens = source_color.lens.clone();
            }
            if groups.hsl {
                state.color.hsl = source_color.hsl.clone();
            }
            if groups.color_grading {
                state.color.color_grading = source_color.color_grading.clone();
            }
            if groups.effects {
                state.color.effects = source_color.effects.clone();
            }
            if groups.calibration {
                state.color.calibration = source_color.calibration.clone();
            }
            if groups.curves {
                state.color.curves = source_color.curves.clone();
            }
            if groups.lut {
                state.color.lut = source_color.lut.clone();
            }
            state.sync_metadata.last_synced_from = Some(source_name.clone());

            save_sidecar_atomic(&pb, &mut state).map_err(|e| e.to_string())?;
            updated_count += 1;
        }

        Ok(BatchSyncResult {
            updated_count,
            backups,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreColorItem {
    pub image_path: String,
    pub previous_color: ColorState,
    pub previous_synced_from: Option<String>,
}

#[tauri::command]
pub async fn restore_batch_sync_color(items: Vec<RestoreColorItem>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut restored = 0usize;
        for item in items {
            let pb = PathBuf::from(&item.image_path);
            if !pb.exists() {
                continue;
            }
            if let Some(mut state) = read_sidecar(&pb).map_err(|e| e.to_string())? {
                state.color = item.previous_color;
                state.sync_metadata.last_synced_from = item.previous_synced_from;
                save_sidecar_atomic(&pb, &mut state).map_err(|e| e.to_string())?;
                restored += 1;
            }
        }
        Ok(restored)
    })
    .await
    .map_err(|e| e.to_string())?
}
