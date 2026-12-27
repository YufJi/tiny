//! Composed ShadowTree owning `float-pigment-forest` layout nodes and `float-pigment-css` styles.

use std::collections::HashMap;
use std::num::NonZeroUsize;
use std::sync::Arc;

use float_pigment_css::length_num::LengthNum;
use float_pigment_css::property::NodeProperties;
use float_pigment_css::sheet::{PropertyMeta, PseudoElements};
use float_pigment_forest::{
    ChildOperation, Len, MeasureMode, Node as ForestNode, NodePtr, OptionNum, OptionSize, Size,
    StyleSetter,
};
use float_pigment_css::typing::{
    Color as CssColor, Display as LayoutDisplay, FlexDirection, Overflow as LayoutOverflow,
    PointerEvents, Position as LayoutPosition, Visibility,
};
use serde_json::Value;

use crate::animation::{
    compute_element_transform_matrix, parse_backdrop_blur_sigma, parse_transition_spec,
    parse_view_keyframes, resolve_radii, sample_keyframe_animation, sample_view_animation_css,
    ActiveTransition, ClearViewAnimationRequest, NormalizedViewKeyframe, ResolvedAnimationSpec,
    ViewAnimationRequest,
};
use crate::bincode_css::BincodeStyleSheetInput;
use crate::hit_test::{hit_test_tree, HitTestNode};
use crate::layout::{apply_layout_style, fallback_measure_text, ComputedLayoutRect};
use crate::ops::{
    GestureTarget, HitTestResult, InspectSkylineNode, NodeRect, ScrollChangeEvent,
    SkylineFeatureFlags, SkylineOp, SkylineViewport, StyleSheetInput, TextMeasureRequest,
    TextMeasureResult,
};
use crate::render_commit::{
    MaterializedDraggableSheet, MaterializedGrid, MaterializedInput, MaterializedNode,
    MaterializedRichText, MaterializedScroll, MaterializedSwiper, MaterializedText,
    RenderCommitTracker,
};
use crate::render_op::{
    BorderEdgeOp, BorderLineStyle, BoxShadowOp, GradientStopOp, GridLayoutKind, ImageResizeMode,
    NodeId, PointerEventsMode, RefresherDefaultStyle, RenderNodeKind, RenderOp, RenderOpEncoder,
    RichTextRunOp, TextAlignKind, TextFontStyle, INVALID_NODE_ID,
};
use crate::style::{
    display_name, format_computed_style, parse_css_color, parse_style_declarations,
    resolve_length_px, resolve_visual_style, NodeQueryData, ResolvedVisualStyle, ScopedClass,
    StyleEngine,
};

/// Host-provided text measurer (Canvas2D on Web, CoreText on iOS).
pub type TextMeasurer = Arc<dyn Fn(&TextMeasureRequest) -> TextMeasureResult + Send + Sync>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ShadowNodeKind {
    Element,
    Text,
    Fragment,
}

/// Safe RAII owner for a heap-allocated `float-pigment-forest::Node`.
struct ForestHandle {
    ptr: NodePtr,
}

// SAFETY: Every `ForestHandle` is owned exclusively by one `SkylinePage` and never shared
// across pages, so moving a `SkylinePage` inside a `Mutex` (e.g. UniFFI on iOS) is sound.
unsafe impl Send for ForestHandle {}

impl ForestHandle {
    fn new() -> Self {
        Self {
            ptr: ForestNode::new_ptr(),
        }
    }

    fn as_ref(&self) -> &ForestNode {
        unsafe { &*self.ptr }
    }

    fn ptr(&self) -> NodePtr {
        self.ptr
    }
}

impl Drop for ForestHandle {
    fn drop(&mut self) {
        if !self.ptr.is_null() {
            unsafe {
                let node = &*self.ptr;
                if let Some(parent_ptr) = node.parent_ptr() {
                    (*parent_ptr).remove_child(self.ptr);
                }
                node.remove_all_children();
                node.set_measure_func(None);
                drop(Box::from_raw(self.ptr));
            }
            self.ptr = std::ptr::null_mut();
        }
    }
}

struct ShadowNode {
    id: String,
    numeric_id: NodeId,
    kind: ShadowNodeKind,
    is_pseudo: bool,
    tag: String,
    styling_name: String,
    dom_id: String,
    text: String,
    style_scope: Option<NonZeroUsize>,
    extra_style_scope: Option<NonZeroUsize>,
    host_style_scope: Option<NonZeroUsize>,
    classes: Vec<ScopedClass>,
    hover_classes: Vec<String>,
    hover_active: bool,
    hidden: bool,
    inline_style_raw: String,
    inline_styles: Vec<PropertyMeta>,
    animated_style_raw: String,
    animated_styles: Vec<PropertyMeta>,
    attributes: HashMap<String, Value>,
    dataset: HashMap<String, Value>,
    parent: Option<String>,
    children: Vec<String>,
    pseudo_before_id: Option<String>,
    pseudo_after_id: Option<String>,
    anim_key: Option<String>,
    anim_start_us: Option<u64>,
    forest: Option<ForestHandle>,
    computed_props: Option<NodeProperties>,
    visual: ResolvedVisualStyle,
    /// Parent-relative box origin updated after layout (consumed by Flutter RenderSkylineBox).
    rel_x: f32,
    rel_y: f32,
    /// Absolute page-space bounding rect updated after layout.
    abs_x: f32,
    abs_y: f32,
    width: f32,
    height: f32,
    /// Per-node `<scroll-view>` scroll offsets and content dimensions.
    scroll_left: f32,
    scroll_top: f32,
    content_width: f32,
    content_height: f32,
    pending_scroll_top: Option<f32>,
    pending_scroll_left: Option<f32>,
    pending_scroll_into_view: Option<String>,
    programmatic_scroll_seq: u32,
    refresher_triggered_seq: u32,
    at_upper: bool,
    at_lower: bool,
    /// Decoded intrinsic dimensions for `<image>` nodes (updated by host).
    natural_width: f32,
    natural_height: f32,
    /// Native `<swiper>` active slide index and explicit programmatic update sequence.
    swiper_current: u32,
    swiper_current_seq: u32,
    /// Optional native `FlutterTexture` handle bound to `<canvas>` / `<video>` / `<camera>`.
    texture_id: Option<i64>,
}

impl ShadowNode {
    fn new_element(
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
        Self {
            id,
            numeric_id,
            kind: ShadowNodeKind::Element,
            is_pseudo,
            tag,
            styling_name: style_tag,
            dom_id: String::new(),
            text: String::new(),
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
            forest: Some(forest),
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
        }
    }

    fn new_text(id: String, numeric_id: NodeId, text: String) -> Self {
        let forest = ForestHandle::new();
        forest.as_ref().set_measurable(true);
        Self {
            id,
            numeric_id,
            kind: ShadowNodeKind::Text,
            is_pseudo: false,
            tag: "#text".to_string(),
            styling_name: "#text".to_string(),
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
            forest: Some(forest),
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
        }
    }

    fn new_fragment(id: String, numeric_id: NodeId) -> Self {
        Self {
            id,
            numeric_id,
            kind: ShadowNodeKind::Fragment,
            is_pseudo: false,
            tag: "#fragment".to_string(),
            styling_name: "#fragment".to_string(),
            dom_id: String::new(),
            text: String::new(),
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
            forest: None,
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
        }
    }

