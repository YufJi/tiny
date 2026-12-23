//! UniFFI boundary for the shared Rust HostCore.
//!
//! Swift owns JavaScriptCore/WKWebView; this crate owns only host state and
//! exchanges JSON frames/actions with the native adapter.

use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tiny_host_core::{HostAction, HostCommand, HostConfig, HostCore, HostEvent};
use tiny_skyline_core::{
    SkylineFeatureFlags, SkylineOp, SkylinePage, SkylineViewport, StyleSheetInput,
    TextMeasureRequest, TextMeasureResult,
};

uniffi::setup_scaffolding!();

#[derive(Debug, thiserror::Error, uniffi::Error)]
pub enum HostCoreError {
    #[error("invalid config: {0}")]
    InvalidConfig(String),
    #[error("invalid event: {0}")]
    InvalidEvent(String),
    #[error("core lock failed: {0}")]
    Lock(String),
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct FfiConfig {
    app_id: String,
    manifest: Value,
    initial_path: String,
    #[serde(default)]
    max_page_stack: Option<usize>,
    #[serde(default)]
    initial_exit_state: Option<Value>,
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum FfiEvent {
    ServiceFrame {
        frame: String,
    },
    RenderFrame {
        page_id: String,
        frame: String,
    },
    PageReady {
        page_id: String,
    },
    PageFailed {
        page_id: String,
        error: String,
    },
    PlatformResult {
        request_id: String,
        #[serde(default)]
        result: Option<Value>,
        #[serde(default)]
        error: Option<String>,
    },
    RenderHostResult {
        request_id: String,
        #[serde(default)]
        result: Option<Value>,
        #[serde(default)]
        error: Option<String>,
    },
    Command {
        command: HostCommand,
    },
    Tick {
        now_ms: u64,
    },
}

#[derive(uniffi::Object)]
pub struct RustHostCore {
    inner: Mutex<HostCore>,
}

#[uniffi::export]
impl RustHostCore {
    #[uniffi::constructor]
    pub fn new(config_json: String) -> Result<Arc<Self>, HostCoreError> {
        let config: FfiConfig = serde_json::from_str(&config_json)
            .map_err(|error| HostCoreError::InvalidConfig(error.to_string()))?;
        Ok(Arc::new(Self {
            inner: Mutex::new(HostCore::new(HostConfig {
                app_id: config.app_id,
                manifest: config.manifest,
                initial_path: config.initial_path,
                max_page_stack: config.max_page_stack,
                initial_exit_state: config.initial_exit_state,
            })),
        }))
    }

    pub fn start(&self, now_ms: u64) -> Result<String, HostCoreError> {
        let actions = self.with_core(|core| core.start(now_ms))?;
        to_json(actions)
    }

    pub fn handle_event(&self, event_json: String, now_ms: u64) -> Result<String, HostCoreError> {
        let event: FfiEvent = serde_json::from_str(&event_json)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))?;
        let event = match event {
            FfiEvent::ServiceFrame { frame } => HostEvent::ServiceFrame(frame),
            FfiEvent::RenderFrame { page_id, frame } => HostEvent::RenderFrame { page_id, frame },
            FfiEvent::PageReady { page_id } => HostEvent::PageReady { page_id },
            FfiEvent::PageFailed { page_id, error } => HostEvent::PageFailed { page_id, error },
            FfiEvent::PlatformResult {
                request_id,
                result,
                error,
            } => HostEvent::PlatformResult {
                request_id,
                result: match (result, error) {
                    (_, Some(error)) => Err(error),
                    (Some(result), None) => Ok(result),
                    (None, None) => Ok(Value::Null),
                },
            },
            FfiEvent::RenderHostResult {
                request_id,
                result,
                error,
            } => HostEvent::RenderHostResult {
                request_id,
                result: match (result, error) {
                    (_, Some(error)) => Err(error),
                    (Some(result), None) => Ok(result),
                    (None, None) => Ok(Value::Null),
                },
            },
            FfiEvent::Command { command } => HostEvent::Command(command),
            FfiEvent::Tick { now_ms } => HostEvent::Tick { now_ms },
        };
        let actions = self.with_core(|core| core.handle_event(event, now_ms))?;
        to_json(actions)
    }

    pub fn set_app_visible(&self, visible: bool) -> Result<String, HostCoreError> {
        let actions = self.with_core(|core| core.set_app_visible(visible))?;
        to_json(actions)
    }

    pub fn page_stack_json(&self) -> Result<String, HostCoreError> {
        self.with_core(|core| serde_json::to_string(core.page_stack()).unwrap_or_default())
    }

