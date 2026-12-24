use crate::core::cache::{
    compute_sha256_prefix, proxy_cache_key, proxy_path, thumbnail_path,
};
use crate::core::decoder::jpeg_png::JpegPngDecoder;
use crate::core::decoder::{is_supported_extension, ImageDecoder};
use crate::core::proxy::{
    compute_fit_dimensions, resize_image, write_jpeg_atomic, DEFAULT_PROXY_MAX_EDGE, THUMB_MAX_EDGE,
};
use crate::core::sidecar::{sidecar_path_for, load_or_create_sidecar};
use crate::models::edit_state::{EditState, ProxyMeta, SourceMeta};
use rayon::prelude::*;
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageEntry {
    pub id: String,
    pub file_name: String,
    pub absolute_path: String,
    pub sidecar_path: String,
    pub has_sidecar: bool,
    pub sha256_prefix: String,
    pub width: u32,
    pub height: u32,
    pub orientation: u16,
    pub format: String,
    pub thumb_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedProxyResult {
    pub entry: ImageEntry,
    pub proxy_path: String,
    pub proxy_width: u32,
    pub proxy_height: u32,
    pub proxy_max_edge: u32,
    pub sidecar: EditState,
}

fn process_image_entry(path: &Path) -> Result<ImageEntry, String> {
    let abs_path = path
        .canonicalize()
        .unwrap_or_else(|_| path.to_path_buf());
    let file_name = abs_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown")
        .to_string();

    let sha256_prefix = compute_sha256_prefix(&abs_path).map_err(|e| e.to_string())?;
    let thumb = thumbnail_path(&abs_path, &sha256_prefix).map_err(|e| e.to_string())?;

    let decoder = JpegPngDecoder;
    let decoded = decoder.decode_full(&abs_path).map_err(|e| e.to_string())?;

    if !thumb.exists() {
        let thumb_img = resize_image(&decoded.image, THUMB_MAX_EDGE).map_err(|e| e.to_string())?;
        write_jpeg_atomic(&thumb_img, &thumb, 82).map_err(|e| e.to_string())?;
    }

    let sidecar = sidecar_path_for(&abs_path);

    Ok(ImageEntry {
        id: sha256_prefix.clone(),
        file_name,
        absolute_path: abs_path.to_string_lossy().to_string(),
        sidecar_path: sidecar.to_string_lossy().to_string(),
        has_sidecar: sidecar.exists(),
        sha256_prefix,
        width: decoded.width,
        height: decoded.height,
        orientation: decoded.orientation,
        format: decoded.format,
        thumb_path: thumb.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn import_image(path: String) -> Result<ImageEntry, String> {
    let pb = PathBuf::from(&path);
    if !pb.exists() || !pb.is_file() {
        return Err(format!("Không tìm thấy file ảnh: {path}"));
    }
    if !is_supported_extension(&pb) {
        return Err("Chỉ hỗ trợ ảnh JPEG (.jpg/.jpeg) và PNG (.png) ở V0.1".to_string());
    }
    tauri::async_runtime::spawn_blocking(move || process_image_entry(&pb))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn import_folder(folder_path: String) -> Result<Vec<ImageEntry>, String> {
    let dir = PathBuf::from(&folder_path);
    if !dir.exists() || !dir.is_dir() {
        return Err(format!("Không tìm thấy thư mục: {folder_path}"));
    }

    tauri::async_runtime::spawn_blocking(move || {
        let mut files: Vec<PathBuf> = std::fs::read_dir(&dir)
            .map_err(|e| format!("Không thể đọc thư mục: {e}"))?
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| p.is_file() && is_supported_extension(p))
            .collect();

        files.sort_by(|a, b| a.file_name().cmp(&b.file_name()));

        let entries: Vec<ImageEntry> = files
            .par_iter()
            .filter_map(|p| process_image_entry(p).ok())
            .collect();

        Ok(entries)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn load_image_proxy(
    image_path: String,
    max_edge: Option<u32>,
) -> Result<LoadedProxyResult, String> {
    let target_edge = max_edge.unwrap_or(DEFAULT_PROXY_MAX_EDGE).clamp(512, 2048);
    let pb = PathBuf::from(&image_path);

    tauri::async_runtime::spawn_blocking(move || {
        let abs_path = pb.canonicalize().unwrap_or_else(|_| pb.clone());
        let file_name = abs_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("unknown")
            .to_string();

        let sha256_prefix = compute_sha256_prefix(&abs_path).map_err(|e| e.to_string())?;
        let thumb = thumbnail_path(&abs_path, &sha256_prefix).map_err(|e| e.to_string())?;
        let proxy = proxy_path(&abs_path, &sha256_prefix, target_edge).map_err(|e| e.to_string())?;

        let decoder = JpegPngDecoder;
        let decoded = decoder.decode_full(&abs_path).map_err(|e| e.to_string())?;

        if !thumb.exists() {
            let thumb_img = resize_image(&decoded.image, THUMB_MAX_EDGE).map_err(|e| e.to_string())?;
            write_jpeg_atomic(&thumb_img, &thumb, 82).map_err(|e| e.to_string())?;
        }

        let (proxy_w, proxy_h) =
            compute_fit_dimensions(decoded.width, decoded.height, target_edge);
        if !proxy.exists() {
            let proxy_img = resize_image(&decoded.image, target_edge).map_err(|e| e.to_string())?;
            write_jpeg_atomic(&proxy_img, &proxy, 90).map_err(|e| e.to_string())?;
        }

        let source_meta = SourceMeta {
            file_name: file_name.clone(),
            absolute_path: abs_path.to_string_lossy().to_string(),
            sha256_prefix: sha256_prefix.clone(),
            width: decoded.width,
            height: decoded.height,
            orientation: decoded.orientation,
            format: decoded.format.clone(),
            color_space: decoded.color_space.clone(),
        };

        let proxy_meta = ProxyMeta {
            max_edge: target_edge,
            width: proxy_w,
            height: proxy_h,
            cache_key: proxy_cache_key(&sha256_prefix, target_edge),
        };

        let (sidecar, sidecar_path) =
            load_or_create_sidecar(&abs_path, source_meta, proxy_meta)
                .map_err(|e| e.to_string())?;

        let entry = ImageEntry {
            id: sha256_prefix.clone(),
            file_name,
            absolute_path: abs_path.to_string_lossy().to_string(),
            sidecar_path: sidecar_path.to_string_lossy().to_string(),
            has_sidecar: sidecar_path.exists(),
            sha256_prefix,
            width: decoded.width,
            height: decoded.height,
            orientation: decoded.orientation,
            format: decoded.format,
            thumb_path: thumb.to_string_lossy().to_string(),
        };

        Ok(LoadedProxyResult {
            entry,
            proxy_path: proxy.to_string_lossy().to_string(),
            proxy_width: proxy_w,
            proxy_height: proxy_h,
            proxy_max_edge: target_edge,
            sidecar,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
