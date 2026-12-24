use crate::models::edit_state::{EditState, ProxyMeta, SourceMeta};
use anyhow::{Context, Result};
use chrono::Utc;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

/// Sidecar path sits next to source image: `<image_name>.<ext>.qaretouch.json`.
/// Never modifies or overwrites the original image file.
pub fn sidecar_path_for(image_path: &Path) -> PathBuf {
    let mut os = image_path.as_os_str().to_os_string();
    os.push(".qaretouch.json");
    PathBuf::from(os)
}

pub fn load_sidecar(image_path: &Path) -> Result<Option<EditState>> {
    let path = sidecar_path_for(image_path);
    if !path.exists() {
        return Ok(None);
    }
    let content = fs::read_to_string(&path)
        .with_context(|| format!("Không thể đọc sidecar: {}", path.display()))?;
    let state: EditState = serde_json::from_str(&content)
        .with_context(|| format!("File sidecar JSON không hợp lệ: {}", path.display()))?;
    Ok(Some(state))
}

/// Atomic write: write to `.tmp` sibling file, flush/sync, then rename over target.
pub fn save_sidecar_atomic(image_path: &Path, state: &mut EditState) -> Result<PathBuf> {
    state.updated_at = Utc::now().to_rfc3339();
    let target = sidecar_path_for(image_path);
    let tmp_path = {
        let mut os = target.as_os_str().to_os_string();
        os.push(".tmp");
        PathBuf::from(os)
    };

    let json = serde_json::to_string_pretty(state)
        .context("Không thể serialize EditState sang JSON")?;

    {
        let mut file = fs::File::create(&tmp_path)
            .with_context(|| format!("Không thể tạo file sidecar tạm: {}", tmp_path.display()))?;
        file.write_all(json.as_bytes())?;
        file.sync_all()?;
    }

    fs::rename(&tmp_path, &target)
        .with_context(|| format!("Không thể rename sidecar atomic: {}", target.display()))?;

    Ok(target)
}

pub fn load_or_create_sidecar(
    image_path: &Path,
    source: SourceMeta,
    proxy: ProxyMeta,
) -> Result<(EditState, PathBuf)> {
    let sidecar_path = sidecar_path_for(image_path);
    if let Some(mut existing) = load_sidecar(image_path)? {
        existing.proxy = proxy;
        existing.source = source;
        Ok((existing, sidecar_path))
    } else {
        let mut created = EditState::default_for(source, proxy);
        let saved_path = save_sidecar_atomic(image_path, &mut created)?;
        Ok((created, saved_path))
    }
}