    pub fn diagnostics_json(&self) -> Result<String, HostCoreError> {
        self.with_core(|core| serde_json::to_string(core.diagnostics()).unwrap_or_default())
    }
}

impl RustHostCore {
    fn with_core<T>(&self, f: impl FnOnce(&mut HostCore) -> T) -> Result<T, HostCoreError> {
        let mut core = self
            .inner
            .lock()
            .map_err(|error| HostCoreError::Lock(error.to_string()))?;
        Ok(f(&mut core))
    }
}

fn to_json(actions: Vec<HostAction>) -> Result<String, HostCoreError> {
    serde_json::to_string(&actions).map_err(|error| HostCoreError::Lock(error.to_string()))
}

/// Native text measurement callback implemented on iOS with CoreText / `NSAttributedString`.
#[uniffi::export(callback_interface)]
pub trait SkylineTextMeasurer: Send + Sync {
    fn measure_text(&self, request_json: String) -> String;
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SkylineHoverConfigPayload {
    classes: Vec<String>,
    start_time: u64,
    stay_time: u64,
    stop_propagation: bool,
}

/// Exclusive single-owner wrapper around `SkylinePage`.
///
/// SAFETY: Every `float_pigment_css` `Rc` and `float_pigment_forest` pointer inside
/// `SkylinePage` is created, accessed, and dropped strictly while holding the outer `Mutex`,
/// and no internal handle ever escapes `RustSkylinePage`.
struct ExclusiveSkylinePage(SkylinePage);
unsafe impl Send for ExclusiveSkylinePage {}

/// Native UniFFI handle to one `tiny_skyline_core::SkylinePage`.
///
/// Enables zero-WKWebView native Skyline surfaces on iOS (`SkylineRenderSurface`),
/// sharing the exact same Rust `float-pigment-css` + `float-pigment-forest` engine
/// as the Web WASM surface.
#[derive(uniffi::Object)]
pub struct RustSkylinePage {
    inner: Mutex<ExclusiveSkylinePage>,
}

#[uniffi::export]
impl RustSkylinePage {
    #[uniffi::constructor]
    pub fn new(viewport_json: String, flags_json: String) -> Result<Arc<Self>, HostCoreError> {
        let viewport: SkylineViewport = if viewport_json.trim().is_empty() {
            SkylineViewport::default()
        } else {
            serde_json::from_str(&viewport_json)
                .map_err(|error| HostCoreError::InvalidConfig(error.to_string()))?
        };
        let flags: SkylineFeatureFlags = if flags_json.trim().is_empty() {
            SkylineFeatureFlags::default()
        } else {
            serde_json::from_str(&flags_json)
                .map_err(|error| HostCoreError::InvalidConfig(error.to_string()))?
        };
        Ok(Arc::new(Self {
            inner: Mutex::new(ExclusiveSkylinePage(SkylinePage::new(viewport, flags))),
        }))
    }

    pub fn set_text_measurer(
        &self,
        measurer: Box<dyn SkylineTextMeasurer>,
    ) -> Result<(), HostCoreError> {
        let cb: Arc<dyn SkylineTextMeasurer> = Arc::from(measurer);
        self.with_page(|page| {
            page.set_text_measurer(Arc::new(move |req: &TextMeasureRequest| {
                if let Ok(req_json) = serde_json::to_string(req) {
                    let raw = cb.measure_text(req_json);
                    if let Ok(parsed) = serde_json::from_str::<TextMeasureResult>(&raw) {
                        return parsed;
                    }
                }
                tiny_skyline_core::layout::fallback_measure_text(req)
            }));
        })
    }

