//! `ShadowNode` data model and per-node queries.

use std::collections::HashMap;
use std::num::NonZeroUsize;

use float_pigment_css::property::NodeProperties;
use float_pigment_css::sheet::PropertyMeta;
use serde_json::Value;

use crate::layout::ForestHandle;
use crate::ops::{GestureTarget, NodeRect};
use crate::render_op::NodeId;
use crate::style::{NodeQueryData, ResolvedVisualStyle, ScopedClass};
use super::attrs::{
    attr_f32, attr_string, attr_string_list, gesture_kind_for_tag, is_truthy_attr,
};

pub const LISTENER_SCROLL: u32 = 1 << 0;
pub const LISTENER_SCROLL_UPPER: u32 = 1 << 1;
pub const LISTENER_SCROLL_LOWER: u32 = 1 << 2;
pub const LISTENER_DRAG_START: u32 = 1 << 3;
pub const LISTENER_DRAGGING: u32 = 1 << 4;
pub const LISTENER_DRAG_END: u32 = 1 << 5;
pub const LISTENER_SCROLL_START: u32 = 1 << 6;
pub const LISTENER_SCROLL_END: u32 = 1 << 7;
pub const LISTENER_REFRESHER_PULLING: u32 = 1 << 8;
pub const LISTENER_REFRESHER_REFRESH: u32 = 1 << 9;
pub const LISTENER_REFRESHER_RESTORE: u32 = 1 << 10;
pub const LISTENER_REFRESHER_ABORT: u32 = 1 << 11;
pub const LISTENER_TOUCH_MOVE: u32 = 1 << 12;

