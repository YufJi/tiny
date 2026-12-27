//! Serde wire types for the Skyline core rendering pipeline.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Skyline page feature flags matching WeChat `rendererOptions.skyline`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkylineFeatureFlags {
    /// When false (Skyline default), `view` and `page` default to `display: flex; flex-direction: column`.
    /// When true, they default to `display: block`.
    #[serde(default)]
    pub default_display_block: bool,
    /// When false (Skyline default), elements default to `box-sizing: border-box`.
    /// When true, they default to `box-sizing: content-box`.
    #[serde(default)]
    pub default_content_box: bool,
    /// Tag selector isolation mode (`"isolated"` or `"legacy"`).
    #[serde(default = "default_isolated")]
    pub tag_name_style_isolation: String,
    /// Keyframe isolation mode (`"isolated"` or `"legacy"`).
    #[serde(default = "default_isolated")]
    pub keyframe_style_isolation: String,
}

fn default_isolated() -> String {
    "isolated".to_string()
}

impl Default for SkylineFeatureFlags {
    fn default() -> Self {
        Self {
            default_display_block: false,
            default_content_box: false,
            tag_name_style_isolation: default_isolated(),
            keyframe_style_isolation: default_isolated(),
        }
    }
}

/// Viewport and media environment for style resolution and layout.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkylineViewport {
    pub width: f32,
    pub height: f32,
    #[serde(default = "default_dpr")]
    pub pixel_ratio: f32,
    #[serde(default = "default_font_size")]
    pub base_font_size: f32,
    #[serde(default)]
    pub dark_mode: bool,
    #[serde(default)]
    pub safe_area_top: f32,
    #[serde(default)]
    pub safe_area_bottom: f32,
    #[serde(default)]
    pub safe_area_left: f32,
    #[serde(default)]
    pub safe_area_right: f32,
}

fn default_dpr() -> f32 {
    2.0
}

fn default_font_size() -> f32 {
    16.0
}

impl Default for SkylineViewport {
    fn default() -> Self {
        Self {
            width: 375.0,
            height: 667.0,
            pixel_ratio: 2.0,
            base_font_size: 16.0,
            dark_mode: false,
            safe_area_top: 0.0,
            safe_area_bottom: 0.0,
            safe_area_left: 0.0,
            safe_area_right: 0.0,
        }
    }
}

/// One stylesheet appended to a Skyline page context.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StyleSheetInput {
    pub path: String,
    pub content: String,
    /// `0` or `None` means global scope; positive integers match `glass-easel` `StyleScopeManager` IDs.
    #[serde(default)]
    pub scope_id: Option<usize>,
}

/// Composed tree operations sent from `glass-easel` (`BackendMode.Composed`) into `SkylinePage`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum SkylineOp {
    CreateElement {
        id: String,
        tag: String,
        #[serde(default, rename = "stylingName")]
        styling_name: Option<String>,
    },
    CreateText {
        id: String,
        #[serde(default)]
        text: String,
    },
    CreateFragment {
        id: String,
    },
    SetRoot {
        id: String,
    },
    AppendChild {
        parent: String,
        child: String,
    },
    InsertBefore {
        parent: String,
        child: String,
        before: Option<String>,
    },
    RemoveChild {
        parent: String,
        child: String,
    },
    ReplaceChild {
        parent: String,
        child: String,
        #[serde(rename = "oldChild")]
        old_child: String,
    },
    SpliceChildren {
        parent: String,
        before: Option<String>,
        #[serde(rename = "deleteCount")]
        delete_count: usize,
        children: Vec<String>,
    },
    Release {
        id: String,
    },
    SetId {
        id: String,
        #[serde(default)]
        value: String,
    },
    SetStyleScope {
        id: String,
        #[serde(rename = "styleScope")]
        style_scope: usize,
        #[serde(default, rename = "extraStyleScope")]
        extra_style_scope: Option<usize>,
        #[serde(default, rename = "hostStyleScope")]
        host_style_scope: Option<usize>,
    },
    AddClass {
        id: String,
        value: String,
        #[serde(default)]
        scope: Option<usize>,
    },
    RemoveClass {
        id: String,
        value: String,
        #[serde(default)]
        scope: Option<usize>,
    },
    SetStyle {
        id: String,
        #[serde(default)]
        value: String,
    },
    SetAnimatedStyle {
        id: String,
        #[serde(default)]
        value: String,
    },
    ClearAnimatedStyle {
        id: String,
        #[serde(default)]
        properties: Vec<String>,
    },
    SetAttribute {
        id: String,
        name: String,
        #[serde(default)]
        value: Value,
    },
    RemoveAttribute {
        id: String,
        name: String,
    },
    SetText {
        id: String,
        #[serde(default)]
        text: String,
    },
    SetDataset {
        id: String,
        name: String,
        #[serde(default)]
        value: Value,
    },
    SetListenerStats {
        id: String,
        event: String,
        capture: bool,
        #[serde(rename = "mutLevel")]
        mut_level: u8,
    },
}