    fn to_query_data(&self) -> NodeQueryData {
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

    fn node_rect(&self, scroll_top: f32) -> NodeRect {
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

    fn is_scroll_enabled(&self) -> bool {
        self.attributes
            .get("scroll-enabled")
            .or_else(|| self.attributes.get("scrollEnabled"))
            .map(is_truthy_attr)
            .unwrap_or(true)
    }

    fn allows_scroll_x(&self) -> bool {
        self.tag == "scroll-view"
            && self.is_scroll_enabled()
            && self
                .attributes
                .get("scroll-x")
                .or_else(|| self.attributes.get("scrollX"))
                .map(is_truthy_attr)
                .unwrap_or(false)
    }

    fn allows_scroll_y(&self) -> bool {
        self.tag == "scroll-view"
            && self.is_scroll_enabled()
            && self
                .attributes
                .get("scroll-y")
                .or_else(|| self.attributes.get("scrollY"))
                .map(is_truthy_attr)
                .unwrap_or(false)
    }

    fn is_refresher_slot(&self) -> bool {
        self.attributes
            .get("slot")
            .and_then(|v| v.as_str())
            .map(|s| s.trim() == "refresher")
            .unwrap_or(false)
    }

    fn to_gesture_target(&self) -> Option<GestureTarget> {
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

#[derive(Debug, Clone)]
struct ActiveScrollAnimation {
    source_id: String,
    start_offset: f32,
    end_offset: f32,
    keyframes: Vec<NormalizedViewKeyframe>,
}

#[derive(Debug, Clone)]
struct ActiveTimedViewAnimation {
    start_us: u64,
    duration_ms: f32,
    delay_ms: f32,
    fill_forwards: bool,
    keyframes: Vec<NormalizedViewKeyframe>,
}

/// One Skyline page context: owns its `StyleEngine`, `ShadowTree`, `float-pigment-forest` layout,
/// incremental binary `RenderOp` commit state, CSS `@keyframes` animations, and hit-testing state.
pub struct SkylinePage {
    style_engine: StyleEngine,
    viewport: SkylineViewport,
    scroll_top: f32,
    root_id: Option<String>,
    nodes: HashMap<String, ShadowNode>,
    next_numeric_id: u32,
    str_to_num: HashMap<String, NodeId>,
    num_to_str: HashMap<NodeId, String>,
    commit_tracker: RenderCommitTracker,
    layout_epoch: u64,
    transitions: HashMap<String, Vec<ActiveTransition>>,
    scroll_animations: HashMap<String, ActiveScrollAnimation>,
    timed_view_animations: HashMap<String, ActiveTimedViewAnimation>,
    pending_view_animations: Vec<ViewAnimationRequest>,
    last_visual_state: HashMap<String, (f32, [u8; 4])>,
    last_tick_us: u64,
    text_measurer: TextMeasurer,
    focused_input_id: Option<String>,
    last_hit_tree: Option<HitTestNode>,
    dirty: bool,
    /// Styles are fresh and ready for layout/commit.
    styles_dirty: bool,
    /// Layout/style is fresh but the hit-test snapshot (scroll offsets, sticky headers)
    /// needs a cheap re-collect without re-running CSS/layout.
    paint_dirty: bool,
}

impl SkylinePage {
    pub fn new(viewport: SkylineViewport, feature_flags: SkylineFeatureFlags) -> Self {
        Self {
            style_engine: StyleEngine::new(feature_flags),
            viewport,
            scroll_top: 0.0,
            root_id: None,
            nodes: HashMap::new(),
            next_numeric_id: 1,
            str_to_num: HashMap::new(),
            num_to_str: HashMap::new(),
            commit_tracker: RenderCommitTracker::new(),
            layout_epoch: 1,
            transitions: HashMap::new(),
            scroll_animations: HashMap::new(),
            timed_view_animations: HashMap::new(),
            pending_view_animations: Vec::new(),
            last_visual_state: HashMap::new(),
            last_tick_us: 0,
            text_measurer: Arc::new(fallback_measure_text),
            focused_input_id: None,
            last_hit_tree: None,
            dirty: true,
            styles_dirty: true,
            paint_dirty: true,
        }
    }

    fn alloc_numeric_id(&mut self, str_id: &str) -> NodeId {
        if let Some(&existing) = self.str_to_num.get(str_id) {
            return existing;
        }
        let id = self.next_numeric_id;
        self.next_numeric_id = self.next_numeric_id.saturating_add(1).max(1);
        self.str_to_num.insert(str_id.to_owned(), id);
        self.num_to_str.insert(id, str_id.to_owned());
        id
    }

    pub fn numeric_id(&self, str_id: &str) -> Option<NodeId> {
        self.str_to_num.get(str_id).copied()
    }

    pub fn string_id(&self, num_id: NodeId) -> Option<&str> {
        self.num_to_str.get(&num_id).map(String::as_str)
    }

    pub fn root_numeric_id(&self) -> Option<NodeId> {
        self.root_id.as_deref().and_then(|id| self.numeric_id(id))
    }

    fn mark_dirty(&mut self) {
        self.dirty = true;
        self.styles_dirty = true;
        self.paint_dirty = true;
        self.layout_epoch = self.layout_epoch.wrapping_add(1);
    }

    pub fn set_text_measurer(&mut self, measurer: TextMeasurer) {
        self.text_measurer = measurer;
        self.mark_dirty();
    }

    pub fn set_viewport(&mut self, viewport: SkylineViewport) {
        if self.viewport != viewport {
            self.viewport = viewport;
            self.mark_dirty();
        }
    }

    pub fn viewport(&self) -> &SkylineViewport {
        &self.viewport
    }

    pub fn set_feature_flags(&mut self, flags: SkylineFeatureFlags) {
        self.style_engine.set_feature_flags(flags);
        self.mark_dirty();
    }

    pub fn feature_flags(&self) -> &SkylineFeatureFlags {
        self.style_engine.feature_flags()
    }

    pub fn set_scroll_top(&mut self, scroll_top: f32) {
        let max_scroll = self.content_height().saturating_sub_f32(self.viewport.height);
        let next = scroll_top.clamp(0.0, max_scroll);
        if (next - self.scroll_top).abs() > 0.001 {
            self.scroll_top = next;
            self.paint_dirty = true;
        }
    }

    pub fn scroll_top(&self) -> f32 {
        self.scroll_top
    }

    pub fn content_height(&self) -> f32 {
        self.root_id
            .as_ref()
            .and_then(|id| self.nodes.get(id))
            .map(|n| n.height.max(self.viewport.height))
            .unwrap_or(self.viewport.height)
    }

    pub fn append_style_sheet(&mut self, sheet: StyleSheetInput) {
        self.style_engine.append_style_sheet(sheet);
        self.mark_dirty();
    }

    pub fn append_style_sheet_bincode(&mut self, sheet: BincodeStyleSheetInput) {
        self.style_engine.append_style_sheet_bincode(sheet);
        self.mark_dirty();
    }

    pub fn clear_style_sheets(&mut self) {
        self.style_engine.clear_style_sheets();
        self.mark_dirty();
    }

    pub fn apply_ops(&mut self, ops: &[SkylineOp]) {
        for op in ops {
            self.apply_op(op);
        }
        if !ops.is_empty() {
            self.mark_dirty();
            if !self.pending_view_animations.is_empty() {
                self.flush_pending_view_animations();
            }
        }
    }

    pub fn has_scroll_animations(&self) -> bool {
        !self.scroll_animations.is_empty()
    }

    fn resolve_animation_node_id(&self, view_id: &str, selector: &str) -> Option<String> {
        if !view_id.is_empty() && self.nodes.contains_key(view_id) {
            return Some(view_id.to_string());
        }
        let sel = selector.trim();
        if let Some(dom_id) = sel.strip_prefix('#') {
            return self
                .nodes
                .values()
                .find(|n| n.dom_id == dom_id)
                .map(|n| n.id.clone());
        }
        if let Some(cls) = sel.strip_prefix('.') {
            return self
                .nodes
                .values()
                .find(|n| n.classes.iter().any(|c| c.name == cls))
                .map(|n| n.id.clone());
        }
        None
    }

    fn apply_animated_css(&mut self, target_id: &str, css: String) -> bool {
        let Some(node) = self.nodes.get_mut(target_id) else {
            return false;
        };
        if node.animated_style_raw == css {
            return false;
        }
        node.animated_style_raw = css;
        node.animated_styles = parse_style_declarations(&node.animated_style_raw);
        self.styles_dirty = true;
        self.paint_dirty = true;
        true
    }

    /// Register a `this.animate(...)` animation (scroll-driven or time-based) on this page.
    pub fn play_view_animation(&mut self, req: ViewAnimationRequest) -> bool {
        let keyframes = parse_view_keyframes(&req.keyframes);
        if keyframes.is_empty() {
            return false;
        }
        let mut targets: Vec<String> = Vec::new();
        for vid in &req.view_ids {
            if let Some(resolved) = self.resolve_animation_node_id(vid, &req.selector) {
                if !targets.contains(&resolved) {
                    targets.push(resolved);
                }
            }
        }
        if targets.is_empty() && !req.selector.is_empty() {
            if let Some(resolved) = self.resolve_animation_node_id("", &req.selector) {
                targets.push(resolved);
            }
        }

        if let Some(scroll) = &req.scroll {
            let source = self.resolve_animation_node_id(&scroll.source_view_id, &scroll.source_selector);
            let (Some(source_id), false) = (source, targets.is_empty()) else {
                if self.pending_view_animations.len() < 64 {
                    self.pending_view_animations.push(req);
                }
                return false;
            };
            let mut changed = false;
            for target_id in targets {
                self.timed_view_animations.remove(&target_id);
                self.scroll_animations.insert(
                    target_id,
                    ActiveScrollAnimation {
                        source_id: source_id.clone(),
                        start_offset: scroll.start_offset,
                        end_offset: scroll.end_offset,
                        keyframes: keyframes.clone(),
                    },
                );
                changed = true;
            }
            if changed {
                self.evaluate_scroll_animations_for_source(&source_id);
            }
            return changed;
        }

        if targets.is_empty() {
            if self.pending_view_animations.len() < 64 {
                self.pending_view_animations.push(req);
            }
            return false;
        }
        let duration_ms = if req.duration.is_finite() && req.duration > 0.0 {
            req.duration
        } else {
            400.0
        };
        let delay_ms = if req.delay.is_finite() && req.delay > 0.0 {
            req.delay
        } else {
            0.0
        };
        let fill_forwards = req.fill.is_empty() || req.fill == "forwards" || req.fill == "both";
        let start_us = self.last_tick_us;
        for target_id in targets {
            self.scroll_animations.remove(&target_id);
            let css0 = sample_view_animation_css(&keyframes, 0.0);
            self.apply_animated_css(&target_id, css0);
            self.timed_view_animations.insert(
                target_id,
                ActiveTimedViewAnimation {
                    start_us,
                    duration_ms,
                    delay_ms,
                    fill_forwards,
                    keyframes: keyframes.clone(),
                },
            );
        }
        true
    }

    /// Clear active `this.animate(...)` bindings on target nodes.
    pub fn clear_view_animation(&mut self, req: ClearViewAnimationRequest) -> bool {
        let mut targets: Vec<String> = Vec::new();
        for vid in &req.view_ids {
            if let Some(resolved) = self.resolve_animation_node_id(vid, &req.selector) {
                if !targets.contains(&resolved) {
                    targets.push(resolved);
                }
            }
        }
        if targets.is_empty() && !req.selector.is_empty() {
            if let Some(resolved) = self.resolve_animation_node_id("", &req.selector) {
                targets.push(resolved);
            }
        }
        let mut changed = false;
        for target_id in targets {
            let had_scroll = self.scroll_animations.remove(&target_id).is_some();
            let had_timed = self.timed_view_animations.remove(&target_id).is_some();
            if self.apply_animated_css(&target_id, String::new()) || had_scroll || had_timed {
                changed = true;
            }
        }
        changed
    }

    fn flush_pending_view_animations(&mut self) {
        let pending = std::mem::take(&mut self.pending_view_animations);
        for req in pending {
            let _ = self.play_view_animation(req);
        }
    }

    fn evaluate_scroll_animations_for_source(&mut self, source_id: &str) -> bool {
        let Some((is_horiz_only, sx, sy)) = self.nodes.get(source_id).map(|n| {
            (n.allows_scroll_x() && !n.allows_scroll_y(), n.scroll_left, n.scroll_top)
        }) else {
            return false;
        };
        let offset = if is_horiz_only { sx } else { sy };
        let updates: Vec<(String, String)> = self
            .scroll_animations
            .iter()
            .filter(|(_, anim)| anim.source_id == source_id)
            .map(|(target_id, anim)| {
                let span = anim.end_offset - anim.start_offset;
                let progress = if span > 1e-4 {
                    ((offset - anim.start_offset) / span).clamp(0.0, 1.0)
                } else {
                    1.0
                };
                (
                    target_id.clone(),
                    sample_view_animation_css(&anim.keyframes, progress),
                )
            })
            .collect();
        let mut any_changed = false;
        for (target_id, css) in updates {
            if self.apply_animated_css(&target_id, css) {
                any_changed = true;
            }
        }
        any_changed
    }

    pub fn apply_op(&mut self, op: &SkylineOp) {
        match op {
            SkylineOp::CreateElement {
                id,
                tag,
                styling_name,
            } => {
                let num_id = self.alloc_numeric_id(id);
                let node = ShadowNode::new_element(
                    id.clone(),
                    num_id,
                    tag.clone(),
                    styling_name.clone(),
                    false,
                );
                self.nodes.insert(id.clone(), node);
            }
            SkylineOp::CreateText { id, text } => {
                let num_id = self.alloc_numeric_id(id);
                let node = ShadowNode::new_text(id.clone(), num_id, text.clone());
                self.nodes.insert(id.clone(), node);
            }
            SkylineOp::CreateFragment { id } => {
                let num_id = self.alloc_numeric_id(id);
                let node = ShadowNode::new_fragment(id.clone(), num_id);
                self.nodes.insert(id.clone(), node);
            }
            SkylineOp::SetRoot { id } => {
                self.root_id = Some(id.clone());
            }
            SkylineOp::AppendChild { parent, child } => {
                self.insert_child_internal(parent, child, None);
            }
            SkylineOp::InsertBefore {
                parent,
                child,
                before,
            } => {
                self.insert_child_internal(parent, child, before.as_deref());
            }
            SkylineOp::RemoveChild { parent, child } => {
                self.remove_child_internal(parent, child);
            }
            SkylineOp::ReplaceChild {
                parent,
                child,
                old_child,
            } => {
                self.insert_child_internal(parent, child, Some(old_child.as_str()));
                self.remove_child_internal(parent, old_child);
            }
            SkylineOp::SpliceChildren {
                parent,
                before,
                delete_count,
                children,
            } => {
                self.splice_children_internal(parent, before.as_deref(), *delete_count, children);
            }
            SkylineOp::Release { id } => {
                if let Some(parent_id) = self.nodes.get(id).and_then(|n| n.parent.clone()) {
                    self.remove_child_internal(&parent_id, id);
                }
                let pseudos: Vec<String> = self
                    .nodes
                    .get(id)
                    .map(|n| {
                        [n.pseudo_before_id.clone(), n.pseudo_after_id.clone()]
                            .into_iter()
                            .flatten()
                            .collect()
                    })
                    .unwrap_or_default();
                for pid in pseudos {
                    self.nodes.remove(&pid);
                    if let Some(num) = self.str_to_num.remove(&pid) {
                        self.num_to_str.remove(&num);
                    }
                }
                if let Some(node) = self.nodes.remove(id) {
                    for child_id in node.children {
                        if let Some(child) = self.nodes.get_mut(&child_id) {
                            child.parent = None;
                        }
                    }
                }
                if let Some(num) = self.str_to_num.remove(id) {
                    self.num_to_str.remove(&num);
                }
                if self.root_id.as_deref() == Some(id.as_str()) {
                    self.root_id = None;
                }
            }
            SkylineOp::SetId { id, value } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    node.dom_id = value.clone();
                }
            }
            SkylineOp::SetStyleScope {
                id,
                style_scope,
                extra_style_scope,
                host_style_scope,
            } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    node.style_scope = NonZeroUsize::new(*style_scope);
                    node.extra_style_scope = extra_style_scope.and_then(NonZeroUsize::new);
                    node.host_style_scope = host_style_scope.and_then(NonZeroUsize::new);
                }
            }
            SkylineOp::AddClass { id, value, scope } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    let scoped = ScopedClass {
                        name: value.clone(),
                        scope: scope.and_then(NonZeroUsize::new),
                    };
                    if !node.classes.contains(&scoped) {
                        node.classes.push(scoped);
                    }
                }
            }
            SkylineOp::RemoveClass { id, value, scope } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    let target_scope = scope.and_then(NonZeroUsize::new);
                    node.classes
                        .retain(|c| !(c.name == *value && c.scope == target_scope));
                }
            }
            SkylineOp::SetStyle { id, value } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    node.inline_style_raw = value.clone();
                    node.inline_styles = parse_style_declarations(value);
                }
            }
            SkylineOp::SetAnimatedStyle { id, value } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    node.animated_style_raw = value.clone();
                    node.animated_styles = parse_style_declarations(value);
                }
            }
            SkylineOp::ClearAnimatedStyle { id, properties } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    if properties.is_empty() {
                        node.animated_style_raw.clear();
                        node.animated_styles.clear();
                    } else {
                        // Filter out cleared CSS declarations from animated_style_raw and re-parse.
                        let cleared: Vec<String> = properties
                            .iter()
                            .map(|p| camel_to_kebab(p))
                            .collect();
                        let remaining: Vec<&str> = node
                            .animated_style_raw
                            .split(';')
                            .filter(|decl| {
                                let name = decl
                                    .split(':')
                                    .next()
                                    .map(|s| s.trim().to_ascii_lowercase())
                                    .unwrap_or_default();
                                !name.is_empty() && !cleared.iter().any(|c| c == &name)
                            })
                            .collect();
                        node.animated_style_raw = remaining.join(";");
                        node.animated_styles = parse_style_declarations(&node.animated_style_raw);
                    }
                }
            }
            SkylineOp::SetAttribute { id, name, value } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    match name.as_str() {
                        "hidden" => {
                            node.hidden = is_truthy_attr(value);
                        }
                        "hover-class" | "hoverClass" => {
                            node.hover_classes = value
                                .as_str()
                                .map(|s| {
                                    if s.trim() == "none" {
                                        Vec::new()
                                    } else {
                                        s.split_whitespace().map(|x| x.to_string()).collect()
                                    }
                                })
                                .unwrap_or_default();
                        }
                        "scroll-top" | "scrollTop" => {
                            if let Some(px) = parse_scroll_attr_px(value, self.viewport.width) {
                                node.pending_scroll_top = Some(px);
                            }
                        }
                        "scroll-left" | "scrollLeft" => {
                            if let Some(px) = parse_scroll_attr_px(value, self.viewport.width) {
                                node.pending_scroll_left = Some(px);
                            }
                        }
                        "scroll-into-view" | "scrollIntoView" => {
                            if let Some(target) = value.as_str() {
                                if !target.trim().is_empty() {
                                    node.pending_scroll_into_view = Some(target.trim().to_string());
                                }
                            }
                        }
                        "refresher-triggered" | "refresherTriggered" => {
                            node.refresher_triggered_seq =
                                node.refresher_triggered_seq.wrapping_add(1);
                        }
                        "current" if node.tag == "swiper" => {
                            let next = value
                                .as_u64()
                                .or_else(|| value.as_i64().map(|v| v.max(0) as u64))
                                .or_else(|| value.as_str().and_then(|s| s.trim().parse::<u64>().ok()))
                                .unwrap_or(0) as u32;
                            node.swiper_current = next;
                            node.swiper_current_seq = node.swiper_current_seq.wrapping_add(1);
                        }
                        "focus" => {}
                        _ => {}
                    }
                    let focus_change = if name == "focus"
                        && (node.tag == "input" || node.tag == "textarea")
                    {
                        if is_truthy_attr(value) {
                            Some(Some(id.clone()))
                        } else if self.focused_input_id.as_deref() == Some(id.as_str()) {
                            Some(None)
                        } else {
                            None
                        }
                    } else {
                        None
                    };
                    node.attributes.insert(name.clone(), value.clone());
                    if let Some(next_focus) = focus_change {
                        self.focused_input_id = next_focus;
                    }
                }
            }
            SkylineOp::RemoveAttribute { id, name } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    if name == "hidden" {
                        node.hidden = false;
                    } else if name == "hover-class" || name == "hoverClass" {
                        node.hover_classes.clear();
                        node.hover_active = false;
                    }
                    node.attributes.remove(name);
                }
            }
            SkylineOp::SetText { id, text } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    node.text = text.clone();
                    if let Some(forest) = &node.forest {
                        unsafe {
                            forest.as_ref().mark_dirty_propagate();
                        }
                    }
                }
            }
            SkylineOp::SetDataset { id, name, value } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    node.dataset.insert(name.clone(), value.clone());
                }
            }
            SkylineOp::SetListenerStats { .. } => {
                // Recorded for event default-prevention parity if needed later.
            }
        }
    }

    /// Toggle Skyline `<view hover-class="...">` state directly in the ShadowTree.
    pub fn set_hover_active(&mut self, id: &str, active: bool) -> bool {
        if let Some(node) = self.nodes.get_mut(id) {
            if !node.hover_classes.is_empty() && node.hover_active != active {
                node.hover_active = active;
                self.mark_dirty();
                return true;
            }
        }
        false
    }

    /// Read a `<view>` node's hover configuration (`hover-class`, `hover-start-time`, `hover-stay-time`, `hover-stop-propagation`).
    pub fn hover_config(&self, id: &str) -> Option<(Vec<String>, u64, u64, bool)> {
        let node = self.nodes.get(id)?;
        if node.hover_classes.is_empty() {
            return None;
        }
        let start_ms = attr_u64(&node.attributes, &["hover-start-time", "hoverStartTime"], 50);
        let stay_ms = attr_u64(&node.attributes, &["hover-stay-time", "hoverStayTime"], 400);
        let stop = node
            .attributes
            .get("hover-stop-propagation")
            .or_else(|| node.attributes.get("hoverStopPropagation"))
            .map(is_truthy_attr)
            .unwrap_or(false);
        Some((node.hover_classes.clone(), start_ms, stay_ms, stop))
    }

    /// Update decoded intrinsic dimensions for an `<image>` node (used by `mode`, `widthFix`, `heightFix`).
    pub fn set_image_metrics(&mut self, id: &str, natural_width: f32, natural_height: f32) -> bool {
        let Some(node) = self.nodes.get_mut(id) else {
            return false;
        };
        if (node.natural_width - natural_width).abs() < 0.01
            && (node.natural_height - natural_height).abs() < 0.01
        {
            return false;
        }
        node.natural_width = natural_width.max(0.0);
        node.natural_height = natural_height.max(0.0);
        if let Some(forest) = &node.forest {
            unsafe {
                forest.as_ref().mark_self_dirty();
            }
        }
        self.dirty = true;
        true
    }

    /// Scroll a `<scroll-view>` node by `(delta_x, delta_y)` in CSS pixels.
    pub fn scroll_node_by(
        &mut self,
        id: &str,
        delta_x: f32,
        delta_y: f32,
    ) -> Option<ScrollChangeEvent> {
        self.ensure_layout();
        let (allow_x, allow_y, cur_x, cur_y) = {
            let node = self.nodes.get(id)?;
            (node.allows_scroll_x(), node.allows_scroll_y(), node.scroll_left, node.scroll_top)
        };
        if !allow_x && !allow_y {
            return None;
        }
        let next_x = if allow_x { Some(cur_x + delta_x) } else { None };
        let next_y = if allow_y { Some(cur_y + delta_y) } else { None };
        self.scroll_node_to(id, next_x, next_y)
    }

    /// Scroll a `<scroll-view>` node to explicit offsets `(scroll_left, scroll_top)`.
    pub fn scroll_node_to(
        &mut self,
        id: &str,
        scroll_left: Option<f32>,
        scroll_top: Option<f32>,
    ) -> Option<ScrollChangeEvent> {
        self.ensure_layout();
        let node = self.nodes.get_mut(id)?;
        if node.tag != "scroll-view" {
            return None;
        }
        let max_x = (node.content_width - node.width).max(0.0);
        let max_y = (node.content_height - node.height).max(0.0);
        let old_x = node.scroll_left;
        let old_y = node.scroll_top;
        let new_x = scroll_left.unwrap_or(old_x).clamp(0.0, max_x);
        let new_y = scroll_top.unwrap_or(old_y).clamp(0.0, max_y);
        // WeChat / WebView spec: deltaX = previousLeft - scrollLeft, deltaY = previousTop - scrollTop.
        let delta_x = old_x - new_x;
        let delta_y = old_y - new_y;
        if delta_x.abs() < 0.01 && delta_y.abs() < 0.01 {
            return None;
        }
        node.scroll_left = new_x;
        node.scroll_top = new_y;
        let upper_threshold = attr_f32(&node.attributes, &["upper-threshold", "upperThreshold"]).unwrap_or(50.0);
        let lower_threshold = attr_f32(&node.attributes, &["lower-threshold", "lowerThreshold"]).unwrap_or(50.0);
        let near_upper_y = node.allows_scroll_y() && new_y <= upper_threshold;
        let near_upper_x = node.allows_scroll_x() && new_x <= upper_threshold;
        let near_lower_y = node.allows_scroll_y() && max_y > 0.0 && (max_y - new_y) <= lower_threshold;
        let near_lower_x = node.allows_scroll_x() && max_x > 0.0 && (max_x - new_x) <= lower_threshold;
        let near_upper = near_upper_y || near_upper_x;
        let near_lower = near_lower_y || near_lower_x;
        // Moving toward upper means scrollTop/scrollLeft decreased -> delta_y > 0 or delta_x > 0.
        let hit_upper_y = near_upper_y && !node.at_upper && delta_y > 0.0;
        let hit_upper_x = near_upper_x && !node.at_upper && delta_x > 0.0;
        let hit_lower_y = near_lower_y && !node.at_lower && delta_y < 0.0;
        let hit_lower_x = near_lower_x && !node.at_lower && delta_x < 0.0;
        let hit_upper = hit_upper_y || hit_upper_x;
        let hit_lower = hit_lower_y || hit_lower_x;
        let upper_direction = if hit_upper_x && !hit_upper_y {
            "left"
        } else {
            "top"
        }
        .to_string();
        let lower_direction = if hit_lower_x && !hit_lower_y {
            "right"
        } else {
            "bottom"
        }
        .to_string();
        node.at_upper = near_upper;
        node.at_lower = near_lower;
        let scroll_width = node.content_width.max(node.width);
        let scroll_height = node.content_height.max(node.height);
        // Scrolling does not change styles or layout: only the paint snapshot needs
        // to re-collect scroll offsets/sticky positions before the next frame.
        self.paint_dirty = true;
        if !self.scroll_animations.is_empty() {
            self.evaluate_scroll_animations_for_source(id);
        }
        Some(ScrollChangeEvent {
            id: id.to_string(),
            scroll_left: new_x,
            scroll_top: new_y,
            scroll_width,
            scroll_height,
            delta_x,
            delta_y,
            hit_upper,
            hit_lower,
            upper_direction,
            lower_direction,
        })
    }

    /// Find the innermost `<scroll-view>` at viewport `(x, y)` that accepts scrolling along the given axes.
    pub fn find_scrollable_at(
        &mut self,
        viewport_x: f32,
        viewport_y: f32,
        allow_x: bool,
        allow_y: bool,
    ) -> Option<String> {
        let hit = self.hit_test(viewport_x, viewport_y)?;
        for id in hit.path {
            if let Some(node) = self.nodes.get(&id) {
                if node.tag == "scroll-view"
                    && ((allow_x && node.allows_scroll_x() && node.content_width > node.width + 0.5)
                        || (allow_y && node.allows_scroll_y() && node.content_height > node.height + 0.5))
                {
                    return Some(id);
                }
            }
        }
        None
    }

    /// Track which `<input>` / `<textarea>` currently holds host focus.
    pub fn set_input_focused(&mut self, id: Option<&str>) {
        let next = id.map(|s| s.to_string());
        if self.focused_input_id != next {
            self.focused_input_id = next;
            self.dirty = true;
        }
    }

    /// Sync native `<swiper>` current slide index after a user swipe / autoplay tick in Flutter.
    pub fn set_swiper_current_by_numeric_id(&mut self, node_id: NodeId, current: u32) -> bool {
        let Some(str_id) = self.num_to_str.get(&node_id).cloned() else {
            return false;
        };
        let Some(node) = self.nodes.get_mut(&str_id) else {
            return false;
        };
        if node.tag != "swiper" || node.swiper_current == current {
            return false;
        }
        node.swiper_current = current;
        self.paint_dirty = true;
        true
    }

    /// Sync a live value typed into a host `<input>` / `<textarea>` directly onto the ShadowNode.
    pub fn set_input_value(&mut self, id: &str, value: &str) -> bool {
        let Some(node) = self.nodes.get_mut(id) else {
            return false;
        };
        if node.tag != "input" && node.tag != "textarea" {
            return false;
        }
        let current = attr_string(&node.attributes, &["value"]).unwrap_or_default();
        if current == value {
            return false;
        }
        node.attributes
            .insert("value".to_string(), Value::String(value.to_string()));
        self.dirty = true;
        true
    }

    /// Bind or clear a native `FlutterTexture` handle on a Skyline node (e.g. `<canvas>`, `<video>`).
    /// Accepts either internal node id, DOM id (`#foo` or `foo`), or `canvas-id` attribute.
    pub fn set_texture_id(&mut self, id: &str, texture_id: Option<i64>) -> bool {
        let target_key = if self.nodes.contains_key(id) {
            Some(id.to_string())
        } else {
            let trimmed = id.strip_prefix('#').unwrap_or(id);
            self.nodes
                .iter()
                .find(|(_, n)| {
                    (!n.dom_id.is_empty() && n.dom_id == trimmed)
                        || attr_string(&n.attributes, &["canvas-id", "canvasId"])
                            .as_deref()
                            == Some(trimmed)
                })
                .map(|(k, _)| k.clone())
        };
        let Some(key) = target_key else {
            return false;
        };
        let Some(node) = self.nodes.get_mut(&key) else {
            return false;
        };
        if node.texture_id == texture_id {
            return false;
        }
        node.texture_id = texture_id;
        self.dirty = true;
        true
    }

    fn detach_from_parent(&mut self, child_id: &str) {
        if let Some(old_parent_id) = self.nodes.get(child_id).and_then(|n| n.parent.clone()) {
            self.remove_child_internal(&old_parent_id, child_id);
        }
    }

    fn insert_child_internal(&mut self, parent_id: &str, child_id: &str, before: Option<&str>) {
        if !self.nodes.contains_key(parent_id) || !self.nodes.contains_key(child_id) {
            return;
        }
        let is_fragment = self
            .nodes
            .get(child_id)
            .map(|n| n.kind == ShadowNodeKind::Fragment)
            .unwrap_or(false);

        if is_fragment {
            // Move all children out of the fragment into parent before `before`.
            let moving = self
                .nodes
                .get_mut(child_id)
                .map(|n| std::mem::take(&mut n.children))
                .unwrap_or_default();
            for item_id in moving {
                if let Some(item) = self.nodes.get_mut(&item_id) {
                    item.parent = None;
                }
                self.insert_child_internal(parent_id, &item_id, before);
            }
            return;
        }

        self.detach_from_parent(child_id);
        let child_ptr = self
            .nodes
            .get(child_id)
            .and_then(|n| n.forest.as_ref().map(ForestHandle::ptr));
        let before_ptr = before
            .and_then(|bid| self.nodes.get(bid))
            .and_then(|n| n.forest.as_ref().map(ForestHandle::ptr));

        if let Some(parent) = self.nodes.get_mut(parent_id) {
            let insert_at = before
                .and_then(|bid| parent.children.iter().position(|c| c == bid))
                .unwrap_or(parent.children.len());
            parent.children.insert(insert_at, child_id.to_string());

            if let (Some(parent_forest), Some(cptr)) = (&parent.forest, child_ptr) {
                unsafe {
                    if let Some(bptr) = before_ptr {
                        parent_forest.as_ref().insert_child_before(cptr, bptr);
                    } else {
                        parent_forest.as_ref().append_child(cptr);
                    }
                }
            }
        }
        if let Some(child) = self.nodes.get_mut(child_id) {
            child.parent = Some(parent_id.to_string());
        }
    }

    fn remove_child_internal(&mut self, parent_id: &str, child_id: &str) {
        let child_ptr = self
            .nodes
            .get(child_id)
            .and_then(|n| n.forest.as_ref().map(ForestHandle::ptr));
        if let Some(parent) = self.nodes.get_mut(parent_id) {
            parent.children.retain(|c| c != child_id);
            if let (Some(parent_forest), Some(cptr)) = (&parent.forest, child_ptr) {
                unsafe {
                    parent_forest.as_ref().remove_child(cptr);
                }
            }
        }
        if let Some(child) = self.nodes.get_mut(child_id) {
            if child.parent.as_deref() == Some(parent_id) {
                child.parent = None;
            }
        }
    }

    fn splice_children_internal(
        &mut self,
        parent_id: &str,
        before: Option<&str>,
        delete_count: usize,
        children: &[String],
    ) {
        if !self.nodes.contains_key(parent_id) {
            return;
        }
        if delete_count > 0 {
            let to_remove: Vec<String> = self
                .nodes
                .get(parent_id)
                .map(|parent| {
                    let start = before
                        .and_then(|bid| parent.children.iter().position(|c| c == bid))
                        .unwrap_or(0);
                    let end = (start + delete_count).min(parent.children.len());
                    parent.children[start..end].to_vec()
                })
                .unwrap_or_default();
            for removed_id in to_remove {
                self.remove_child_internal(parent_id, &removed_id);
            }
        }
        // Re-check whether `before` is still in `parent.children` (it may have been removed if delete_count > 0).
        let anchor = before.and_then(|bid| {
            let exists = self
                .nodes
                .get(parent_id)
                .map(|p| p.children.iter().any(|c| c == bid))
                .unwrap_or(false);
            if exists {
                Some(bid)
            } else {
                None
            }
        });
        for child_id in children {
            self.insert_child_internal(parent_id, child_id, anchor);
        }
    }

    /// Recompute CSS styles, `::before`/`::after` pseudo-elements, and `float-pigment-forest`
    /// style properties without locking in layout yet.
    pub fn ensure_styles(&mut self) {
        if !self.styles_dirty {
            return;
        }
        let Some(root_id) = self.root_id.clone() else {
            self.last_hit_tree = None;
            self.styles_dirty = false;
            self.dirty = false;
            self.paint_dirty = false;
            return;
        };
        if !self.nodes.contains_key(&root_id) {
            self.last_hit_tree = None;
            self.styles_dirty = false;
            self.dirty = false;
            self.paint_dirty = false;
            return;
        }
        let mut ancestor_stack = Vec::new();
        self.recalc_style_recursive(&root_id, &mut ancestor_stack, None, false, None);
        self.styles_dirty = false;
    }

    /// Compute styles and emit a compact incremental binary `RenderOp` v1 batch for Dart.
    /// Returns an empty `Vec<u8>` when nothing changed since the previous commit.
    pub fn commit_render_ops(&mut self) -> Vec<u8> {
        self.ensure_styles();
        let force_layout = self.dirty;
        let has_pending_programmatic_scroll = self.nodes.values().any(|n| {
            n.tag == "scroll-view"
                && (n.pending_scroll_top.is_some()
                    || n.pending_scroll_left.is_some()
                    || n.pending_scroll_into_view.is_some())
        });
        if has_pending_programmatic_scroll {
            self.ensure_layout();
        }
        let Some(root_str) = self.root_id.clone() else {
            return self.commit_tracker.diff_and_encode(None, HashMap::new(), force_layout);
        };
        if !self.nodes.contains_key(&root_str) {
            return self.commit_tracker.diff_and_encode(None, HashMap::new(), force_layout);
        }
        let root_num = self.nodes[&root_str].numeric_id;
        let mut materialized = HashMap::new();
        let mut hoisted_fixed = Vec::new();
        self.materialize_subtree(
            &root_str,
            false,
            false,
            true,
            false,
            &mut hoisted_fixed,
            &mut materialized,
        );
        if !hoisted_fixed.is_empty() {
            if let Some(root_mat) = materialized.get_mut(&root_num) {
                root_mat.children.extend(hoisted_fixed);
            }
        }
        self.update_implicit_transitions();
        self.commit_tracker
            .diff_and_encode(Some(root_num), materialized, force_layout)
    }

    fn update_implicit_transitions(&mut self) {
        let now = self.last_tick_us;
        for (id, node) in &self.nodes {
            if let Some((prop, dur_ms, curve)) = parse_transition_spec(&node.inline_style_raw) {
                let cur_op = node.visual.opacity;
                let cur_bg = node.visual.background_color;
                if let Some(&(prev_op, prev_bg)) = self.last_visual_state.get(id) {
                    let list = self.transitions.entry(id.clone()).or_default();
                    if (prop == "all" || prop == "opacity") && (prev_op - cur_op).abs() > 0.005 {
                        list.retain(|t| t.property != "opacity");
                        list.push(ActiveTransition {
                            property: "opacity".into(),
                            start_us: now,
                            duration_ms: dur_ms,
                            curve,
                            from_opacity: Some(prev_op),
                            to_opacity: Some(cur_op),
                            from_color: None,
                            to_color: None,
                        });
                    }
                    if (prop == "all" || prop == "background-color") && prev_bg != cur_bg {
                        list.retain(|t| t.property != "background-color");
                        list.push(ActiveTransition {
                            property: "background-color".into(),
                            start_us: now,
                            duration_ms: dur_ms,
                            curve,
                            from_opacity: None,
                            to_opacity: None,
                            from_color: Some(prev_bg),
                            to_color: Some(cur_bg),
                        });
                    }
                }
            }
            self.last_visual_state
                .insert(id.clone(), (node.visual.opacity, node.visual.background_color));
        }
    }
    /// Advance active CSS `@keyframes` animations at VSync `now_us` and emit fast-path
    /// `SetOpacity` / `SetTransform` / `SetBackgroundColor` `RenderOp` bytes.
    pub fn tick_animations(&mut self, now_us: u64) -> (Option<Vec<u8>>, bool) {
        self.ensure_styles();
        self.last_tick_us = now_us;
        let mut enc = RenderOpEncoder::new();
        let mut any_running = false;

        let animated_ids: Vec<String> = self
            .nodes
            .values()
            .filter(|n| n.visual.animation.is_some())
            .map(|n| n.id.clone())
            .collect();

        for id in animated_ids {
            let (num_id, spec, base_props, box_w, box_h, origin, start_us) = {
                let Some(node) = self.nodes.get_mut(&id) else {
                    continue;
                };
                let Some(spec) = node.visual.animation.clone() else {
                    continue;
                };
                let key = format!("{}:{}", spec.name, spec.duration_ms);
                if node.anim_key.as_deref() != Some(key.as_str())
                    || node.anim_start_us.is_some_and(|s| now_us < s)
                {
                    node.anim_key = Some(key);
                    node.anim_start_us = Some(now_us);
                }
                let start = *node.anim_start_us.get_or_insert(now_us);
                (
                    node.numeric_id,
                    spec,
                    node.computed_props.clone(),
                    node.width.max(1.0),
                    node.height.max(1.0),
                    node.visual.transform_origin,
                    start,
                )
            };

            let Some(kf) = self
                .style_engine
                .search_keyframes(spec.scope, &spec.name, &self.viewport)
            else {
                continue;
            };
            let elapsed_ms = now_us.saturating_sub(start_us) as f32 / 1000.0;
            let sample = sample_keyframe_animation(
                &spec,
                &kf,
                elapsed_ms,
                base_props.as_ref(),
                &self.viewport,
            );
            if sample.still_running {
                any_running = true;
            }
            if let Some(op) = sample.opacity {
                enc.push(&RenderOp::SetOpacity {
                    node_id: num_id,
                    opacity: op,
                });
            }
            if let Some(ops) = sample.transforms {
                let mat = compute_element_transform_matrix(0.0, 0.0, box_w, box_h, &ops, origin)
                    .unwrap_or([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
                enc.push(&RenderOp::SetTransform {
                    node_id: num_id,
                    matrix: mat,
                });
            }
            if let Some(color) = sample.background_color {
                enc.push(&RenderOp::SetBackgroundColor {
                    node_id: num_id,
                    color,
                });
            }
        }

        let mut finished_transitions: Vec<String> = Vec::new();
        for (str_id, list) in &mut self.transitions {
            let Some(&node_id) = self.str_to_num.get(str_id) else {
                finished_transitions.push(str_id.clone());
                continue;
            };
            list.retain_mut(|tr| {
                if now_us < tr.start_us {
                    tr.start_us = now_us;
                }
                let mut done = true;
                if let Some((op, op_done)) = tr.sample_opacity(now_us) {
                    enc.push(&RenderOp::SetOpacity {
                        node_id,
                        opacity: op,
                    });
                    done &= op_done;
                }
                if let Some((col, col_done)) = tr.sample_color(now_us) {
                    enc.push(&RenderOp::SetBackgroundColor {
                        node_id,
                        color: col,
                    });
                    done &= col_done;
                }
                if !done {
                    any_running = true;
                }
                !done
            });
            if list.is_empty() {
                finished_transitions.push(str_id.clone());
            }
        }
        for key in finished_transitions {
            self.transitions.remove(&key);
        }

        if !self.timed_view_animations.is_empty() {
            let mut updates: Vec<(String, String)> = Vec::new();
            let mut finished_view_anims: Vec<String> = Vec::new();
            for (target_id, anim) in &mut self.timed_view_animations {
                if anim.start_us == 0 || now_us < anim.start_us {
                    anim.start_us = now_us;
                }
                let elapsed_ms = (now_us.saturating_sub(anim.start_us) as f32) / 1000.0;
                if elapsed_ms < anim.delay_ms {
                    any_running = true;
                    continue;
                }
                let t = ((elapsed_ms - anim.delay_ms) / anim.duration_ms.max(1.0)).clamp(0.0, 1.0);
                if t >= 1.0 {
                    let final_css = if anim.fill_forwards {
                        sample_view_animation_css(&anim.keyframes, 1.0)
                    } else {
                        String::new()
                    };
                    updates.push((target_id.clone(), final_css));
                    finished_view_anims.push(target_id.clone());
                } else {
                    updates.push((target_id.clone(), sample_view_animation_css(&anim.keyframes, t)));
                    any_running = true;
                }
            }
            for key in finished_view_anims {
                self.timed_view_animations.remove(&key);
            }
            for (target_id, css) in updates {
                self.apply_animated_css(&target_id, css);
            }
        }

        let bytes = if enc.is_empty() {
            None
        } else {
            Some(enc.finish())
        };
        (bytes, any_running)
    }

    /// Execute `float-pigment-forest` layout for Flutter `RenderSkylineBox.performLayout`,
    /// calling `measure_node(node_id, max_width, max_height) -> (width, height)` synchronously
    /// on the UI thread for every measurable text node.
    pub fn calculate_layout_for_dart<F>(
        &mut self,
        avail_width: f32,
        avail_height: f32,
        measure_node: F,
    ) -> Vec<ComputedLayoutRect>
    where
        F: Fn(NodeId, Option<f32>, Option<f32>) -> (f32, f32) + 'static,
    {
        self.ensure_styles();
        let Some(root_id) = self.root_id.clone() else {
            return Vec::new();
        };
        if !self.nodes.contains_key(&root_id) {
            return Vec::new();
        }

        let shared_measurer = std::rc::Rc::new(measure_node);
        let mut dart_measured_nodes: Vec<(String, std::rc::Rc<std::cell::Cell<(f32, f32)>>)> =
            Vec::new();
        for (id, node) in &self.nodes {
            let is_text_leaf = node.kind == ShadowNodeKind::Text;
            let is_rich_root = node.kind == ShadowNodeKind::Element && node.tag == "text";
            if !(is_text_leaf || is_rich_root) {
                continue;
            }
            let Some(forest) = &node.forest else {
                continue;
            };
            let num_id = node.numeric_id;
            let max_lines = attr_u64(&node.attributes, &["max-lines", "maxLines"], 0);
            let line_height = node.visual.line_height;
            let m = std::rc::Rc::clone(&shared_measurer);
            let last_size = std::rc::Rc::new(std::cell::Cell::new((node.width, node.height)));
            let last_size_writer = std::rc::Rc::clone(&last_size);
            dart_measured_nodes.push((id.clone(), last_size));
            forest.as_ref().set_measure_func(Some(Box::new(
                move |_ptr,
                      max_w,
                      w_mode,
                      max_h,
                      h_mode,
                      _min_w,
                      _min_h,
                      _max_cw,
                      _max_ch| {
                    let limit_w = match w_mode {
                        MeasureMode::Undefined => None,
                        MeasureMode::Exactly | MeasureMode::AtMost => {
                            let w = max_w.to_f32();
                            if w.is_finite() && w >= 0.0 && w < 1e6 {
                                Some(w)
                            } else {
                                None
                            }
                        }
                    };
                    let limit_h = match h_mode {
                        MeasureMode::Undefined => None,
                        MeasureMode::Exactly | MeasureMode::AtMost => {
                            let h = max_h.to_f32();
                            if h.is_finite() && h >= 0.0 && h < 1e6 {
                                Some(h)
                            } else {
                                None
                            }
                        }
                    };
                    let (mw, mh) = m(num_id, limit_w, limit_h);
                    let clamped_h = if max_lines > 0 {
                        mh.min(line_height * (max_lines as f32))
                    } else {
                        mh
                    };
                    let final_w = match w_mode {
                        MeasureMode::Exactly => limit_w.unwrap_or(mw),
                        MeasureMode::AtMost => limit_w.map(|cap| mw.min(cap)).unwrap_or(mw),
                        MeasureMode::Undefined => mw,
                    };
                    let final_h = match h_mode {
                        MeasureMode::Exactly => limit_h.unwrap_or(clamped_h),
                        MeasureMode::AtMost => {
                            limit_h.map(|cap| clamped_h.min(cap)).unwrap_or(clamped_h)
                        }
                        MeasureMode::Undefined => clamped_h,
                    };
                    let out_w = final_w.max(0.0);
                    let out_h = final_h.max(0.0);
                    last_size_writer.set((out_w, out_h));
                    Size::new(Len::from_f32(out_w), Len::from_f32(out_h))
                },
            )));
            unsafe {
                forest.as_ref().mark_self_dirty();
            }
        }

        let vw = if avail_width.is_finite() && avail_width > 0.0 {
            avail_width
        } else {
            self.viewport.width.max(1.0)
        };
        let vh = if avail_height.is_finite() && avail_height > 0.0 {
            avail_height
        } else {
            self.viewport.height.max(1.0)
        };
        let avail_w_opt = if avail_width.is_finite() && avail_width >= 0.0 {
            OptionNum::some(Len::from_f32(avail_width))
        } else {
            OptionNum::none()
        };
        let avail_h_opt = if avail_height.is_finite() && avail_height >= 0.0 {
            OptionNum::some(Len::from_f32(avail_height))
        } else {
            OptionNum::none()
        };

        if let Some(root_ptr) = self
            .nodes
            .get(&root_id)
            .and_then(|n| n.forest.as_ref().map(ForestHandle::ptr))
        {
            unsafe {
                let root = &*root_ptr;
                root.mark_dirty_propagate_to_descendants();
                root.layout_with_containing_size(
                    OptionSize::new(avail_w_opt, avail_h_opt),
                    Size::new(Len::from_f32(vw), Len::from_f32(vh)),
                    OptionSize::new(
                        OptionNum::some(Len::from_f32(vw)),
                        OptionNum::some(Len::from_f32(vh)),
                    ),
                );
            }
        }

        // CRITICAL: Never leave Dart `isolateLocal` `measure_text` closures attached to
        // `ForestNode`s after returning from `calculate_layout_for_dart`. Host threads
        // (e.g. UIKit main thread during rapid taps -> `hit_test` -> `ensure_layout`)
        // may trigger `float-pigment-forest` layout outside the Dart isolate; calling a
        // Dart `isolateLocal` trampoline off-isolate crashes with `EXC_BAD_ACCESS` in
        // `Dart_HandleFromWeakPersistent`. Replace each node's measure func with a
        // pure-Rust closure returning the exact Dart-measured size cached above.
        for (id, last_size) in dart_measured_nodes {
            if let Some(forest) = self.nodes.get(&id).and_then(|n| n.forest.as_ref()) {
                let (cached_w, cached_h) = last_size.get();
                forest.as_ref().set_measure_func(Some(Box::new(
                    move |_ptr,
                          max_w,
                          w_mode,
                          max_h,
                          h_mode,
                          _min_w,
                          _min_h,
                          _max_cw,
                          _max_ch| {
                        let final_w = match w_mode {
                            MeasureMode::Exactly => {
                                let w = max_w.to_f32();
                                if w.is_finite() && w >= 0.0 && w < 1e6 { w } else { cached_w }
                            }
                            MeasureMode::AtMost => {
                                let w = max_w.to_f32();
                                if w.is_finite() && w >= 0.0 && w < 1e6 { cached_w.min(w) } else { cached_w }
                            }
                            MeasureMode::Undefined => cached_w,
                        };
                        let final_h = match h_mode {
                            MeasureMode::Exactly => {
                                let h = max_h.to_f32();
                                if h.is_finite() && h >= 0.0 && h < 1e6 { h } else { cached_h }
                            }
                            MeasureMode::AtMost => {
                                let h = max_h.to_f32();
                                if h.is_finite() && h >= 0.0 && h < 1e6 { cached_h.min(h) } else { cached_h }
                            }
                            MeasureMode::Undefined => cached_h,
                        };
                        Size::new(
                            Len::from_f32(final_w.max(0.0)),
                            Len::from_f32(final_h.max(0.0)),
                        )
                    },
                )));
            }
        }

        self.dirty = false;
        self.paint_dirty = false;
        let mut hoisted_fixed = Vec::new();
        let mut hit_tree = self.collect_layout_and_hit_tree(
            &root_id,
            0.0,
            0.0,
            Some((0.0, self.scroll_top)),
            true,
            false,
            false,
            &mut hoisted_fixed,
        );
        if let Some(root_hit) = hit_tree.as_mut() {
            root_hit.children.extend(hoisted_fixed);
        }
        self.last_hit_tree = hit_tree;

        let mut rects = Vec::new();
        self.collect_computed_rects(&root_id, &mut rects);
        rects
    }

    fn collect_computed_rects(&self, node_id: &str, out: &mut Vec<ComputedLayoutRect>) {
        let Some(node) = self.nodes.get(node_id) else {
            return;
        };
        if node.kind == ShadowNodeKind::Fragment {
            for child_id in &node.children {
                self.collect_computed_rects(child_id, out);
            }
            return;
        }
        out.push(ComputedLayoutRect {
            node_id: node.numeric_id,
            left: node.rel_x,
            top: node.rel_y,
            width: node.width,
            height: node.height,
        });
        if node.kind == ShadowNodeKind::Element && node.tag == "text" {
            return;
        }
        if let Some(before) = &node.pseudo_before_id {
            self.collect_computed_rects(before, out);
        }
        for child_id in &node.children {
            self.collect_computed_rects(child_id, out);
        }
        if let Some(after) = &node.pseudo_after_id {
            self.collect_computed_rects(after, out);
        }
    }

    /// Ensure styles and layout geometry are fresh for hit-testing / `SelectorQuery`.
    pub fn ensure_layout(&mut self) {
        if self.dirty {
            self.ensure_styles();
            let Some(root_id) = self.root_id.clone() else {
                self.last_hit_tree = None;
                self.dirty = false;
                self.paint_dirty = false;
                return;
            };
            if !self.nodes.contains_key(&root_id) {
                self.last_hit_tree = None;
                self.dirty = false;
                self.paint_dirty = false;
                return;
            }

            let vw = self.viewport.width.max(1.0);
            let vh = self.viewport.height.max(1.0);
            if let Some(root_ptr) = self
                .nodes
                .get(&root_id)
                .and_then(|n| n.forest.as_ref().map(ForestHandle::ptr))
            {
                unsafe {
                    let root = &*root_ptr;
                    root.mark_dirty_propagate_to_descendants();
                    root.layout_with_containing_size(
                        OptionSize::new(OptionNum::some(Len::from_f32(vw)), OptionNum::none()),
                        Size::new(Len::from_f32(vw), Len::from_f32(vh)),
                        OptionSize::new(
                            OptionNum::some(Len::from_f32(vw)),
                            OptionNum::some(Len::from_f32(vh)),
                        ),
                    );
                }
            }

            self.dirty = false;
            self.paint_dirty = true;
        }

        if !self.paint_dirty {
            return;
        }
        let Some(root_id) = self.root_id.clone() else {
            self.last_hit_tree = None;
            self.paint_dirty = false;
            return;
        };
        if !self.nodes.contains_key(&root_id) {
            self.last_hit_tree = None;
            self.paint_dirty = false;
            return;
        }

        let mut hoisted_fixed = Vec::new();
        let mut snapshot = self.collect_layout_and_hit_tree(
            &root_id,
            0.0,
            0.0,
            Some((0.0, self.scroll_top)),
            true,
            false,
            false,
            &mut hoisted_fixed,
        );
        if let Some(root_hit) = snapshot.as_mut() {
            root_hit.children.extend(hoisted_fixed);
        }
        self.last_hit_tree = snapshot;
        self.paint_dirty = false;
    }

    fn recalc_style_recursive(
        &mut self,
        node_id: &str,
        ancestors: &mut Vec<NodeQueryData>,
        parent_props: Option<&NodeProperties>,
        inside_rich_text: bool,
        grid_item_width_px: Option<f32>,
    ) {
        let parent_is_scroll_view = ancestors
            .last()
            .map(|parent| parent.tag_name == "scroll-view")
            .unwrap_or(false);
        let (
            kind,
            tag,
            query_data,
            inline_styles,
            animated_styles,
            text,
            children,
            nat_w,
            nat_h,
            image_mode,
            scroll_x,
            scroll_y,
            _grid_cols,
            grid_cross_gap,
            grid_main_gap,
        ) = {
            let Some(node) = self.nodes.get(node_id) else {
                return;
            };
            (
                node.kind,
                node.tag.clone(),
                node.to_query_data(),
                node.inline_styles.clone(),
                node.animated_styles.clone(),
                node.text.clone(),
                node.children.clone(),
                node.natural_width,
                node.natural_height,
                attr_string(&node.attributes, &["mode"]).unwrap_or_else(|| "scaleToFill".to_string()),
                node.allows_scroll_x(),
                node.allows_scroll_y(),
                attr_f32(&node.attributes, &["cross-axis-count", "crossAxisCount"])
                    .map(|v| v.max(1.0).round() as usize)
                    .unwrap_or(2),
                attr_f32(&node.attributes, &["cross-axis-gap", "crossAxisGap"]).unwrap_or(0.0),
                attr_f32(&node.attributes, &["main-axis-gap", "mainAxisGap"]).unwrap_or(0.0),
            )
        };

        // Skyline `<scroll-view>` custom refresher slots are not part of normal flow:
        // they only appear while pulling. WeChat hides the slot at rest.
        let is_scroll_view_refresher_slot = parent_is_scroll_view
            && query_data.attributes.get("slot").map(|v| v.as_str()) == Some("refresher");
        let is_text = kind == ShadowNodeKind::Text;
        let is_rich_text_root = !is_text && tag == "text" && !inside_rich_text;
        let (props, anim_scope) = if is_text {
            // Text nodes inherit typography from their parent element.
            (NodeProperties::new(parent_props), None)
        } else {
            ancestors.push(query_data);
            self.style_engine.compute_node_properties_with_animation_scope(
                ancestors,
                parent_props,
                &inline_styles,
                &animated_styles,
                &self.viewport,
            )
        };

        let mut visual = resolve_visual_style(&props, &self.viewport);
        if !is_text
            && ancestors
                .last()
                .and_then(|q| q.attributes.get("data-portal-content"))
                .map(|v| v.as_str())
                == Some("1")
        {
            // Match WeChat 3.17.5 `__wx_portal-content` + `__wx_portal-content-events-auto`:
            // the full-viewport portal container itself passes hits through to the page below,
            // while its children inherit `pointer-events: auto` normally unless author CSS
            // explicitly sets `pointer-events: none`.
            visual.pointer_events = PointerEvents::None;
        }
        if let Some(spec) = ResolvedAnimationSpec::from_properties(&props, anim_scope) {
            visual.animation = Some(spec);
        }
        let rendered_text = if is_text {
            collapse_text_for_whitespace(&text, props.white_space())
        } else {
            text
        };
        if let Some(node) = self.nodes.get_mut(node_id) {
            if let Some(forest) = &node.forest {
                unsafe {
                    if inside_rich_text {
                        // Inline runs inside a `<text>` root are measured & painted as one paragraph.
                        forest.as_ref().set_display(LayoutDisplay::None);
                    } else {
                        apply_layout_style(forest.as_ref(), &props, &self.viewport, is_text);
                        if is_scroll_view_refresher_slot {
                            // Keep custom refresher slot out of normal flow so it does not push
                            // normal scroll content down, while still laying out at its true size
                            // for Flutter to reveal during pull-to-refresh.
                            forest.as_ref().set_position(LayoutPosition::Absolute);
                            forest
                                .as_ref()
                                .set_top(float_pigment_layout::DefLength::Points(Len::from_f32(0.0)));
                            forest
                                .as_ref()
                                .set_left(float_pigment_layout::DefLength::Points(Len::from_f32(0.0)));
                        }
                        if parent_is_scroll_view && !is_text && !is_scroll_view_refresher_slot {
                            // WeChat Skyline keeps scroll-view children at their natural size
                            // along the scroll axis (default `flex-shrink: 0`), so overflowing
                            // content scrolls instead of being squashed to the viewport.
                            forest.as_ref().set_flex_shrink(0.0);
                        }
                        if tag == "scroll-view" {
                            if scroll_x && !scroll_y {
                                forest.as_ref().set_overflow_x(LayoutOverflow::Scroll);
                                if matches!(props.flex_direction(), FlexDirection::Column) {
                                    forest.as_ref().set_flex_direction(FlexDirection::Row);
                                }
                            } else if scroll_y {
                                forest.as_ref().set_overflow_y(LayoutOverflow::Scroll);
                            }
                        } else if tag == "grid-view" {
                            forest
                                .as_ref()
                                .set_flex_direction(float_pigment_css::typing::FlexDirection::Row);
                            forest
                                .as_ref()
                                .set_flex_wrap(float_pigment_css::typing::FlexWrap::Wrap);
                            if grid_cross_gap > 0.0 {
                                forest
                                    .as_ref()
                                    .set_column_gap(float_pigment_layout::DefLength::Points(
                                        Len::from_f32(grid_cross_gap),
                                    ));
                            }
                            if grid_main_gap > 0.0 {
                                forest
                                    .as_ref()
                                    .set_row_gap(float_pigment_layout::DefLength::Points(
                                        Len::from_f32(grid_main_gap),
                                    ));
                            }
                        }
                        if let Some(col_w) = grid_item_width_px {
                            forest.as_ref().set_width(float_pigment_layout::DefLength::Points(
                                Len::from_f32(col_w.max(0.0)),
                            ));
                        }
                    }
                }
                if is_text && !inside_rich_text {
                    let measurer = Arc::clone(&self.text_measurer);
                    let font_size = visual.font_size;
                    let font_weight = visual.font_weight.clone();
                    let font_style = visual.font_style.clone();
                    let font_family = visual.font_family.clone();
                    let line_height = visual.line_height;
                    let nowrap = visual.nowrap;
                    let text_clone = rendered_text;
                    forest.as_ref().set_measure_func(Some(Box::new(
                        move |_ptr,
                              max_width,
                              width_mode,
                              _max_height,
                              _height_mode,
                              _min_w,
                              _min_h,
                              _max_content_w,
                              _max_content_h| {
                            let limit = match width_mode {
                                MeasureMode::Undefined => None,
                                MeasureMode::Exactly | MeasureMode::AtMost => {
                                    let w = max_width.to_f32();
                                    if w.is_finite() && w > 0.0 && w < 1e6 {
                                        Some(w)
                                    } else {
                                        None
                                    }
                                }
                            };
                            let req = TextMeasureRequest {
                                text: text_clone.clone(),
                                font_size,
                                font_weight: font_weight.clone(),
                                font_style: font_style.clone(),
                                font_family: font_family.clone(),
                                line_height,
                                max_width: limit,
                                nowrap,
                            };
                            let measured = measurer(&req);
                            let final_w = match width_mode {
                                MeasureMode::Exactly => limit.unwrap_or(measured.width),
                                MeasureMode::AtMost => limit
                                    .map(|cap| measured.width.min(cap))
                                    .unwrap_or(measured.width),
                                MeasureMode::Undefined => measured.width,
                            };
                            Size::new(Len::from_f32(final_w.max(0.0)), Len::from_f32(measured.height.max(0.0)))
                        },
                    )));
                    unsafe {
                        forest.as_ref().mark_self_dirty();
                    }
                } else if tag == "image" && !inside_rich_text {
                    let mode_clone = image_mode.clone();
                    forest.as_ref().set_measure_func(Some(Box::new(
                        move |_ptr,
                              max_width,
                              width_mode,
                              max_height,
                              height_mode,
                              _min_w,
                              _min_h,
                              _max_content_w,
                              _max_content_h| {
                            let default_w = 320.0_f32;
                            let default_h = 240.0_f32;
                            let (w, h) = if mode_clone == "widthFix" && nat_w > 0.0 && nat_h > 0.0 {
                                let target_w = match width_mode {
                                    MeasureMode::Exactly | MeasureMode::AtMost => {
                                        let mw = max_width.to_f32();
                                        if mw.is_finite() && mw > 0.0 && mw < 1e6 { mw } else { nat_w }
                                    }
                                    MeasureMode::Undefined => nat_w,
                                };
                                (target_w, target_w * (nat_h / nat_w))
                            } else if mode_clone == "heightFix" && nat_w > 0.0 && nat_h > 0.0 {
                                let target_h = match height_mode {
                                    MeasureMode::Exactly | MeasureMode::AtMost => {
                                        let mh = max_height.to_f32();
                                        if mh.is_finite() && mh > 0.0 && mh < 1e6 { mh } else { nat_h }
                                    }
                                    MeasureMode::Undefined => nat_h,
                                };
                                (target_h * (nat_w / nat_h), target_h)
                            } else {
                                (default_w, default_h)
                            };
                            Size::new(Len::from_f32(w.max(0.0)), Len::from_f32(h.max(0.0)))
                        },
                    )));
                    unsafe {
                        forest.as_ref().mark_self_dirty();
                    }
                }
            }
            node.computed_props = Some(props.clone());
            node.visual = visual;
        }

        // Resolve `::before` and `::after` pseudo-element virtual nodes.
        if !is_text && !inside_rich_text && !is_rich_text_root {
            self.sync_pseudo_element(node_id, ancestors, &props, PseudoElements::Before);
            self.sync_pseudo_element(node_id, ancestors, &props, PseudoElements::After);
        }

        let child_grid_width = None;

        for child_id in children {
            self.recalc_style_recursive(
                &child_id,
                ancestors,
                Some(&props),
                inside_rich_text || is_rich_text_root,
                child_grid_width,
            );
        }

        // After styling all inline children of a `<text>` root, install its paragraph measure func.
        if is_rich_text_root {
            let runs = self.collect_rich_runs(node_id);
            let joined: String = runs.iter().map(|r| r.text.as_str()).collect();
            if let Some(node) = self.nodes.get(node_id) {
                let max_lines = attr_u64(&node.attributes, &["max-lines", "maxLines"], 0);
                let font_size = node.visual.font_size;
                let font_weight = node.visual.font_weight.clone();
                let font_style = node.visual.font_style.clone();
                let font_family = node.visual.font_family.clone();
                let line_height = node.visual.line_height;
                let nowrap = node.visual.nowrap;
                let measurer = Arc::clone(&self.text_measurer);
                if let Some(forest) = &node.forest {
                    forest.as_ref().set_measure_func(Some(Box::new(
                        move |_ptr,
                              max_width,
                              width_mode,
                              _max_height,
                              _height_mode,
                              _min_w,
                              _min_h,
                              _max_content_w,
                              _max_content_h| {
                            let limit = match width_mode {
                                MeasureMode::Undefined => None,
                                MeasureMode::Exactly | MeasureMode::AtMost => {
                                    let w = max_width.to_f32();
                                    if w.is_finite() && w > 0.0 && w < 1e6 { Some(w) } else { None }
                                }
                            };
                            let req = TextMeasureRequest {
                                text: joined.clone(),
                                font_size,
                                font_weight: font_weight.clone(),
                                font_style: font_style.clone(),
                                font_family: font_family.clone(),
                                line_height,
                                max_width: limit,
                                nowrap,
                            };
                            let measured = measurer(&req);
                            let clamped_h = if max_lines > 0 {
                                measured.height.min(line_height * (max_lines as f32))
                            } else {
                                measured.height
                            };
                            let final_w = match width_mode {
                                MeasureMode::Exactly => limit.unwrap_or(measured.width),
                                MeasureMode::AtMost => limit
                                    .map(|cap| measured.width.min(cap))
                                    .unwrap_or(measured.width),
                                MeasureMode::Undefined => measured.width,
                            };
                            Size::new(Len::from_f32(final_w.max(0.0)), Len::from_f32(clamped_h.max(0.0)))
                        },
                    )));
                    unsafe {
                        forest.as_ref().mark_self_dirty();
                    }
                }
            }
        }

        if !is_text {
            ancestors.pop();
        }
    }

    fn sync_pseudo_element(
        &mut self,
        host_id: &str,
        ancestors: &[NodeQueryData],
        host_props: &NodeProperties,
        pseudo: PseudoElements,
    ) {
        let is_before = matches!(pseudo, PseudoElements::Before);
        let suffix = if is_before { "::__before__" } else { "::__after__" };
        let pseudo_id = format!("{host_id}{suffix}");

        let matched = self.style_engine.compute_pseudo_element_properties(
            ancestors,
            pseudo,
            host_props,
            &self.viewport,
        );

        let Some((props, anim_scope)) = matched else {
            let existing = self.nodes.get_mut(host_id).and_then(|host| {
                if is_before {
                    host.pseudo_before_id.take()
                } else {
                    host.pseudo_after_id.take()
                }
            });
            if let Some(old_id) = existing {
                self.nodes.remove(&old_id);
                if let Some(num) = self.str_to_num.remove(&old_id) {
                    self.num_to_str.remove(&num);
                }
            }
            return;
        };

        let mut visual = resolve_visual_style(&props, &self.viewport);
        if let Some(spec) = ResolvedAnimationSpec::from_properties(&props, anim_scope) {
            visual.animation = Some(spec);
        }

        let newly_created = !self.nodes.contains_key(&pseudo_id);
        if newly_created {
            let num_id = self.alloc_numeric_id(&pseudo_id);
            let mut pnode = ShadowNode::new_element(
                pseudo_id.clone(),
                num_id,
                "__pseudo__".to_string(),
                Some("__pseudo__".to_string()),
                true,
            );
            pnode.parent = Some(host_id.to_owned());
            self.nodes.insert(pseudo_id.clone(), pnode);
        }

        let pseudo_ptr = {
            let pnode = self.nodes.get_mut(&pseudo_id).unwrap();
            if let Some(forest) = &pnode.forest {
                unsafe {
                    apply_layout_style(forest.as_ref(), &props, &self.viewport, false);
                    forest.as_ref().mark_self_dirty();
                }
            }
            pnode.computed_props = Some(props);
            pnode.visual = visual;
            pnode.forest.as_ref().map(ForestHandle::ptr)
        };

        if let Some(host) = self.nodes.get_mut(host_id) {
            if is_before {
                host.pseudo_before_id = Some(pseudo_id);
            } else {
                host.pseudo_after_id = Some(pseudo_id);
            }
            if newly_created {
                if let (Some(host_forest), Some(p_ptr)) = (&host.forest, pseudo_ptr) {
                    unsafe {
                        if is_before {
                            host_forest.as_ref().insert_child_at(p_ptr, 0);
                        } else {
                            host_forest.as_ref().append_child(p_ptr);
                        }
                    }
                }
            }
        }
    }

    fn collect_rich_runs(&self, text_root_id: &str) -> Vec<RichTextRunOp> {
        let Some(root) = self.nodes.get(text_root_id) else {
            return Vec::new();
        };
        let decode = root
            .attributes
            .get("decode")
            .map(is_truthy_attr)
            .unwrap_or(false);
        let space = attr_string(&root.attributes, &["space"]);
        let mut runs = Vec::new();
        self.collect_rich_runs_inner(text_root_id, decode, space.as_deref(), &mut runs);
        if let Some(first) = runs.first_mut() {
            first.text = first.text.trim_start_matches(' ').to_string();
        }
        if let Some(last) = runs.last_mut() {
            last.text = last.text.trim_end_matches(' ').to_string();
        }
        runs.retain(|r| !r.text.is_empty());
        runs
    }

    fn collect_rich_runs_inner(
        &self,
        node_id: &str,
        decode: bool,
        space: Option<&str>,
        out: &mut Vec<RichTextRunOp>,
    ) {
        let Some(node) = self.nodes.get(node_id) else {
            return;
        };
        if node.kind == ShadowNodeKind::Text {
            let white_space = node
                .computed_props
                .as_ref()
                .map(|p| p.white_space())
                .unwrap_or(float_pigment_css::typing::WhiteSpace::Normal);
            let mut text = collapse_inline_whitespace(&node.text, white_space);
            if decode {
                text = decode_wxml_entities(&text);
            }
            if let Some(sp) = space {
                text = apply_wxml_space(&text, sp);
            }
            if !text.is_empty() {
                out.push(RichTextRunOp {
                    text,
                    color: node.visual.color,
                    font_size: node.visual.font_size,
                    font_weight: parse_font_weight_u16(&node.visual.font_weight),
                    font_style: parse_font_style_enum(&node.visual.font_style),
                    font_family: node.visual.font_family.clone(),
                });
            }
            return;
        }
        for child_id in &node.children {
            self.collect_rich_runs_inner(child_id, decode, space, out);
        }
    }

    fn resolve_input_placeholder_color(&self, node_id: &str, node: &ShadowNode) -> [u8; 4] {
        const DEFAULT_PLACEHOLDER: [u8; 4] = [153, 153, 153, 255];
        let placeholder_class = attr_string(&node.attributes, &["placeholder-class", "placeholderClass"])
            .unwrap_or_default();
        let placeholder_style = attr_string(&node.attributes, &["placeholder-style", "placeholderStyle"])
            .unwrap_or_default();
        if placeholder_class.trim().is_empty() && placeholder_style.trim().is_empty() {
            return DEFAULT_PLACEHOLDER;
        }

        let mut ancestors: Vec<NodeQueryData> = Vec::new();
        let mut cursor = node.parent.as_deref();
        while let Some(pid) = cursor {
            if let Some(parent) = self.nodes.get(pid) {
                ancestors.push(parent.to_query_data());
                cursor = parent.parent.as_deref();
            } else {
                break;
            }
        }
        ancestors.reverse();

        let mut leaf = node.to_query_data();
        leaf.classes.clear();
        for token in placeholder_class.split_whitespace() {
            leaf.classes.push(ScopedClass {
                name: token.to_string(),
                scope: node.style_scope,
            });
            if node.extra_style_scope.is_some() {
                leaf.classes.push(ScopedClass {
                    name: token.to_string(),
                    scope: node.extra_style_scope,
                });
            }
            if node.style_scope.is_some() {
                leaf.classes.push(ScopedClass {
                    name: token.to_string(),
                    scope: None,
                });
            }
        }
        let _ = node_id;
        ancestors.push(leaf);

        let inline_metas = parse_style_declarations(&placeholder_style);
        let props = self.style_engine.compute_node_properties(
            &ancestors,
            None,
            &inline_metas,
            &[],
            &self.viewport,
        );
        match props.color() {
            CssColor::Specified(r, g, b, a) => [r, g, b, a],
            _ => DEFAULT_PLACEHOLDER,
        }
    }

    fn materialize_subtree(
        &self,
        node_id: &str,
        inside_rich_text: bool,
        ancestor_hidden: bool,
        is_root: bool,
        suppress_fixed_hoist: bool,
        hoisted_fixed: &mut Vec<NodeId>,
        out: &mut HashMap<NodeId, MaterializedNode>,
    ) -> Vec<NodeId> {
        let Some(node) = self.nodes.get(node_id) else {
            return Vec::new();
        };
        if node.kind == ShadowNodeKind::Fragment {
            let mut flat = Vec::new();
            for child_id in &node.children {
                flat.extend(self.materialize_subtree(
                    child_id,
                    inside_rich_text,
                    ancestor_hidden,
                    false,
                    suppress_fixed_hoist,
                    hoisted_fixed,
                    out,
                ));
            }
            return flat;
        }
        if inside_rich_text {
            return Vec::new();
        }

        let self_hidden = ancestor_hidden || matches!(node.visual.display, LayoutDisplay::None);
        let child_suppress_fixed = suppress_fixed_hoist
            || (node.tag == "root-portal"
                && !node
                    .attributes
                    .get("enable")
                    .map(is_truthy_attr)
                    .unwrap_or(true));
        let is_text = node.kind == ShadowNodeKind::Text;
        let is_rich_root = node.kind == ShadowNodeKind::Element && node.tag == "text";
        let kind = if is_text {
            RenderNodeKind::Text
        } else if node.is_pseudo {
            RenderNodeKind::View
        } else {
            RenderNodeKind::from_tag(&node.tag)
        };

        let mut child_ids = Vec::new();
        if !is_text && !is_rich_root {
            if let Some(before) = &node.pseudo_before_id {
                child_ids.extend(self.materialize_subtree(
                    before,
                    false,
                    self_hidden,
                    false,
                    child_suppress_fixed,
                    hoisted_fixed,
                    out,
                ));
            }
            for cid in &node.children {
                child_ids.extend(self.materialize_subtree(
                    cid,
                    false,
                    self_hidden,
                    false,
                    child_suppress_fixed,
                    hoisted_fixed,
                    out,
                ));
            }
            if let Some(after) = &node.pseudo_after_id {
                child_ids.extend(self.materialize_subtree(
                    after,
                    false,
                    self_hidden,
                    false,
                    child_suppress_fixed,
                    hoisted_fixed,
                    out,
                ));
            }
        }

        let visible = !matches!(node.visual.display, LayoutDisplay::None)
            && matches!(node.visual.visibility, Visibility::Visible);
        let pointer_events = if matches!(node.visual.pointer_events, PointerEvents::None) {
            PointerEventsMode::None
        } else {
            PointerEventsMode::Auto
        };

        let radii = if node.width > 0.0 && node.height > 0.0 {
            resolve_radii(node.visual.border_radius, node.width, node.height)
        } else {
            let mut out = [0.0f32; 4];
            for (i, r) in node.visual.border_radius.iter().enumerate() {
                out[i] = match *r {
                    // Flutter's `RenderSkylineBox._buildRRect` clamps pixel radii against
                    // `min(bounds.width, bounds.height) * 0.5` using the laid-out box.
                    crate::style::LengthOrPercent::Px(px) => px.max(0.0),
                    // Negative ratio encodes a percentage radius to resolve against the
                    // laid-out box at paint time when `commit_render_ops()` runs before layout.
                    crate::style::LengthOrPercent::Percent(ratio) => -(ratio.max(0.0)),
                };
            }
            out
        };
        let b = &node.visual.borders;
        let borders = [
            BorderEdgeOp {
                width: b.top.width,
                style: BorderLineStyle::from_css_name(&b.top.style),
                color: b.top.color,
            },
            BorderEdgeOp {
                width: b.right.width,
                style: BorderLineStyle::from_css_name(&b.right.style),
                color: b.right.color,
            },
            BorderEdgeOp {
                width: b.bottom.width,
                style: BorderLineStyle::from_css_name(&b.bottom.style),
                color: b.bottom.color,
            },
            BorderEdgeOp {
                width: b.left.width,
                style: BorderLineStyle::from_css_name(&b.left.style),
                color: b.left.color,
            },
        ];
        let clip_overflow = node.tag == "scroll-view"
            || node.tag == "image"
            || matches!(
                node.visual.overflow_x,
                LayoutOverflow::Hidden | LayoutOverflow::Scroll | LayoutOverflow::Auto
            )
            || matches!(
                node.visual.overflow_y,
                LayoutOverflow::Hidden | LayoutOverflow::Scroll | LayoutOverflow::Auto
            );

        let transform = compute_element_transform_matrix(
            0.0,
            0.0,
            node.width.max(1.0),
            node.height.max(1.0),
            &node.visual.transforms,
            node.visual.transform_origin,
        )
        .unwrap_or([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);

        let linear_gradient = node.visual.background_gradient.as_ref().map(|(deg, stops)| {
            (
                *deg,
                stops
                    .iter()
                    .map(|s| GradientStopOp {
                        color: s.color,
                        position: s.position,
                    })
                    .collect(),
            )
        });
        let box_shadows = node
            .visual
            .box_shadows
            .iter()
            .map(|s| BoxShadowOp {
                inset: s.inset,
                offset_x: s.offset_x,
                offset_y: s.offset_y,
                blur: s.blur,
                spread: s.spread,
                color: s.color,
            })
            .collect();

        let text_align = match node.visual.text_align.as_str() {
            "center" => TextAlignKind::Center,
            "right" => TextAlignKind::Right,
            "justify" => TextAlignKind::Justify,
            _ => TextAlignKind::Left,
        };
        let max_lines = attr_u64(&node.attributes, &["max-lines", "maxLines"], 0) as u32;

        let text_content = if is_text {
            let white_space = node
                .computed_props
                .as_ref()
                .map(|p| p.white_space())
                .unwrap_or(float_pigment_css::typing::WhiteSpace::Normal);
            Some(MaterializedText {
                text: collapse_text_for_whitespace(&node.text, white_space),
                font_size: node.visual.font_size,
                line_height: node.visual.line_height,
                font_weight: parse_font_weight_u16(&node.visual.font_weight),
                font_style: parse_font_style_enum(&node.visual.font_style),
                text_align,
                ellipsis: node.visual.ellipsis,
                nowrap: node.visual.nowrap,
                max_lines,
                color: node.visual.color,
                font_family: node.visual.font_family.clone(),
            })
        } else if node.is_pseudo {
            node.visual
                .content_text
                .as_ref()
                .filter(|s| !s.is_empty())
                .map(|s| MaterializedText {
                    text: s.clone(),
                    font_size: node.visual.font_size,
                    line_height: node.visual.line_height,
                    font_weight: parse_font_weight_u16(&node.visual.font_weight),
                    font_style: parse_font_style_enum(&node.visual.font_style),
                    text_align,
                    ellipsis: node.visual.ellipsis,
                    nowrap: node.visual.nowrap,
                    max_lines,
                    color: node.visual.color,
                    font_family: node.visual.font_family.clone(),
                })
        } else {
            None
        };

        let rich_text_content = if is_rich_root {
            Some(MaterializedRichText {
                runs: self.collect_rich_runs(node_id),
                line_height: node.visual.line_height,
                text_align,
                ellipsis: node.visual.ellipsis,
                nowrap: node.visual.nowrap,
                max_lines,
            })
        } else {
            None
        };

        let image_props = if node.tag == "image" {
            let src = attr_string(&node.attributes, &["src"]).unwrap_or_default();
            let mode = ImageResizeMode::from_wechat_mode(
                attr_string(&node.attributes, &["mode"])
                    .as_deref()
                    .unwrap_or("scaleToFill"),
            );
            Some((src, mode))
        } else {
            None
        };

        let input_props = if node.tag == "input" || node.tag == "textarea" {
            let input_type =
                attr_string(&node.attributes, &["type"]).unwrap_or_else(|| "text".to_string());
            let password = node
                .attributes
                .get("password")
                .map(is_truthy_attr)
                .unwrap_or(false)
                || input_type == "safe-password";
            let disabled = node
                .attributes
                .get("disabled")
                .map(is_truthy_attr)
                .unwrap_or(false);
            let max_length = attr_f32(&node.attributes, &["maxlength", "maxLength"])
                .map(|v| v as i32)
                .unwrap_or(140);
            let mq = StyleEngine::media_query_status(&self.viewport);
            let fs = node.visual.font_size;
            let (pad_l, pad_t, pad_r, pad_b) = if let Some(props) = node.computed_props.as_ref() {
                (
                    resolve_length_px(props.padding_left_ref(), &mq, fs).unwrap_or(0.0)
                        + node.visual.borders.left.width,
                    resolve_length_px(props.padding_top_ref(), &mq, fs).unwrap_or(0.0)
                        + node.visual.borders.top.width,
                    resolve_length_px(props.padding_right_ref(), &mq, fs).unwrap_or(0.0)
                        + node.visual.borders.right.width,
                    resolve_length_px(props.padding_bottom_ref(), &mq, fs).unwrap_or(0.0)
                        + node.visual.borders.bottom.width,
                )
            } else {
                (
                    node.visual.borders.left.width,
                    node.visual.borders.top.width,
                    node.visual.borders.right.width,
                    node.visual.borders.bottom.width,
                )
            };
            let placeholder_color = self.resolve_input_placeholder_color(node_id, node);
            Some(MaterializedInput {
                value: attr_string(&node.attributes, &["value"]).unwrap_or_default(),
                placeholder: attr_string(&node.attributes, &["placeholder"]).unwrap_or_default(),
                multiline: node.tag == "textarea",
                password,
                disabled,
                focused: self.focused_input_id.as_deref() == Some(node.id.as_str()),
                max_length,
                font_size: node.visual.font_size,
                color: node.visual.color,
                placeholder_color,
                padding_left: pad_l,
                padding_top: pad_t,
                padding_right: pad_r,
                padding_bottom: pad_b,
            })
        } else {
            None
        };

        let scroll_props = if node.tag == "scroll-view" {
            let refresher_default_style = attr_string(
                &node.attributes,
                &["refresher-default-style", "refresherDefaultStyle"],
            )
            .map(|s| RefresherDefaultStyle::parse(&s))
            .unwrap_or(RefresherDefaultStyle::Black);
            let refresher_background = attr_string(
                &node.attributes,
                &["refresher-background", "refresherBackground"],
            )
            .and_then(|raw| parse_css_color(&raw))
            .unwrap_or([0, 0, 0, 0]);
            let refresher_threshold = attr_f32(
                &node.attributes,
                &["refresher-threshold", "refresherThreshold"],
            )
            .filter(|v| v.is_finite() && *v > 0.0)
            .unwrap_or(45.0);
            let refresher_slot_node_id = node
                .children
                .iter()
                .find_map(|cid| {
                    let child = self.nodes.get(cid)?;
                    child.is_refresher_slot().then_some(child.numeric_id)
                })
                .unwrap_or(INVALID_NODE_ID);
            Some(MaterializedScroll {
                scroll_x: node
                    .attributes
                    .get("scroll-x")
                    .or_else(|| node.attributes.get("scrollX"))
                    .map(is_truthy_attr)
                    .unwrap_or(false),
                scroll_y: node
                    .attributes
                    .get("scroll-y")
                    .or_else(|| node.attributes.get("scrollY"))
                    .map(is_truthy_attr)
                    .unwrap_or(false),
                bounces: node
                    .attributes
                    .get("bounces")
                    .map(is_truthy_attr)
                    .unwrap_or(true),
                show_scrollbar: node
                    .attributes
                    .get("show-scrollbar")
                    .or_else(|| node.attributes.get("showScrollbar"))
                    .map(is_truthy_attr)
                    .unwrap_or(true),
                refresher_enabled: node
                    .attributes
                    .get("refresher-enabled")
                    .or_else(|| node.attributes.get("refresherEnabled"))
                    .map(is_truthy_attr)
                    .unwrap_or(false),
                refresher_triggered: node
                    .attributes
                    .get("refresher-triggered")
                    .or_else(|| node.attributes.get("refresherTriggered"))
                    .map(is_truthy_attr)
                    .unwrap_or(false),
                scroll_enabled: node.is_scroll_enabled(),
                paging_enabled: node
                    .attributes
                    .get("paging-enabled")
                    .or_else(|| node.attributes.get("pagingEnabled"))
                    .map(is_truthy_attr)
                    .unwrap_or(false),
                fast_deceleration: node
                    .attributes
                    .get("fast-deceleration")
                    .or_else(|| node.attributes.get("fastDeceleration"))
                    .map(is_truthy_attr)
                    .unwrap_or(false),
                scroll_with_animation: node
                    .attributes
                    .get("scroll-with-animation")
                    .or_else(|| node.attributes.get("scrollWithAnimation"))
                    .map(is_truthy_attr)
                    .unwrap_or(false),
                refresher_default_style,
                refresher_background,
                refresher_threshold,
                scroll_left: node.scroll_left,
                scroll_top: node.scroll_top,
                cache_extent: attr_f32(&node.attributes, &["cache-extent", "cacheExtent"])
                    .unwrap_or(250.0),
                programmatic_scroll_seq: node.programmatic_scroll_seq,
                refresher_triggered_seq: node.refresher_triggered_seq,
                refresher_slot_node_id,
                snap_interval: attr_f32(&node.attributes, &["snap-interval", "snapInterval"])
                    .unwrap_or(0.0)
                    .max(0.0),
            })
        } else {
            None
        };

        let grid_props = if node.tag == "grid-view" {
            let grid_type = if attr_string(&node.attributes, &["type"]).as_deref() == Some("masonry")
            {
                GridLayoutKind::Masonry
            } else {
                GridLayoutKind::Aligned
            };
            Some(MaterializedGrid {
                grid_type,
                cross_axis_count: attr_f32(
                    &node.attributes,
                    &["cross-axis-count", "crossAxisCount"],
                )
                .map(|v| v.max(1.0).round() as u32)
                .unwrap_or(2),
                main_axis_gap: attr_f32(&node.attributes, &["main-axis-gap", "mainAxisGap"])
                    .unwrap_or(0.0),
                cross_axis_gap: attr_f32(&node.attributes, &["cross-axis-gap", "crossAxisGap"])
                    .unwrap_or(0.0),
            })
        } else {
            None
        };

        let sticky_props = if node.tag == "sticky-header" {
            Some((
                attr_f32(&node.attributes, &["offset-top", "offsetTop"]).unwrap_or(0.0),
                node.attributes
                    .get("allow-overlapping")
                    .map(is_truthy_attr)
                    .unwrap_or(false),
            ))
        } else {
            None
        };

        let list_builder_props = if node.tag == "list-builder" || node.tag == "grid-builder" {
            Some((
                attr_u64(&node.attributes, &["child-count", "childCount"], 0) as u32,
                attr_f32(&node.attributes, &["child-height", "childHeight"]).unwrap_or(64.0),
            ))
        } else {
            None
        };

        let swiper_props = if node.tag == "swiper" {
            let ind_color = attr_string(&node.attributes, &["indicator-color", "indicatorColor"])
                .and_then(|s| crate::style::parse_css_color(&s))
                .unwrap_or([0, 0, 0, 77]);
            let ind_active = attr_string(
                &node.attributes,
                &["indicator-active-color", "indicatorActiveColor"],
            )
            .and_then(|s| crate::style::parse_css_color(&s))
            .unwrap_or([0, 0, 0, 255]);
            let prev_margin = node
                .attributes
                .get("previous-margin")
                .or_else(|| node.attributes.get("previousMargin"))
                .and_then(|v| parse_scroll_attr_px(v, self.viewport.width))
                .unwrap_or(0.0)
                .max(0.0);
            let next_margin = node
                .attributes
                .get("next-margin")
                .or_else(|| node.attributes.get("nextMargin"))
                .and_then(|v| parse_scroll_attr_px(v, self.viewport.width))
                .unwrap_or(0.0)
                .max(0.0);
            Some(MaterializedSwiper {
                current: node.swiper_current,
                vertical: node.attributes.get("vertical").map(is_truthy_attr).unwrap_or(false),
                circular: node.attributes.get("circular").map(is_truthy_attr).unwrap_or(false),
                autoplay: node.attributes.get("autoplay").map(is_truthy_attr).unwrap_or(false),
                interval_ms: attr_u64(&node.attributes, &["interval"], 5000).max(200) as u32,
                duration_ms: attr_u64(&node.attributes, &["duration"], 500) as u32,
                indicator_dots: node
                    .attributes
                    .get("indicator-dots")
                    .or_else(|| node.attributes.get("indicatorDots"))
                    .map(is_truthy_attr)
                    .unwrap_or(false),
                indicator_color: ind_color,
                indicator_active_color: ind_active,
                previous_margin: prev_margin,
                next_margin,
                display_multiple_items: attr_u64(
                    &node.attributes,
                    &["display-multiple-items", "displayMultipleItems"],
                    1,
                )
                .max(1) as u32,
                current_seq: node.swiper_current_seq,
            })
        } else {
            None
        };

        let sheet_props = if node.tag == "draggable-sheet" {
            Some(MaterializedDraggableSheet {
                initial_child_size: attr_f32(&node.attributes, &["initial-child-size", "initialChildSize"]).unwrap_or(0.5),
                min_child_size: attr_f32(&node.attributes, &["min-child-size", "minChildSize"]).unwrap_or(0.25),
                max_child_size: attr_f32(&node.attributes, &["max-child-size", "maxChildSize"]).unwrap_or(1.0),
                snap: node.attributes.get("snap").map(is_truthy_attr).unwrap_or(false),
            })
        } else {
            None
        };

        let hero_tag = if node.tag == "share-element" {
            attr_string(&node.attributes, &["key", "name", "tag"])
        } else {
            None
        };

        let materialized = MaterializedNode {
            node_id: node.numeric_id,
            kind,
            children: child_ids,
            visible,
            pointer_events,
            opacity: node.visual.opacity,
            transform,
            background_color: node.visual.background_color,
            border_radius: radii,
            borders,
            clip_overflow,
            z_index: node.visual.z_index,
            has_z_index: node.visual.has_z_index,
            linear_gradient,
            box_shadows,
            background_image_url: node.visual.background_image_url.clone().unwrap_or_default(),
            backdrop_blur_sigma: parse_backdrop_blur_sigma(&node.inline_style_raw),
            text_content,
            rich_text_content,
            image_props,
            input_props,
            scroll_props,
            list_builder_props,
            grid_props,
            sticky_props,
            swiper_props,
            sheet_props,
            hero_tag,
            texture_id: node.texture_id,
            layout_signature: self.layout_epoch,
        };
        let hoist = !is_root
            && !self_hidden
            && !suppress_fixed_hoist
            && visible
            && matches!(node.visual.position, float_pigment_css::typing::Position::Fixed);
        out.insert(node.numeric_id, materialized);
        if hoist {
            hoisted_fixed.push(node.numeric_id);
            Vec::new()
        } else {
            vec![node.numeric_id]
        }
    }

    fn collect_layout_and_hit_tree(
        &mut self,
        node_id: &str,
        parent_abs_x: f32,
        parent_abs_y: f32,
        sticky_ctx: Option<(f32, f32)>,
        is_root: bool,
        ancestor_hidden: bool,
        suppress_fixed_hoist: bool,
        hoisted_fixed: &mut Vec<HitTestNode>,
    ) -> Option<HitTestNode> {
        let is_rich_root = self
            .nodes
            .get(node_id)
            .map(|n| n.kind == ShadowNodeKind::Element && n.tag == "text")
            .unwrap_or(false);
        let is_fixed_hoisted = !is_root
            && !ancestor_hidden
            && !suppress_fixed_hoist
            && self.nodes.get(node_id).map(|n| {
                !matches!(n.visual.display, LayoutDisplay::None)
                    && matches!(n.visual.position, float_pigment_css::typing::Position::Fixed)
            }).unwrap_or(false);
        if is_fixed_hoisted {
            let vw = self.viewport.width.max(1.0);
            let vh = self.viewport.height.max(1.0);
            if let Some(ptr) = self
                .nodes
                .get(node_id)
                .and_then(|n| n.forest.as_ref().map(ForestHandle::ptr))
            {
                unsafe {
                    let f = &*ptr;
                    f.mark_dirty_propagate_to_descendants();
                    f.layout_with_containing_size(
                        OptionSize::new(
                            OptionNum::some(Len::from_f32(vw)),
                            OptionNum::some(Len::from_f32(vh)),
                        ),
                        Size::new(Len::from_f32(vw), Len::from_f32(vh)),
                        OptionSize::new(
                            OptionNum::some(Len::from_f32(vw)),
                            OptionNum::some(Len::from_f32(vh)),
                        ),
                    );
                }
            }
        }
        let (
            tag,
            is_text,
            is_pseudo,
            visual,
            children,
            x,
            y,
            width,
            mut height,
            is_scroll_view,
            is_sticky_header,
            is_grid_view,
            is_grid_masonry,
            grid_cols,
            grid_cross_gap,
            grid_main_gap,
            cur_scroll_top,
            is_swiper,
            swiper_vertical,
            swiper_prev_margin,
            swiper_next_margin,
            swiper_display_multi,
            swiper_current,
            child_suppress_fixed,
        ) = {
            let node = self.nodes.get_mut(node_id)?;
            let pos = node
                .forest
                .as_ref()
                .map(|f| f.as_ref().layout_position())
                .unwrap_or_default();
            let left = pos.left.to_f32();
            let top = pos.top.to_f32();
            let w = pos.width.to_f32().max(0.0);
            let h = pos.height.to_f32().max(0.0);
            let (abs_x, abs_y, rel_x, rel_y) = if is_fixed_hoisted {
                let ax = left;
                let ay = top + self.scroll_top;
                // Hoisted directly under root (0, 0), so rel == abs.
                (ax, ay, ax, ay)
            } else if matches!(node.visual.position, float_pigment_css::typing::Position::Fixed) {
                let ax = left;
                let ay = top + self.scroll_top;
                (ax, ay, ax - parent_abs_x, ay - parent_abs_y)
            } else {
                (parent_abs_x + left, parent_abs_y + top, left, top)
            };
            node.rel_x = rel_x;
            node.rel_y = rel_y;
            node.abs_x = abs_x;
            node.abs_y = abs_y;
            node.width = w;
            node.height = h;
            let is_grid_view = node.tag == "grid-view";
            let is_swiper = node.tag == "swiper";
            let swiper_vertical = is_swiper
                && node.attributes.get("vertical").map(is_truthy_attr).unwrap_or(false);
            let swiper_prev_margin = if is_swiper {
                node.attributes
                    .get("previous-margin")
                    .or_else(|| node.attributes.get("previousMargin"))
                    .and_then(|v| parse_scroll_attr_px(v, self.viewport.width))
                    .unwrap_or(0.0)
                    .max(0.0)
            } else {
                0.0
            };
            let swiper_next_margin = if is_swiper {
                node.attributes
                    .get("next-margin")
                    .or_else(|| node.attributes.get("nextMargin"))
                    .and_then(|v| parse_scroll_attr_px(v, self.viewport.width))
                    .unwrap_or(0.0)
                    .max(0.0)
            } else {
                0.0
            };
            let swiper_display_multi = if is_swiper {
                attr_u64(
                    &node.attributes,
                    &["display-multiple-items", "displayMultipleItems"],
                    1,
                )
                .max(1) as usize
            } else {
                1
            };
            let swiper_current = node.swiper_current as usize;
            let child_suppress_fixed = suppress_fixed_hoist
                || (node.tag == "root-portal"
                    && !node
                        .attributes
                        .get("enable")
                        .map(is_truthy_attr)
                        .unwrap_or(true));
            let is_grid_masonry = is_grid_view
                && attr_string(&node.attributes, &["type"]).as_deref() == Some("masonry");
            let grid_cols = attr_f32(&node.attributes, &["cross-axis-count", "crossAxisCount"])
                .map(|v| v.max(1.0).round() as usize)
                .unwrap_or(2);
            let grid_cross_gap = attr_f32(&node.attributes, &["cross-axis-gap", "crossAxisGap"]).unwrap_or(0.0);
            let grid_main_gap = attr_f32(&node.attributes, &["main-axis-gap", "mainAxisGap"]).unwrap_or(0.0);
            let mut effective_children = Vec::new();
            if !is_rich_root {
                if let Some(before) = &node.pseudo_before_id {
                    effective_children.push(before.clone());
                }
                effective_children.extend(node.children.iter().cloned());
                if let Some(after) = &node.pseudo_after_id {
                    effective_children.push(after.clone());
                }
            }
            (
                node.tag.clone(),
                node.kind == ShadowNodeKind::Text,
                node.is_pseudo,
                node.visual.clone(),
                effective_children,
                abs_x,
                abs_y,
                w,
                h,
                node.tag == "scroll-view",
                node.tag == "sticky-header",
                is_grid_view,
                is_grid_masonry,
                grid_cols,
                grid_cross_gap,
                grid_main_gap,
                node.scroll_top,
                is_swiper,
                swiper_vertical,
                swiper_prev_margin,
                swiper_next_margin,
                swiper_display_multi,
                swiper_current,
                child_suppress_fixed,
            )
        };

        // Re-layout `<swiper>` slides to exact viewport-derived slide size so Flutter paints
        // all slides smoothly side-by-side (including previous/next-margin & display-multiple-items).
        if is_swiper && width > 0.0 && height > 0.0 && !children.is_empty() {
            let vw = self.viewport.width.max(1.0);
            let vh = self.viewport.height.max(1.0);
            let slide_w = if swiper_vertical {
                width
            } else {
                ((width - swiper_prev_margin - swiper_next_margin) / (swiper_display_multi as f32))
                    .max(1.0)
            };
            let slide_h = if swiper_vertical {
                ((height - swiper_prev_margin - swiper_next_margin) / (swiper_display_multi as f32))
                    .max(1.0)
            } else {
                height
            };
            let mut flat_slides = Vec::new();
            let mut stack = children.clone();
            stack.reverse();
            while let Some(cid) = stack.pop() {
                if let Some(cn) = self.nodes.get(&cid) {
                    if cn.kind == ShadowNodeKind::Fragment {
                        for sub in cn.children.iter().rev() {
                            stack.push(sub.clone());
                        }
                    } else {
                        flat_slides.push(cid);
                    }
                }
            }
            for slide_id in &flat_slides {
                if let Some(child_ptr) = self
                    .nodes
                    .get(slide_id)
                    .and_then(|n| n.forest.as_ref().map(ForestHandle::ptr))
                {
                    unsafe {
                        let cf = &*child_ptr;
                        cf.set_width(float_pigment_layout::DefLength::Points(Len::from_f32(slide_w)));
                        cf.set_height(float_pigment_layout::DefLength::Points(Len::from_f32(slide_h)));
                        cf.mark_dirty_propagate_to_descendants();
                        cf.layout_with_containing_size(
                            OptionSize::new(
                                OptionNum::some(Len::from_f32(slide_w)),
                                OptionNum::some(Len::from_f32(slide_h)),
                            ),
                            Size::new(Len::from_f32(vw), Len::from_f32(vh)),
                            OptionSize::new(
                                OptionNum::some(Len::from_f32(slide_w)),
                                OptionNum::some(Len::from_f32(slide_h)),
                            ),
                        );
                    }
                }
            }
        }

        // Re-layout `<grid-view>` direct children using the actual laid-out grid container width
        // (not `viewport.width`) so padded/nested cards never wrap to 1 column or overlap horizontally.
        if is_grid_view && grid_cols > 0 && width > 0.0 && !children.is_empty() {
            let col_w = ((width - grid_cross_gap * ((grid_cols - 1) as f32)) / (grid_cols as f32)).max(1.0);
            let vw = self.viewport.width.max(1.0);
            let vh = self.viewport.height.max(1.0);
            for child_id in &children {
                if let Some(child_ptr) = self
                    .nodes
                    .get(child_id)
                    .and_then(|n| n.forest.as_ref().map(ForestHandle::ptr))
                {
                    unsafe {
                        let child_forest = &*child_ptr;
                        child_forest.set_width(float_pigment_layout::DefLength::Points(
                            Len::from_f32(col_w),
                        ));
                        child_forest.mark_dirty_propagate_to_descendants();
                        child_forest.layout_with_containing_size(
                            OptionSize::new(OptionNum::some(Len::from_f32(col_w)), OptionNum::none()),
                            Size::new(Len::from_f32(vw), Len::from_f32(vh)),
                            OptionSize::new(OptionNum::some(Len::from_f32(col_w)), OptionNum::none()),
                        );
                    }
                }
            }
        }

        let self_hidden = ancestor_hidden || matches!(visual.display, LayoutDisplay::None);
        let child_sticky_ctx = if is_scroll_view {
            Some((y, cur_scroll_top))
        } else {
            sticky_ctx
        };
        let mut child_snapshots = Vec::with_capacity(children.len());
        for child_id in children {
            if let Some(child_snap) = self.collect_layout_and_hit_tree(
                &child_id,
                x,
                y,
                child_sticky_ctx,
                false,
                self_hidden,
                child_suppress_fixed,
                hoisted_fixed,
            ) {
                child_snapshots.push(child_snap);
            }
        }

        // Normalize `<swiper>` slide relative offsets to (0, 0) for Flutter track rendering,
        // and position active slide(s) accurately inside the HitTestNode.
        if is_swiper && !child_snapshots.is_empty() {
            // Unwrap fragment wrappers if any (`wx:for` inside `<swiper>`).
            let mut flat_snaps = Vec::new();
            let mut queue: Vec<HitTestNode> = child_snapshots;
            queue.reverse();
            while let Some(snap) = queue.pop() {
                if snap.tag == "#fragment" {
                    for sub in snap.children.into_iter().rev() {
                        queue.push(sub);
                    }
                } else {
                    flat_snaps.push(snap);
                }
            }
            let count = flat_snaps.len();
            let active = if count > 0 { swiper_current % count } else { 0 };
            let slide_extent = if swiper_vertical {
                ((height - swiper_prev_margin - swiper_next_margin) / (swiper_display_multi as f32))
                    .max(1.0)
            } else {
                ((width - swiper_prev_margin - swiper_next_margin) / (swiper_display_multi as f32))
                    .max(1.0)
            };
            let mut hit_snaps = Vec::new();
            for (idx, mut snap) in flat_snaps.into_iter().enumerate() {
                if let Some(cn) = self.nodes.get_mut(&snap.id) {
                    cn.rel_x = 0.0;
                    cn.rel_y = 0.0;
                }
                let slot = idx as isize - active as isize;
                let target_x = if swiper_vertical {
                    x
                } else {
                    x + swiper_prev_margin + (slot as f32) * slide_extent
                };
                let target_y = if swiper_vertical {
                    y + swiper_prev_margin + (slot as f32) * slide_extent
                } else {
                    y
                };
                let dx = target_x - snap.x;
                let dy = target_y - snap.y;
                if dx.abs() > 0.01 || dy.abs() > 0.01 {
                    snap.translate_subtree(dx, dy);
                    self.translate_shadow_coords(&snap.id, dx, dy);
                }
                if slot >= 0 && (slot as usize) < swiper_display_multi {
                    hit_snaps.push(snap);
                }
            }
            child_snapshots = hit_snaps;
        }

        // Position `<grid-view>` children (both `aligned` and `masonry`) cleanly into `grid_cols` columns.
        if is_grid_view && grid_cols > 0 && width > 0.0 && !child_snapshots.is_empty() {
            let col_w = ((width - grid_cross_gap * ((grid_cols - 1) as f32)) / (grid_cols as f32)).max(1.0);
            let max_bottom = if is_grid_masonry {
                let mut col_y = vec![y; grid_cols];
                for child in &mut child_snapshots {
                    let (best_col, &cur_y) = col_y
                        .iter()
                        .enumerate()
                        .min_by(|a, b| a.1.partial_cmp(b.1).unwrap_or(std::cmp::Ordering::Equal))
                        .unwrap();
                    let target_x = x + (best_col as f32) * (col_w + grid_cross_gap);
                    let dx = target_x - child.x;
                    let dy = cur_y - child.y;
                    child.translate_subtree(dx, dy);
                    if let Some(cn) = self.nodes.get_mut(&child.id) {
                        cn.rel_x += dx;
                        cn.rel_y += dy;
                    }
                    self.translate_shadow_coords(&child.id, dx, dy);
                    col_y[best_col] = cur_y + child.height + grid_main_gap;
                }
                col_y
                    .into_iter()
                    .map(|v| (v - grid_main_gap).max(y))
                    .fold(y, f32::max)
            } else {
                let mut row_y = y;
                let mut idx = 0;
                while idx < child_snapshots.len() {
                    let end = (idx + grid_cols).min(child_snapshots.len());
                    let mut row_h = 0.0_f32;
                    for c in &child_snapshots[idx..end] {
                        row_h = row_h.max(c.height);
                    }
                    for (col, child) in child_snapshots[idx..end].iter_mut().enumerate() {
                        let target_x = x + (col as f32) * (col_w + grid_cross_gap);
                        let dx = target_x - child.x;
                        let dy = row_y - child.y;
                        child.translate_subtree(dx, dy);
                        if let Some(cn) = self.nodes.get_mut(&child.id) {
                            cn.rel_x += dx;
                            cn.rel_y += dy;
                        }
                        self.translate_shadow_coords(&child.id, dx, dy);
                    }
                    row_y += row_h + grid_main_gap;
                    idx = end;
                }
                (row_y - grid_main_gap).max(y)
            };
            height = (max_bottom - y).max(0.0);
            if let Some(node) = self.nodes.get_mut(node_id) {
                node.height = height;
            }
        }

        // `<sticky-header>` pins to the top edge of its enclosing `<scroll-view>` within its section.
        if let Some((sv_y, sv_scroll_top)) = child_sticky_ctx {
            let has_sticky = child_snapshots.iter().any(|c| c.is_sticky_header);
            if has_sticky {
                let section_bottom = child_snapshots
                    .iter()
                    .map(|c| c.y + c.height)
                    .fold(y + height, f32::max);
                height = (section_bottom - y).max(height);
                if let Some(node) = self.nodes.get_mut(node_id) {
                    node.height = height;
                }
                let pin_top = sv_y + sv_scroll_top;
                for child in &mut child_snapshots {
                    if !child.is_sticky_header {
                        continue;
                    }
                    let max_top = (section_bottom - child.height).max(child.y);
                    let target_y = child.y.max(pin_top).min(max_top);
                    let dy = target_y - child.y;
                    if dy.abs() > 0.01 {
                        child.translate_subtree(0.0, dy);
                        if let Some(cn) = self.nodes.get_mut(&child.id) {
                            cn.rel_y += dy;
                        }
                        self.translate_shadow_coords(&child.id, 0.0, dy);
                    }
                }
            }
        }

        let (scroll_left, scroll_top) = if is_scroll_view {
            // Exclude custom `slot="refresher"` child from normal content bounds and
            // from at-rest hit-testing (it is rendered only while pulling down).
            child_snapshots.retain(|cs| {
                !self
                    .nodes
                    .get(&cs.id)
                    .map(ShadowNode::is_refresher_slot)
                    .unwrap_or(false)
            });
            let mut max_right = x + width;
            let mut max_bottom = y + height;
            for cs in &child_snapshots {
                max_right = max_right.max(cs.x + cs.width);
                max_bottom = max_bottom.max(cs.y + cs.height);
            }
            let content_w = (max_right - x).max(width);
            let content_h = (max_bottom - y).max(height);
            let into_view = self
                .nodes
                .get_mut(node_id)
                .and_then(|n| n.pending_scroll_into_view.take());
            let target_rect = into_view
                .and_then(|dom_id| self.find_descendant_by_dom_id(node_id, &dom_id));
            if let Some(node) = self.nodes.get_mut(node_id) {
                node.content_width = content_w;
                node.content_height = content_h;
                let max_x = (content_w - width).max(0.0);
                let max_y = (content_h - height).max(0.0);
                let mut programmatic_changed = false;
                if let Some(sx) = node.pending_scroll_left.take() {
                    node.scroll_left = sx;
                    programmatic_changed = true;
                }
                if let Some(sy) = node.pending_scroll_top.take() {
                    node.scroll_top = sy;
                    programmatic_changed = true;
                }
                if let Some((tx, ty, tw, th)) = target_rect {
                    let alignment = attr_string(
                        &node.attributes,
                        &["scroll-into-view-alignment", "scrollIntoViewAlignment"],
                    )
                    .unwrap_or_else(|| "start".to_string());
                    let offset = attr_f32(
                        &node.attributes,
                        &["scroll-into-view-offset", "scrollIntoViewOffset"],
                    )
                    .unwrap_or(0.0);
                    let within_extent = node
                        .attributes
                        .get("scroll-into-view-within-extent")
                        .or_else(|| node.attributes.get("scrollIntoViewWithinExtent"))
                        .map(is_truthy_attr)
                        .unwrap_or(false);
                    if node.allows_scroll_x() {
                        let rel_left = tx - x;
                        let visible_x = rel_left >= node.scroll_left
                            && rel_left + tw <= node.scroll_left + width;
                        if !(within_extent && visible_x) {
                            let aligned = match alignment.as_str() {
                                "center" => rel_left - (width - tw) * 0.5,
                                "end" => rel_left - width + tw,
                                _ => rel_left,
                            };
                            node.scroll_left = (aligned + offset).max(0.0);
                            programmatic_changed = true;
                        }
                    }
                    if node.allows_scroll_y() {
                        let rel_top = ty - y;
                        let visible_y = rel_top >= node.scroll_top
                            && rel_top + th <= node.scroll_top + height;
                        if !(within_extent && visible_y) {
                            let aligned = match alignment.as_str() {
                                "center" => rel_top - (height - th) * 0.5,
                                "end" => rel_top - height + th,
                                _ => rel_top,
                            };
                            node.scroll_top = (aligned + offset).max(0.0);
                            programmatic_changed = true;
                        }
                    }
                }
                node.scroll_left = node.scroll_left.clamp(0.0, max_x);
                node.scroll_top = node.scroll_top.clamp(0.0, max_y);
                if programmatic_changed {
                    node.programmatic_scroll_seq = node.programmatic_scroll_seq.wrapping_add(1);
                }
                (node.scroll_left, node.scroll_top)
            } else {
                (0.0, 0.0)
            }
        } else {
            (0.0, 0.0)
        };

        let hit_node = HitTestNode {
            id: node_id.to_string(),
            tag,
            is_text,
            is_pseudo,
            is_sticky_header,
            is_scroll_view,
            scroll_left,
            scroll_top,
            x,
            y,
            width,
            height,
            visual,
            children: child_snapshots,
        };
        if is_fixed_hoisted {
            hoisted_fixed.push(hit_node);
            None
        } else {
            Some(hit_node)
        }
    }

    fn translate_shadow_coords(&mut self, node_id: &str, dx: f32, dy: f32) {
        if dx.abs() < 1e-4 && dy.abs() < 1e-4 {
            return;
        }
        let children = if let Some(node) = self.nodes.get_mut(node_id) {
            node.abs_x += dx;
            node.abs_y += dy;
            node.children.clone()
        } else {
            return;
        };
        for cid in children {
            self.translate_shadow_coords(&cid, dx, dy);
        }
    }

    fn find_descendant_by_dom_id(
        &self,
        parent_id: &str,
        target_dom_id: &str,
    ) -> Option<(f32, f32, f32, f32)> {
        let node = self.nodes.get(parent_id)?;
        for cid in &node.children {
            if let Some(child) = self.nodes.get(cid) {
                if child.dom_id == target_dom_id {
                    return Some((child.abs_x, child.abs_y, child.width, child.height));
                }
                if let Some(found) = self.find_descendant_by_dom_id(cid, target_dom_id) {
                    return Some(found);
                }
            }
        }
        None
    }

    /// Fast zero-allocation query returning a bitmask of drag gesture axes active at `(x, y)`:
    /// bit 0 (`1`) = horizontal drag / pan, bit 1 (`2`) = vertical drag / pan, bit 2 (`4`) = scale.
    pub fn gesture_axes_at(&mut self, viewport_x: f32, viewport_y: f32) -> u32 {
        let Some(hit) = self.hit_test(viewport_x, viewport_y) else {
            return 0;
        };
        let mut mask = 0u32;
        for g in &hit.gestures {
            match g.kind.as_str() {
                "pan" => mask |= 0b011,
                "horizontal-drag" => mask |= 0b001,
                "vertical-drag" => mask |= 0b010,
                "scale" => mask |= 0b100,
                _ => {}
            }
        }
        mask
    }

    /// Hit-test viewport coordinates `(x, y)` against the laid-out Skyline tree.
    pub fn hit_test(&mut self, viewport_x: f32, viewport_y: f32) -> Option<HitTestResult> {
        self.ensure_layout();
        let root = self.last_hit_tree.as_ref()?;
        let raw = hit_test_tree(root, viewport_x, viewport_y, self.scroll_top)?;
        let target = self.nodes.get(&raw.target_id)?;
        let gestures: Vec<GestureTarget> = raw
            .path
            .iter()
            .filter_map(|id| self.nodes.get(id)?.to_gesture_target())
            .collect();
        let disabled = raw.path.iter().any(|id| {
            self.nodes.get(id).map_or(false, |n| {
                n.tag == "button"
                    && (n.attributes.get("disabled").map(is_truthy_attr).unwrap_or(false)
                        || n.classes.iter().any(|c| c.name == "wx-button-disabled"))
            })
        });
        Some(HitTestResult {
            target_id: target.id.clone(),
            tag: target.tag.clone(),
            dom_id: target.dom_id.clone(),
            dataset: target.dataset.clone(),
            local_x: raw.local_x,
            local_y: raw.local_y,
            page_x: viewport_x,
            page_y: viewport_y + self.scroll_top,
            rect: target.node_rect(self.scroll_top),
            path: raw.path,
            gestures,
            disabled,
        })
    }

    /// Measure bounding rects for a batch of shared node IDs (`SelectorQuery.boundingClientRect`).
    pub fn measure(&mut self, ids: &[String]) -> HashMap<String, NodeRect> {
        self.ensure_layout();
        let mut out = HashMap::new();
        for id in ids {
            if let Some(node) = self.nodes.get(id) {
                out.insert(id.clone(), node.node_rect(self.scroll_top));
            }
        }
        out
    }

    /// Return computed CSS properties for one node (`SelectorQuery.fields({ computedStyle })`).
    pub fn get_computed_style(
        &mut self,
        id: &str,
        properties: &[String],
    ) -> HashMap<String, String> {
        self.ensure_layout();
        let Some(node) = self.nodes.get(id) else {
            return HashMap::new();
        };
        let Some(props) = &node.computed_props else {
            return HashMap::new();
        };
        format_computed_style(props, &node.visual, node.width, node.height, properties)
    }

    /// Inspect the composed Skyline node tree with laid-out rects for DevTools / tests.
    pub fn inspect_tree(&mut self) -> Option<InspectSkylineNode> {
        self.ensure_layout();
        let root_id = self.root_id.clone()?;
        self.inspect_node(&root_id)
    }

    fn inspect_node(&self, node_id: &str) -> Option<InspectSkylineNode> {
        let node = self.nodes.get(node_id)?;
        let children = node
            .children
            .iter()
            .filter_map(|cid| self.inspect_node(cid))
            .collect();
        Some(InspectSkylineNode {
            id: node.id.clone(),
            node_type: match node.kind {
                ShadowNodeKind::Element => "element",
                ShadowNodeKind::Text => "text",
                ShadowNodeKind::Fragment => "fragment",
            }
            .to_string(),
            tag: node.tag.clone(),
            dom_id: node.dom_id.clone(),
            classes: node.classes.iter().map(|c| c.name.clone()).collect(),
            text: if node.kind == ShadowNodeKind::Text {
                Some(node.text.clone())
            } else {
                None
            },
            rect: node.node_rect(self.scroll_top),
            display: display_name(&node.visual.display).to_string(),
            children,
        })
    }
}

trait SaturatingSubF32 {
    fn saturating_sub_f32(self, rhs: f32) -> f32;
}

impl SaturatingSubF32 for f32 {
    fn saturating_sub_f32(self, rhs: f32) -> f32 {
        (self - rhs).max(0.0)
    }
}

fn is_truthy_attr(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|v| v != 0.0).unwrap_or(false),
        Value::String(s) => !s.is_empty() && s != "false",
        _ => true,
    }
}