    pub fn set_viewport(&self, viewport_json: String) -> Result<(), HostCoreError> {
        let viewport: SkylineViewport = serde_json::from_str(&viewport_json)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))?;
        self.with_page(|page| page.set_viewport(viewport))
    }

    pub fn set_feature_flags(&self, flags_json: String) -> Result<(), HostCoreError> {
        let flags: SkylineFeatureFlags = serde_json::from_str(&flags_json)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))?;
        self.with_page(|page| page.set_feature_flags(flags))
    }

    pub fn set_scroll_top(&self, scroll_top: f32) -> Result<(), HostCoreError> {
        self.with_page(|page| page.set_scroll_top(scroll_top))
    }

    pub fn scroll_top(&self) -> Result<f32, HostCoreError> {
        self.with_page(|page| page.scroll_top())
    }

    pub fn append_style_sheet(&self, sheet_json: String) -> Result<(), HostCoreError> {
        let sheet: StyleSheetInput = serde_json::from_str(&sheet_json)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))?;
        self.with_page(|page| page.append_style_sheet(sheet))
    }

    pub fn clear_style_sheets(&self) -> Result<(), HostCoreError> {
        self.with_page(|page| page.clear_style_sheets())
    }

    pub fn apply_ops(&self, ops_json: String) -> Result<(), HostCoreError> {
        let ops: Vec<SkylineOp> = serde_json::from_str(&ops_json)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))?;
        self.with_page(|page| page.apply_ops(&ops))
    }

    pub fn set_hover_active(&self, id: String, active: bool) -> Result<bool, HostCoreError> {
        self.with_page(|page| page.set_hover_active(&id, active))
    }

    pub fn hover_config(&self, id: String) -> Result<String, HostCoreError> {
        self.with_page(|page| match page.hover_config(&id) {
            Some((classes, start_time, stay_time, stop_propagation)) => serde_json::to_string(
                &SkylineHoverConfigPayload {
                    classes,
                    start_time,
                    stay_time,
                    stop_propagation,
                },
            )
            .unwrap_or_else(|_| "null".to_string()),
            None => "null".to_string(),
        })
    }

    pub fn set_image_metrics(
        &self,
        id: String,
        natural_width: f32,
        natural_height: f32,
    ) -> Result<bool, HostCoreError> {
        self.with_page(|page| page.set_image_metrics(&id, natural_width, natural_height))
    }

    pub fn scroll_node_by(
        &self,
        id: String,
        delta_x: f32,
        delta_y: f32,
    ) -> Result<String, HostCoreError> {
        let changed = self.with_page(|page| page.scroll_node_by(&id, delta_x, delta_y))?;
        serde_json::to_string(&changed)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))
    }

    pub fn scroll_node_to(
        &self,
        id: String,
        scroll_left: Option<f32>,
        scroll_top: Option<f32>,
    ) -> Result<String, HostCoreError> {
        let changed = self.with_page(|page| page.scroll_node_to(&id, scroll_left, scroll_top))?;
        serde_json::to_string(&changed)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))
    }

    pub fn find_scrollable_at(
        &self,
        x: f32,
        y: f32,
        allow_x: bool,
        allow_y: bool,
    ) -> Result<Option<String>, HostCoreError> {
        self.with_page(|page| page.find_scrollable_at(x, y, allow_x, allow_y))
    }

    pub fn set_input_focused(&self, id: Option<String>) -> Result<(), HostCoreError> {
        self.with_page(|page| page.set_input_focused(id.as_deref()))
    }

    pub fn set_input_value(&self, id: String, value: String) -> Result<bool, HostCoreError> {
        self.with_page(|page| page.set_input_value(&id, &value))
    }

    /// Flutter Sliver scene JSON: page display list without scroll-view subtrees
    /// plus per-scroll-view descriptors for a Flutter `CustomScrollView`.
    pub fn flutter_sliver_scene_json(&self) -> Result<String, HostCoreError> {
        self.with_page(|page| page.flutter_sliver_scene_json())
    }

    pub fn layout_and_paint(&self) -> Result<String, HostCoreError> {
        let display_list = self.with_page(|page| page.layout_and_paint())?;
        serde_json::to_string(&display_list)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))
    }

    pub fn hit_test(&self, x: f32, y: f32) -> Result<String, HostCoreError> {
        let hit = self.with_page(|page| page.hit_test(x, y))?;
        serde_json::to_string(&hit).map_err(|error| HostCoreError::InvalidEvent(error.to_string()))
    }

    pub fn measure(&self, ids_json: String) -> Result<String, HostCoreError> {
        let ids: Vec<String> = serde_json::from_str(&ids_json)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))?;
        let rects = self.with_page(|page| page.measure(&ids))?;
        serde_json::to_string(&rects)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))
    }

    pub fn get_computed_style(
        &self,
        id: String,
        props_json: String,
    ) -> Result<String, HostCoreError> {
        let props: Vec<String> = serde_json::from_str(&props_json)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))?;
        let map = self.with_page(|page| page.get_computed_style(&id, &props))?;
        serde_json::to_string(&map).map_err(|error| HostCoreError::InvalidEvent(error.to_string()))
    }

    pub fn inspect_tree(&self) -> Result<String, HostCoreError> {
        let tree = self.with_page(|page| page.inspect_tree())?;
        serde_json::to_string(&tree)
            .map_err(|error| HostCoreError::InvalidEvent(error.to_string()))
    }
}

impl RustSkylinePage {
    fn with_page<T>(&self, f: impl FnOnce(&mut SkylinePage) -> T) -> Result<T, HostCoreError> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|error| HostCoreError::Lock(error.to_string()))?;
        Ok(f(&mut guard.0))
    }
}
