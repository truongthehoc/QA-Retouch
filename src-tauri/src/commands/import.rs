use crate::core::cache::{
    compute_sha256_prefix, proxy_cache_key, proxy_path, thumbnail_path,
};
use crate::core::decoder::{decode_image_path, is_raw_extension, is_supported_extension};
use crate::core::proxy::{
    compute_fit_dimensions, resize_image, write_jpeg_atomic, DEFAULT_PROXY_MAX_EDGE, THUMB_MAX_EDGE,
};
use crate::core::sidecar::{load_or_create_sidecar, load_sidecar, sidecar_path_for};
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

fn read_fast_cached_meta(abs_path: &Path, sha256_prefix: &str) -> Option<(u32, u32, u16, String)> {
    if let Ok(Some(sc)) = load_sidecar(abs_path) {
        if sc.source.sha256_prefix == sha256_prefix && sc.source.width > 0 && sc.source.height > 0 {
            return Some((
                sc.source.width,
                sc.source.height,
                sc.source.orientation,
                sc.source.format,
            ));
        }
    }
    None
}

fn process_image_entry(path: &Path, generate_default_proxy: bool) -> Result<ImageEntry, String> {
    let abs_path = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let file_name = abs_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("unknown")
        .to_string();

    let sha256_prefix = compute_sha256_prefix(&abs_path).map_err(|e| e.to_string())?;
    let thumb = thumbnail_path(&abs_path, &sha256_prefix).map_err(|e| e.to_string())?;
    let default_proxy =
        proxy_path(&abs_path, &sha256_prefix, DEFAULT_PROXY_MAX_EDGE).map_err(|e| e.to_string())?;
    let sidecar = sidecar_path_for(&abs_path);

    // Fast path: if thumbnail (and proxy if requested) already cached, skip full decode completely!
    if thumb.exists() && (!generate_default_proxy || default_proxy.exists()) {
        if let Some((w, h, orientation, format)) = read_fast_cached_meta(&abs_path, &sha256_prefix) {
            return Ok(ImageEntry {
                id: sha256_prefix.clone(),
                file_name,
                absolute_path: abs_path.to_string_lossy().to_string(),
                sidecar_path: sidecar.to_string_lossy().to_string(),
                has_sidecar: sidecar.exists(),
                sha256_prefix,
                width: w,
                height: h,
                orientation,
                format,
                thumb_path: thumb.to_string_lossy().to_string(),
            });
        }
    }

    // Single decode pass (supports JPEG, PNG, and RAW embedded previews)
    let decoded = decode_image_path(&abs_path).map_err(|e| e.to_string())?;

    // Resize to proxy FIRST, then resize thumbnail from the smaller proxy (much faster than resizing 40MP twice!)
    if generate_default_proxy && !default_proxy.exists() {
        let proxy_img =
            resize_image(&decoded.image, DEFAULT_PROXY_MAX_EDGE).map_err(|e| e.to_string())?;
        write_jpeg_atomic(&proxy_img, &default_proxy, 90).map_err(|e| e.to_string())?;

        if !thumb.exists() {
            let thumb_img = resize_image(&proxy_img, THUMB_MAX_EDGE).map_err(|e| e.to_string())?;
            write_jpeg_atomic(&thumb_img, &thumb, 82).map_err(|e| e.to_string())?;
        }
    } else if !thumb.exists() {
        let thumb_img = resize_image(&decoded.image, THUMB_MAX_EDGE).map_err(|e| e.to_string())?;
        write_jpeg_atomic(&thumb_img, &thumb, 82).map_err(|e| e.to_string())?;
    }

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
        return Err(
            "Chỉ hỗ trợ ảnh JPEG (.jpg/.jpeg), PNG (.png) và RAW (.cr2/.cr3/.arw/.nef/.nrw/.dng/.raf/.orf/.rw2/.pef/.srw/.iiq/.3fr)"
                .to_string(),
        );
    }
    // Single-image import pre-generates BOTH proxy_1280 and thumb_256 in 1 decode pass!
    tauri::async_runtime::spawn_blocking(move || process_image_entry(&pb, true))
        .await
        .map_err(|e| e.to_string())?
}

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use tauri::Emitter;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportStartedPayload {
    pub total: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportProgressPayload {
    pub done: usize,
    pub total: usize,
    pub file_name: String,
    pub entry: Option<ImageEntry>,
}

#[tauri::command]
pub async fn import_folder(
    app: tauri::AppHandle,
    folder_path: String,
) -> Result<Vec<ImageEntry>, String> {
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

        let total = files.len();
        let _ = app.emit("import-started", ImportStartedPayload { total });

        if total == 0 {
            return Ok(Vec::new());
        }

        // First process image #0 immediately so the canvas opens in < 0.3s
        let done_counter = Arc::new(AtomicUsize::new(0));
        let mut results: Vec<ImageEntry> = Vec::with_capacity(total);

        if let Some(first_path) = files.first() {
            let fname = first_path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string();
            let entry = process_image_entry(first_path, true).ok();
            let done = done_counter.fetch_add(1, Ordering::SeqCst) + 1;
            let _ = app.emit(
                "import-progress",
                ImportProgressPayload {
                    done,
                    total,
                    file_name: fname,
                    entry: entry.clone(),
                },
            );
            if let Some(e) = entry {
                results.push(e);
            }
        }

        // Stream remaining thumbnails in parallel using rayon
        if files.len() > 1 {
            let rest: Vec<ImageEntry> = files[1..]
                .par_iter()
                .filter_map(|p| {
                    let fname = p
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_string();
                    let entry = process_image_entry(p, false).ok();
                    let done = done_counter.fetch_add(1, Ordering::SeqCst) + 1;
                    let _ = app.emit(
                        "import-progress",
                        ImportProgressPayload {
                            done,
                            total,
                            file_name: fname,
                            entry: entry.clone(),
                        },
                    );
                    entry
                })
                .collect();
            results.extend(rest);
        }

        let _ = app.emit("import-finished", ImportStartedPayload { total: results.len() });
        Ok(results)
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

        // Fast path: if BOTH proxy and thumb already exist on disk, NEVER decode the full 24-45MP image again!
        let (src_w, src_h, orientation, format, color_space) = if proxy.exists() && thumb.exists() {
            if let Some((w, h, o, f)) = read_fast_cached_meta(&abs_path, &sha256_prefix) {
                (w, h, o, f, "srgb".to_string())
            } else {
                let ext = abs_path
                    .extension()
                    .and_then(|e| e.to_str())
                    .unwrap_or("")
                    .to_ascii_lowercase();
                let (w, h) = if is_raw_extension(&abs_path) {
                    image::image_dimensions(&proxy).unwrap_or((1, 1))
                } else {
                    image::image_dimensions(&abs_path).unwrap_or((1, 1))
                };
                let fmt = if ext == "png" {
                    "png".to_string()
                } else if is_raw_extension(&abs_path) {
                    ext
                } else {
                    "jpeg".to_string()
                };
                (w, h, 1, fmt, "srgb".to_string())
            }
        } else {
            let decoded = decode_image_path(&abs_path).map_err(|e| e.to_string())?;

            let proxy_img = if !proxy.exists() {
                let p = resize_image(&decoded.image, target_edge).map_err(|e| e.to_string())?;
                write_jpeg_atomic(&p, &proxy, 90).map_err(|e| e.to_string())?;
                Some(p)
            } else {
                None
            };

            if !thumb.exists() {
                let src_for_thumb = proxy_img.as_ref().unwrap_or(&decoded.image);
                let thumb_img =
                    resize_image(src_for_thumb, THUMB_MAX_EDGE).map_err(|e| e.to_string())?;
                write_jpeg_atomic(&thumb_img, &thumb, 82).map_err(|e| e.to_string())?;
            }

            (
                decoded.width,
                decoded.height,
                decoded.orientation,
                decoded.format,
                decoded.color_space,
            )
        };

        let (proxy_w, proxy_h) = compute_fit_dimensions(src_w, src_h, target_edge);

        let source_meta = SourceMeta {
            file_name: file_name.clone(),
            absolute_path: abs_path.to_string_lossy().to_string(),
            sha256_prefix: sha256_prefix.clone(),
            width: src_w,
            height: src_h,
            orientation,
            format: format.clone(),
            color_space,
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
            width: src_w,
            height: src_h,
            orientation,
            format,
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