fn attr_u64(attrs: &HashMap<String, Value>, keys: &[&str], default: u64) -> u64 {
    for key in keys {
        if let Some(val) = attrs.get(*key) {
            if let Some(n) = val.as_u64() {
                return n;
            }
            if let Some(n) = val.as_f64() {
                if n.is_finite() && n >= 0.0 {
                    return n as u64;
                }
            }
            if let Some(s) = val.as_str() {
                if let Ok(n) = s.trim().parse::<u64>() {
                    return n;
                }
            }
        }
    }
    default
}

fn camel_to_kebab(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 4);
    for ch in input.chars() {
        if ch.is_ascii_uppercase() {
            if !out.is_empty() {
                out.push('-');
            }
            out.push(ch.to_ascii_lowercase());
        } else {
            out.push(ch);
        }
    }
    out
}

/// Collapse HTML/WXML whitespace according to CSS `white-space`, matching Skyline's
/// `TextShadowNode::CollapseTextWhitespaceRecursively`.
fn collapse_text_for_whitespace(
    raw: &str,
    white_space: float_pigment_css::typing::WhiteSpace,
) -> String {
    use float_pigment_css::typing::WhiteSpace;
    match white_space {
        WhiteSpace::Pre | WhiteSpace::PreWrap | WhiteSpace::WxPreEdit => raw.to_string(),
        WhiteSpace::PreLine => {
            raw.split('\n')
                .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
                .collect::<Vec<_>>()
                .join("\n")
        }
        WhiteSpace::Normal | WhiteSpace::NoWrap => {
            raw.split_whitespace().collect::<Vec<_>>().join(" ")
        }
    }
}

