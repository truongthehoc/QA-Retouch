use serde::Serialize;
use std::sync::Mutex;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EpKind {
    Cuda,
    DirectMl,
    CoreMl,
    Cpu,
}

impl EpKind {
    pub fn as_label(&self) -> &'static str {
        match self {
            EpKind::Cuda => "CUDA",
            EpKind::DirectMl => "DirectML",
            EpKind::CoreMl => "CoreML",
            EpKind::Cpu => "CPU",
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EpStatus {
    pub active_ep: EpKind,
    pub active_label: String,
    pub force_cpu_only: bool,
    pub preferred_chain: Vec<String>,
    pub fallback_reason: Option<String>,
}

/// Manages ONNX Runtime Execution Provider selection with guaranteed crash-free auto-fallback.
pub struct EpManager {
    state: Mutex<EpInternalState>,
}

struct EpInternalState {
    force_cpu_only: bool,
    initialized: bool,
    active_ep: EpKind,
    fallback_reason: Option<String>,
}

impl EpManager {
    pub fn new(force_cpu_only: bool) -> Self {
        Self {
            state: Mutex::new(EpInternalState {
                force_cpu_only,
                initialized: false,
                active_ep: EpKind::Cpu,
                fallback_reason: None,
            }),
        }
    }

    pub fn platform_priority_chain() -> Vec<EpKind> {
        if cfg!(target_os = "windows") {
            vec![EpKind::Cuda, EpKind::DirectMl, EpKind::Cpu]
        } else if cfg!(target_os = "macos") {
            vec![EpKind::CoreMl, EpKind::Cpu]
        } else {
            vec![EpKind::Cuda, EpKind::Cpu]
        }
    }

    fn probe_ep(kind: EpKind) -> Result<(), String> {
        match kind {
            EpKind::Cpu => Ok(()),
            EpKind::Cuda => {
                if !cfg!(feature = "onnx") {
                    return Err("Tính năng 'onnx' chưa bật khi build (chạy chế độ CPU an toàn)".to_string());
                }
                // Check for CUDA shared library presence without panicking
                let has_cuda = if cfg!(target_os = "windows") {
                    std::env::var("CUDA_PATH").is_ok()
                } else {
                    std::path::Path::new("/usr/local/cuda/lib64/libcudart.so").exists()
                        || std::path::Path::new("/usr/lib/x86_64-linux-gnu/libcudart.so").exists()
                };
                if has_cuda {
                    Ok(())
                } else {
                    Err("Không tìm thấy CUDA runtime/DLL trên máy".to_string())
                }
            }
            EpKind::DirectMl => {
                if !cfg!(target_os = "windows") {
                    return Err("DirectML chỉ khả dụng trên Windows".to_string());
                }
                if !cfg!(feature = "onnx") {
                    return Err("Tính năng 'onnx' chưa bật khi build".to_string());
                }
                Ok(())
            }
            EpKind::CoreMl => {
                if !cfg!(target_os = "macos") {
                    return Err("CoreML chỉ khả dụng trên macOS".to_string());
                }
                if !cfg!(feature = "onnx") {
                    return Err("Tính năng 'onnx' chưa bật khi build".to_string());
                }
                Ok(())
            }
        }
    }

    /// Safely resolves the best Execution Provider without ever panicking or crashing.
    pub fn ensure_initialized(&self) -> EpKind {
        let mut guard = match self.state.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        if guard.initialized {
            return guard.active_ep;
        }

        if guard.force_cpu_only {
            guard.active_ep = EpKind::Cpu;
            guard.fallback_reason = Some("Người dùng đang bật chế độ ép CPU-only".to_string());
            guard.initialized = true;
            return EpKind::Cpu;
        }

        let chain = Self::platform_priority_chain();
        let mut last_err: Option<String> = None;

        for candidate in chain {
            match Self::probe_ep(candidate) {
                Ok(()) => {
                    guard.active_ep = candidate;
                    guard.fallback_reason = if candidate == EpKind::Cpu {
                        last_err
                    } else {
                        None
                    };
                    guard.initialized = true;
                    return candidate;
                }
                Err(reason) => {
                    eprintln!("[QA-Retouch][EP] {} unavailable: {} -> falling back", candidate.as_label(), reason);
                    last_err = Some(reason);
                }
            }
        }

        // Ultimate safety net: CPU EP
        guard.active_ep = EpKind::Cpu;
        guard.fallback_reason = last_err;
        guard.initialized = true;
        EpKind::Cpu
    }

    pub fn set_force_cpu_only(&self, force: bool) {
        let mut guard = match self.state.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        guard.force_cpu_only = force;
        guard.initialized = false;
        drop(guard);
        let _ = self.ensure_initialized();
    }

    pub fn status(&self) -> EpStatus {
        let active = self.ensure_initialized();
        let guard = match self.state.lock() {
            Ok(g) => g,
            Err(poisoned) => poisoned.into_inner(),
        };
        EpStatus {
            active_ep: active,
            active_label: active.as_label().to_string(),
            force_cpu_only: guard.force_cpu_only,
            preferred_chain: Self::platform_priority_chain()
                .into_iter()
                .map(|k| k.as_label().to_string())
                .collect(),
            fallback_reason: guard.fallback_reason.clone(),
        }
    }
}
