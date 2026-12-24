use chrono::Utc;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

pub const CURRENT_SCHEMA_VERSION: &str = "1.0.0";
pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditState {
    pub schema_version: String,
    pub app_version: String,
    pub updated_at: String,
    pub source: SourceMeta,
    pub proxy: ProxyMeta,
    pub color: ColorState,
    pub portrait: PortraitState,
    pub analysis_cache: AnalysisCacheState,
    pub sync_metadata: SyncMetadata,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceMeta {
    pub file_name: String,
    pub absolute_path: String,
    pub sha256_prefix: String,
    pub width: u32,
    pub height: u32,
    pub orientation: u16,
    pub format: String,
    pub color_space: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProxyMeta {
    pub max_edge: u32,
    pub width: u32,
    pub height: u32,
    pub cache_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ColorState {
    pub enabled: bool,
    pub white_balance: WhiteBalanceState,
    pub basic: BasicColorState,
    pub hsl: HslState,
    pub curves: CurvesState,
    pub lut: LutState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhiteBalanceState {
    pub temperature: f32,
    pub tint: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BasicColorState {
    pub exposure: f32,
    pub contrast: f32,
    pub highlights: f32,
    pub shadows: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HslBand {
    pub hue: f32,
    pub sat: f32,
    pub lum: f32,
}

impl Default for HslBand {
    fn default() -> Self {
        Self {
            hue: 0.0,
            sat: 0.0,
            lum: 0.0,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HslState {
    pub red: HslBand,
    pub orange: HslBand,
    pub yellow: HslBand,
    pub green: HslBand,
    pub aqua: HslBand,
    pub blue: HslBand,
    pub purple: HslBand,
    pub magenta: HslBand,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CurvesState {
    pub master: Vec<[f32; 2]>,
    pub red: Vec<[f32; 2]>,
    pub green: Vec<[f32; 2]>,
    pub blue: Vec<[f32; 2]>,
}

impl Default for CurvesState {
    fn default() -> Self {
        let identity = vec![[0.0, 0.0], [1.0, 1.0]];
        Self {
            master: identity.clone(),
            red: identity.clone(),
            green: identity.clone(),
            blue: identity,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LutState {
    pub enabled: bool,
    pub id: Option<String>,
    pub file_path: Option<String>,
    pub intensity: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PortraitState {
    pub reshape: ReshapeState,
    pub makeup: MakeupState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReshapeState {
    pub enabled: bool,
    pub apply_mode: String,
    pub global: ReshapeParams,
    pub per_face_overrides: HashMap<String, ReshapeParams>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReshapeParams {
    pub jaw_slim: f32,
    pub cheek_slim: f32,
    pub eye_enlarge: f32,
    pub nose_narrow: f32,
    pub smile_lift: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MakeupState {
    pub enabled: bool,
    pub apply_mode: String,
    pub global: MakeupParams,
    pub per_face_overrides: HashMap<String, serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MakeupParams {
    pub lipstick: LipstickState,
    pub blush: BlushState,
    pub eyeshadow: EyeshadowState,
    pub teeth_whitening: TeethWhiteningState,
    pub eyebrow: EyebrowState,
    pub eyeliner: EyelinerState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LipstickState {
    pub enabled: bool,
    pub color_hex: String,
    pub intensity: f32,
    pub blend_mode: String,
    pub gloss: f32,
    pub texture_preserve: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlushState {
    pub enabled: bool,
    pub color_hex: String,
    pub intensity: f32,
    pub blend_mode: String,
    pub spread: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EyeshadowState {
    pub enabled: bool,
    pub color_hex: String,
    pub intensity: f32,
    pub blend_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TeethWhiteningState {
    pub enabled: bool,
    pub intensity: f32,
    pub desaturate_yellow: f32,
    pub brightness: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EyebrowState {
    pub enabled: bool,
    pub color_hex: String,
    pub intensity: f32,
    pub blend_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EyelinerState {
    pub enabled: bool,
    pub color_hex: String,
    pub intensity: f32,
    pub thickness: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisCacheState {
    pub status: String,
    pub detector_model: Option<String>,
    pub mesh_model: Option<String>,
    pub parsing_model: Option<String>,
    pub mask_atlas_path: Option<String>,
    pub mask_atlas_channels: Option<MaskAtlasChannels>,
    pub faces: Vec<serde_json::Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaskAtlasChannels {
    pub r: String,
    pub g: String,
    pub b: String,
    pub a: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncMetadata {
    pub last_synced_from: Option<String>,
    pub locked_groups: Vec<String>,
}

impl EditState {
    pub fn default_for(source: SourceMeta, proxy: ProxyMeta) -> Self {
        Self {
            schema_version: CURRENT_SCHEMA_VERSION.to_string(),
            app_version: APP_VERSION.to_string(),
            updated_at: Utc::now().to_rfc3339(),
            source,
            proxy,
            color: ColorState {
                enabled: true,
                white_balance: WhiteBalanceState {
                    temperature: 0.0,
                    tint: 0.0,
                },
                basic: BasicColorState {
                    exposure: 0.0,
                    contrast: 0.0,
                    highlights: 0.0,
                    shadows: 0.0,
                },
                hsl: HslState::default(),
                curves: CurvesState::default(),
                lut: LutState {
                    enabled: false,
                    id: None,
                    file_path: None,
                    intensity: 0.0,
                },
            },
            portrait: PortraitState {
                reshape: ReshapeState {
                    enabled: true,
                    apply_mode: "all_faces".to_string(),
                    global: ReshapeParams::default(),
                    per_face_overrides: HashMap::new(),
                },
                makeup: MakeupState {
                    enabled: true,
                    apply_mode: "all_faces".to_string(),
                    global: MakeupParams {
                        lipstick: LipstickState {
                            enabled: false,
                            color_hex: "#C85A60".to_string(),
                            intensity: 0.0,
                            blend_mode: "multiply".to_string(),
                            gloss: 0.0,
                            texture_preserve: 0.85,
                        },
                        blush: BlushState {
                            enabled: false,
                            color_hex: "#E08A8A".to_string(),
                            intensity: 0.0,
                            blend_mode: "soft_light".to_string(),
                            spread: 0.65,
                        },
                        eyeshadow: EyeshadowState {
                            enabled: false,
                            color_hex: "#9B6B5A".to_string(),
                            intensity: 0.0,
                            blend_mode: "soft_light".to_string(),
                        },
                        teeth_whitening: TeethWhiteningState {
                            enabled: false,
                            intensity: 0.0,
                            desaturate_yellow: 0.55,
                            brightness: 0.18,
                        },
                        eyebrow: EyebrowState {
                            enabled: false,
                            color_hex: "#3A2C24".to_string(),
                            intensity: 0.0,
                            blend_mode: "multiply".to_string(),
                        },
                        eyeliner: EyelinerState {
                            enabled: false,
                            color_hex: "#1E1A18".to_string(),
                            intensity: 0.0,
                            thickness: 0.40,
                        },
                    },
                    per_face_overrides: HashMap::new(),
                },
            },
            analysis_cache: AnalysisCacheState {
                status: "pending".to_string(),
                detector_model: None,
                mesh_model: None,
                parsing_model: None,
                mask_atlas_path: None,
                mask_atlas_channels: None,
                faces: Vec::new(),
            },
            sync_metadata: SyncMetadata::default(),
        }
    }
}