/// Collapse internal whitespace runs for inline spans while keeping boundary spaces between runs.
fn collapse_inline_whitespace(
    raw: &str,
    white_space: float_pigment_css::typing::WhiteSpace,
) -> String {
    use float_pigment_css::typing::WhiteSpace;
    match white_space {
        WhiteSpace::Pre | WhiteSpace::PreWrap | WhiteSpace::WxPreEdit => raw.to_string(),
        WhiteSpace::PreLine => collapse_text_for_whitespace(raw, white_space),
        WhiteSpace::Normal | WhiteSpace::NoWrap => {
            let mut out = String::with_capacity(raw.len());
            let mut prev_ws = false;
            for ch in raw.chars() {
                if ch.is_whitespace() && ch != '\u{00A0}' && ch != '\u{2002}' && ch != '\u{2003}' {
                    if !prev_ws {
                        out.push(' ');
                        prev_ws = true;
                    }
                } else {
                    out.push(ch);
                    prev_ws = false;
                }
            }
            out
        }
    }
}

fn attr_string(attrs: &HashMap<String, Value>, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(val) = attrs.get(*key) {
            match val {
                Value::String(s) => return Some(s.clone()),
                Value::Number(n) => return Some(n.to_string()),
                _ => {}
            }
        }
    }
    None
}

