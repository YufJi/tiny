//! WebAssembly bindings for `tiny-skyline-core`.
//!
//! Exposes `WasmSkylinePage` to browser hosts (`@tiny/host-web`) so the exact same
//! Rust `float-pigment-css` + `float-pigment-forest` + `DisplayList` + `HitTest`
//! engine drives the Canvas2D Skyline surface on Web and native surfaces on iOS/Android.

use std::sync::Arc;

use js_sys::Function;
use serde::Serialize;
use tiny_skyline_core::{
    SkylineFeatureFlags, SkylineOp, SkylinePage, SkylineViewport, StyleSheetInput,
    TextMeasureRequest, TextMeasureResult,
};
use wasm_bindgen::prelude::*;

struct SendJsFunction(Function);
// SAFETY: wasm32 browser execution is single-threaded.
unsafe impl Send for SendJsFunction {}
unsafe impl Sync for SendJsFunction {}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HoverConfigPayload {
    classes: Vec<String>,
    start_time: u64,
    stay_time: u64,
    stop_propagation: bool,
}

#[wasm_bindgen]
pub struct WasmSkylinePage {
    page: SkylinePage,
}

#[wasm_bindgen]
impl WasmSkylinePage {
    #[wasm_bindgen(constructor)]
    pub fn new(viewport_json: &str, flags_json: &str) -> Result<WasmSkylinePage, JsValue> {
        let viewport: SkylineViewport = if viewport_json.trim().is_empty() {
            SkylineViewport::default()
        } else {
            serde_json::from_str(viewport_json)
                .map_err(|e| JsValue::from_str(&format!("invalid viewport json: {e}")))?
        };
        let flags: SkylineFeatureFlags = if flags_json.trim().is_empty() {
            SkylineFeatureFlags::default()
        } else {
            serde_json::from_str(flags_json)
                .map_err(|e| JsValue::from_str(&format!("invalid feature flags json: {e}")))?
        };
        Ok(Self {
            page: SkylinePage::new(viewport, flags),
        })
    }

    /// Register a host JS text measurer `(reqJson: string) => { width: number, height: number } | string`.
    pub fn set_text_measurer(&mut self, callback: Function) {
        let cb = Arc::new(SendJsFunction(callback));
        self.page.set_text_measurer(Arc::new(move |req: &TextMeasureRequest| {
            let Ok(req_json) = serde_json::to_string(req) else {
                return tiny_skyline_core::layout::fallback_measure_text(req);
            };
            let result = cb.0.call1(&JsValue::NULL, &JsValue::from_str(&req_json));
            if let Ok(val) = result {
                if let Some(json_str) = val.as_string() {
                    if let Ok(parsed) = serde_json::from_str::<TextMeasureResult>(&json_str) {
                        return parsed;
                    }
                }
            }
            tiny_skyline_core::layout::fallback_measure_text(req)
        }));
    }

    pub fn set_viewport(&mut self, viewport_json: &str) -> Result<(), JsValue> {
        let viewport: SkylineViewport = serde_json::from_str(viewport_json)
            .map_err(|e| JsValue::from_str(&format!("invalid viewport json: {e}")))?;
        self.page.set_viewport(viewport);
        Ok(())
    }

    pub fn set_feature_flags(&mut self, flags_json: &str) -> Result<(), JsValue> {
        let flags: SkylineFeatureFlags = serde_json::from_str(flags_json)
            .map_err(|e| JsValue::from_str(&format!("invalid feature flags json: {e}")))?;
        self.page.set_feature_flags(flags);
        Ok(())
    }

    pub fn set_scroll_top(&mut self, scroll_top: f32) {
        self.page.set_scroll_top(scroll_top);
    }

    pub fn scroll_top(&self) -> f32 {
        self.page.scroll_top()
    }

    pub fn append_style_sheet(&mut self, sheet_json: &str) -> Result<(), JsValue> {
        let sheet: StyleSheetInput = serde_json::from_str(sheet_json)
            .map_err(|e| JsValue::from_str(&format!("invalid stylesheet json: {e}")))?;
        self.page.append_style_sheet(sheet);
        Ok(())
    }