pub fn listener_bit_for_event(event: &str) -> u32 {
    match event {
        "scroll" => LISTENER_SCROLL,
        "scrolltoupper" => LISTENER_SCROLL_UPPER,
        "scrolltolower" => LISTENER_SCROLL_LOWER,
        "dragstart" => LISTENER_DRAG_START,
        "dragging" => LISTENER_DRAGGING,
        "dragend" => LISTENER_DRAG_END,
        "scrollstart" => LISTENER_SCROLL_START,
        "scrollend" => LISTENER_SCROLL_END,
        "refresherpulling" => LISTENER_REFRESHER_PULLING,
        "refresherrefresh" => LISTENER_REFRESHER_REFRESH,
        "refresherrestore" => LISTENER_REFRESHER_RESTORE,
        "refresherabort" => LISTENER_REFRESHER_ABORT,
        "touchmove" => LISTENER_TOUCH_MOVE,
        _ => 0,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShadowNodeKind {
    Element,
    Text,
    Fragment,
}


pub(super) struct ShadowNode {
    pub(super) id: String,
    pub(super) numeric_id: NodeId,
    pub(super) kind: ShadowNodeKind,
    pub(super) is_pseudo: bool,
    pub(super) tag: String,
    pub(super) styling_name: String,
    pub(super) dom_id: String,
    pub(super) text: String,
    pub(super) style_scope: Option<NonZeroUsize>,
    pub(super) extra_style_scope: Option<NonZeroUsize>,
    pub(super) host_style_scope: Option<NonZeroUsize>,
    pub(super) classes: Vec<ScopedClass>,
    pub(super) hover_classes: Vec<String>,
    pub(super) hover_active: bool,
    pub(super) hidden: bool,
    pub(super) inline_style_raw: String,
    pub(super) inline_styles: Vec<PropertyMeta>,
    pub(super) animated_style_raw: String,
    pub(super) animated_styles: Vec<PropertyMeta>,
    pub(super) attributes: HashMap<String, Value>,
    pub(super) dataset: HashMap<String, Value>,
    pub(super) parent: Option<String>,
    pub(super) children: Vec<String>,
    pub(super) pseudo_before_id: Option<String>,
    pub(super) pseudo_after_id: Option<String>,
    pub(super) anim_key: Option<String>,
    pub(super) anim_start_us: Option<u64>,
    pub(super) forest: Option<ForestHandle>,
    pub(super) computed_props: Option<NodeProperties>,
    pub(super) visual: ResolvedVisualStyle,
    /// Parent-relative box origin updated after layout (consumed by Flutter RenderSkylineBox).
    pub(super) rel_x: f32,
    pub(super) rel_y: f32,
    /// Absolute page-space bounding rect updated after layout.
    pub(super) abs_x: f32,
    pub(super) abs_y: f32,
    pub(super) width: f32,
    pub(super) height: f32,
    /// Per-node `<scroll-view>` scroll offsets and content dimensions.
    pub(super) scroll_left: f32,
    pub(super) scroll_top: f32,
    pub(super) content_width: f32,
    pub(super) content_height: f32,
    pub(super) pending_scroll_top: Option<f32>,
    pub(super) pending_scroll_left: Option<f32>,
    pub(super) pending_scroll_into_view: Option<String>,
    pub(super) programmatic_scroll_seq: u32,
    pub(super) refresher_triggered_seq: u32,
    pub(super) at_upper: bool,
    pub(super) at_lower: bool,
    /// Decoded intrinsic dimensions for `<image>` nodes (updated by host).
    pub(super) natural_width: f32,
    pub(super) natural_height: f32,
    /// Native `<swiper>` active slide index and explicit programmatic update sequence.
    pub(super) swiper_current: u32,
    pub(super) swiper_current_seq: u32,
    /// Optional native `FlutterTexture` handle bound to `<canvas>` / `<video>` / `<camera>`.
    pub(super) texture_id: Option<i64>,
    /// Whether this text/`<text>` node needs a fresh Dart `measure_text` pass.
    pub(super) text_measure_dirty: bool,
    /// Bitmask of high-frequency listeners registered via `SetListenerStats`.
    pub(super) listener_mask: u32,
}


impl ShadowNode {
    fn base(
        id: String,
        numeric_id: NodeId,
        kind: ShadowNodeKind,
        tag: String,
        styling_name: String,
        is_pseudo: bool,
        text: String,
        forest: Option<ForestHandle>,
    ) -> Self {
        Self {
            id,
            numeric_id,
            kind,
            is_pseudo,
            tag,
            styling_name,
            dom_id: String::new(),
            text,
            style_scope: None,
            extra_style_scope: None,
            host_style_scope: None,
            classes: Vec::new(),
            hover_classes: Vec::new(),
            hover_active: false,
            hidden: false,
            inline_style_raw: String::new(),
            inline_styles: Vec::new(),
            animated_style_raw: String::new(),
            animated_styles: Vec::new(),
            attributes: HashMap::new(),
            dataset: HashMap::new(),
            parent: None,
            children: Vec::new(),
            pseudo_before_id: None,
            pseudo_after_id: None,
            anim_key: None,
            anim_start_us: None,
            forest,
            computed_props: None,
            visual: ResolvedVisualStyle::default(),
            rel_x: 0.0,
            rel_y: 0.0,
            abs_x: 0.0,
            abs_y: 0.0,
            width: 0.0,
            height: 0.0,
            scroll_left: 0.0,
            scroll_top: 0.0,
            content_width: 0.0,
            content_height: 0.0,
            pending_scroll_top: None,
            pending_scroll_left: None,
            pending_scroll_into_view: None,
            programmatic_scroll_seq: 0,
            refresher_triggered_seq: 0,
            at_upper: true,
            at_lower: false,
            natural_width: 0.0,
            natural_height: 0.0,
            swiper_current: 0,
            swiper_current_seq: 0,
            texture_id: None,
            text_measure_dirty: true,
            listener_mask: 0,
        }
    }

    pub(super) fn new_element(
        id: String,
        numeric_id: NodeId,
        tag: String,
        styling_name: Option<String>,
        is_pseudo: bool,
    ) -> Self {
        let style_tag = styling_name.unwrap_or_else(|| tag.clone());
        let forest = ForestHandle::new();
        if tag == "text" || tag == "image" {
            forest.as_ref().set_measurable(true);
        }
        Self::base(
            id,
            numeric_id,
            ShadowNodeKind::Element,
            tag,
            style_tag,
            is_pseudo,
            String::new(),
            Some(forest),
        )
    }

    pub(super) fn new_text(id: String, numeric_id: NodeId, text: String) -> Self {
        let forest = ForestHandle::new();
        forest.as_ref().set_measurable(true);
        Self::base(
            id,
            numeric_id,
            ShadowNodeKind::Text,
            "#text".to_string(),
            "#text".to_string(),
            false,
            text,
            Some(forest),
        )
    }

    pub(super) fn new_fragment(id: String, numeric_id: NodeId) -> Self {
        Self::base(
            id,
            numeric_id,
            ShadowNodeKind::Fragment,
            "#fragment".to_string(),
            "#fragment".to_string(),
            false,
            String::new(),
            None,
        )
    }

    pub(super) fn to_query_data(&self) -> NodeQueryData {
        let mut classes = self.classes.clone();
        if self.hidden {
            classes.push(ScopedClass {
                name: "__wx_builtin_component_hidden__".to_string(),
                scope: None,
            });
        }
        if self.hover_active {
            for hover in &self.hover_classes {
                classes.push(ScopedClass {
                    name: hover.clone(),
                    scope: self.style_scope,
                });
                if self.extra_style_scope.is_some() {
                    classes.push(ScopedClass {
                        name: hover.clone(),
                        scope: self.extra_style_scope,
                    });
                }
            }
        }
        let mut attrs = HashMap::new();
        for (k, v) in &self.attributes {
            let s = match v {
                Value::String(text) => text.clone(),
                Value::Bool(true) => String::new(),
                Value::Bool(false) | Value::Null => continue,
                other => other.to_string(),
            };
            attrs.insert(k.clone(), s);
        }
        NodeQueryData {
            tag_name: self.styling_name.clone(),
            dom_id: self.dom_id.clone(),
            classes,
            attributes: attrs,
            style_scope: self.style_scope,
            extra_style_scope: self.extra_style_scope,
            host_style_scope: self.host_style_scope,
            pseudo_element: None,
        }
    }

    pub(super) fn node_rect(&self, scroll_top: f32) -> NodeRect {
        let top = self.abs_y - scroll_top;
        NodeRect {
            id: self.id.clone(),
            left: self.abs_x,
            top,
            right: self.abs_x + self.width,
            bottom: top + self.height,
            width: self.width,
            height: self.height,
            scroll_left: self.scroll_left,
            scroll_top: self.scroll_top,
            scroll_width: self.content_width.max(self.width),
            scroll_height: self.content_height.max(self.height),
        }
    }

    pub(super) fn is_scroll_enabled(&self) -> bool {
        self.attributes
            .get("scroll-enabled")
            .or_else(|| self.attributes.get("scrollEnabled"))
            .map(is_truthy_attr)
            .unwrap_or(true)
    }

    pub(super) fn allows_scroll_x(&self) -> bool {
        self.tag == "scroll-view"
            && self.is_scroll_enabled()
            && self
                .attributes
                .get("scroll-x")
                .or_else(|| self.attributes.get("scrollX"))
                .map(is_truthy_attr)
                .unwrap_or(false)
    }

    pub(super) fn allows_scroll_y(&self) -> bool {
        self.tag == "scroll-view"
            && self.is_scroll_enabled()
            && self
                .attributes
                .get("scroll-y")
                .or_else(|| self.attributes.get("scrollY"))
                .map(is_truthy_attr)
                .unwrap_or(false)
    }

    pub(super) fn is_refresher_slot(&self) -> bool {
        self.attributes
            .get("slot")
            .and_then(|v| v.as_str())
            .map(|s| s.trim() == "refresher")
            .unwrap_or(false)
    }

    pub(super) fn to_gesture_target(&self) -> Option<GestureTarget> {
        let kind = gesture_kind_for_tag(&self.tag)?;
        let tag = attr_string(&self.attributes, &["tag"]).unwrap_or_default();
        let native_view = attr_string(&self.attributes, &["native-view", "nativeView"]).unwrap_or_default();
        let simultaneous_handlers =
            attr_string_list(&self.attributes, &["simultaneous-handlers", "simultaneousHandlers"]);
        let wait_for = attr_string_list(&self.attributes, &["wait-for", "waitFor"]);
        let max_duration = attr_f32(&self.attributes, &["max-duration", "maxDuration"]);
        let min_distance = attr_f32(&self.attributes, &["min-distance", "minDistance"]);
        let pointers = attr_f32(&self.attributes, &["pointers"]).map(|v| v.max(1.0) as u32);
        Some(GestureTarget {
            id: self.id.clone(),
            kind: kind.to_string(),
            tag,
            native_view,
            simultaneous_handlers,
            wait_for,
            max_duration,
            min_distance,
            pointers,
        })
    }
}