fn attr_f32(attrs: &HashMap<String, Value>, keys: &[&str]) -> Option<f32> {
    for key in keys {
        if let Some(val) = attrs.get(*key) {
            match val {
                Value::Number(n) => {
                    if let Some(v) = n.as_f64() {
                        return Some(v as f32);
                    }
                }
                Value::String(s) => {
                    if let Ok(v) = s.trim().trim_end_matches("px").parse::<f32>() {
                        return Some(v);
                    }
                }
                _ => {}
            }
        }
    }
    None
}

fn attr_string_list(attrs: &HashMap<String, Value>, keys: &[&str]) -> Vec<String> {
    for key in keys {
        if let Some(val) = attrs.get(*key) {
            match val {
                Value::Array(items) => {
                    return items
                        .iter()
                        .filter_map(|v| v.as_str().map(|s| s.to_string()))
                        .collect();
                }
                Value::String(s) => {
                    return s
                        .split(|c: char| c == ',' || c.is_whitespace())
                        .map(|p| p.trim())
                        .filter(|p| !p.is_empty())
                        .map(|p| p.to_string())
                        .collect();
                }
                _ => {}
            }
        }
    }
    Vec::new()
}

fn parse_scroll_attr_px(value: &Value, viewport_width: f32) -> Option<f32> {
    match value {
        Value::Number(n) => n.as_f64().map(|v| v as f32),
        Value::String(s) => {
            let trimmed = s.trim();
            if let Some(rpx) = trimmed.strip_suffix("rpx") {
                rpx.trim().parse::<f32>().ok().map(|v| v * (viewport_width / 750.0))
            } else {
                trimmed.trim_end_matches("px").trim().parse::<f32>().ok()
            }
        }
        _ => None,
    }
}