    pub fn clear_style_sheets(&mut self) {
        self.page.clear_style_sheets();
    }

    pub fn apply_ops(&mut self, ops_json: &str) -> Result<(), JsValue> {
        let ops: Vec<SkylineOp> = serde_json::from_str(ops_json)
            .map_err(|e| JsValue::from_str(&format!("invalid skyline ops json: {e}")))?;
        self.page.apply_ops(&ops);
        Ok(())
    }

    pub fn set_hover_active(&mut self, id: &str, active: bool) -> bool {
        self.page.set_hover_active(id, active)
    }

    pub fn hover_config(&self, id: &str) -> String {
        match self.page.hover_config(id) {
            Some((classes, start_time, stay_time, stop_propagation)) => serde_json::to_string(
                &HoverConfigPayload {
                    classes,
                    start_time,
                    stay_time,
                    stop_propagation,
                },
            )
            .unwrap_or_else(|_| "null".to_string()),
            None => "null".to_string(),
        }
    }

    pub fn layout_and_paint(&mut self) -> Result<String, JsValue> {
        let display_list = self.page.layout_and_paint();
        serde_json::to_string(&display_list)
            .map_err(|e| JsValue::from_str(&format!("failed to serialize display list: {e}")))
    }

    pub fn hit_test(&mut self, x: f32, y: f32) -> Result<String, JsValue> {
        let hit = self.page.hit_test(x, y);
        serde_json::to_string(&hit)
            .map_err(|e| JsValue::from_str(&format!("failed to serialize hit test: {e}")))
    }

    pub fn measure(&mut self, ids_json: &str) -> Result<String, JsValue> {
        let ids: Vec<String> = serde_json::from_str(ids_json)
            .map_err(|e| JsValue::from_str(&format!("invalid ids json: {e}")))?;
        let rects = self.page.measure(&ids);
        serde_json::to_string(&rects)
            .map_err(|e| JsValue::from_str(&format!("failed to serialize rects: {e}")))
    }

    pub fn get_computed_style(&mut self, id: &str, props_json: &str) -> Result<String, JsValue> {
        let props: Vec<String> = serde_json::from_str(props_json)
            .map_err(|e| JsValue::from_str(&format!("invalid props json: {e}")))?;
        let map = self.page.get_computed_style(id, &props);
        serde_json::to_string(&map)
            .map_err(|e| JsValue::from_str(&format!("failed to serialize computed style: {e}")))
    }

    pub fn inspect_tree(&mut self) -> Result<String, JsValue> {
        let tree = self.page.inspect_tree();
        serde_json::to_string(&tree)
            .map_err(|e| JsValue::from_str(&format!("failed to serialize inspect tree: {e}")))
    }

    pub fn set_image_metrics(&mut self, id: &str, natural_width: f32, natural_height: f32) -> bool {
        self.page.set_image_metrics(id, natural_width, natural_height)
    }

    pub fn scroll_node_by(&mut self, id: &str, delta_x: f32, delta_y: f32) -> Result<String, JsValue> {
        let changed = self.page.scroll_node_by(id, delta_x, delta_y);
        serde_json::to_string(&changed)
            .map_err(|e| JsValue::from_str(&format!("failed to serialize scroll change: {e}")))
    }

    pub fn scroll_node_to(&mut self, id: &str, scroll_left: Option<f32>, scroll_top: Option<f32>) -> Result<String, JsValue> {
        let changed = self.page.scroll_node_to(id, scroll_left, scroll_top);
        serde_json::to_string(&changed)
            .map_err(|e| JsValue::from_str(&format!("failed to serialize scroll change: {e}")))
    }

    pub fn find_scrollable_at(
        &mut self,
        x: f32,
        y: f32,
        allow_x: bool,
        allow_y: bool,
    ) -> Option<String> {
        self.page.find_scrollable_at(x, y, allow_x, allow_y)
    }

    pub fn set_input_focused(&mut self, id: Option<String>) {
        self.page.set_input_focused(id.as_deref());
    }

    pub fn set_input_value(&mut self, id: &str, value: &str) -> bool {
        self.page.set_input_value(id, value)
    }
}