/// Text measurement query passed to the host text measurer (Canvas2D / CoreText).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextMeasureRequest {
    pub text: String,
    pub font_size: f32,
    pub font_weight: String,
    pub font_style: String,
    pub font_family: String,
    pub line_height: f32,
    pub max_width: Option<f32>,
    pub nowrap: bool,
}

/// Layout result for a measured text block.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextMeasureResult {
    pub width: f32,
    pub height: f32,
}

/// Bounding rect returned by `SelectorQuery` / `measure(ids)` / event geometry.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeRect {
    pub id: String,
    pub left: f32,
    pub top: f32,
    pub right: f32,
    pub bottom: f32,
    pub width: f32,
    pub height: f32,
    pub scroll_left: f32,
    pub scroll_top: f32,
    #[serde(default)]
    pub scroll_width: f32,
    #[serde(default)]
    pub scroll_height: f32,
}

/// One Skyline gesture-handler ancestor encountered along a hit-test path.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GestureTarget {
    pub id: String,
    /// Canonical gesture kind: `"tap" | "double-tap" | "long-press" | "pan" | "horizontal-drag" | "vertical-drag" | "scale" | "force-press"`.
    pub kind: String,
    /// Developer-assigned `tag` attribute used for `simultaneous-handlers` / `wait-for` negotiation.
    #[serde(default)]
    pub tag: String,
    /// Optional `native-view` binding (`"scroll-view"` etc.).
    #[serde(default)]
    pub native_view: String,
    #[serde(default)]
    pub simultaneous_handlers: Vec<String>,
    #[serde(default)]
    pub wait_for: Vec<String>,
    #[serde(default)]
    pub max_duration: Option<f32>,
    #[serde(default)]
    pub min_distance: Option<f32>,
    #[serde(default)]
    pub pointers: Option<u32>,
}

/// Result returned when a `<scroll-view>` changes scroll offset.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollChangeEvent {
    pub id: String,
    pub scroll_left: f32,
    pub scroll_top: f32,
    pub scroll_width: f32,
    pub scroll_height: f32,
    pub delta_x: f32,
    pub delta_y: f32,
    pub hit_upper: bool,
    pub hit_lower: bool,
    pub upper_direction: String,
    pub lower_direction: String,
}

/// Hit-test output for pointer/touch events on the Skyline surface.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HitTestResult {
    pub target_id: String,
    pub tag: String,
    pub dom_id: String,
    pub dataset: HashMap<String, Value>,
    pub local_x: f32,
    pub local_y: f32,
    pub page_x: f32,
    pub page_y: f32,
    pub rect: NodeRect,
    /// Ancestor chain from target up to root (view IDs), for event routing and hover tracking.
    pub path: Vec<String>,
    /// Ordered Skyline gesture handlers along `path` (innermost first).
    #[serde(default)]
    pub gestures: Vec<GestureTarget>,
    /// True when the hit chain passes through a disabled form control (e.g. `<button disabled>`).
    #[serde(default)]
    pub disabled: bool,
}

/// Tree inspection snapshot for DevTools & acceptance assertions.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectSkylineNode {
    pub id: String,
    pub node_type: String,
    pub tag: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub dom_id: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub classes: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    pub rect: NodeRect,
    pub display: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<InspectSkylineNode>,
}