fn gesture_kind_for_tag(tag: &str) -> Option<&'static str> {
    match tag {
        "tap-gesture-handler" => Some("tap"),
        "double-tap-gesture-handler" => Some("double-tap"),
        "long-press-gesture-handler" => Some("long-press"),
        "pan-gesture-handler" => Some("pan"),
        "horizontal-drag-gesture-handler" => Some("horizontal-drag"),
        "vertical-drag-gesture-handler" => Some("vertical-drag"),
        "scale-gesture-handler" => Some("scale"),
        "force-press-gesture-handler" => Some("force-press"),
        _ => None,
    }
}

fn decode_wxml_entities(input: &str) -> String {
    input
        .replace("&nbsp;", "\u{00A0}")
        .replace("&ensp;", "\u{2002}")
        .replace("&emsp;", "\u{2003}")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

fn apply_wxml_space(input: &str, mode: &str) -> String {
    match mode {
        "ensp" => input.replace(' ', "\u{2002}"),
        "emsp" => input.replace(' ', "\u{2003}"),
        "nbsp" => input.replace(' ', "\u{00A0}"),
        _ => input.to_string(),
    }
}

fn parse_font_weight_u16(raw: &str) -> u16 {
    match raw.trim() {
        "bold" | "bolder" => 700,
        "lighter" => 300,
        "normal" | "" => 400,
        other => other.parse::<u16>().unwrap_or(400),
    }
}

fn parse_font_style_enum(raw: &str) -> TextFontStyle {
    match raw.trim() {
        "italic" | "oblique" => TextFontStyle::Italic,
        _ => TextFontStyle::Normal,
    }
}
