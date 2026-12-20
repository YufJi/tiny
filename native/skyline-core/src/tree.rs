//! Composed ShadowTree owning `float-pigment-forest` layout nodes and `float-pigment-css` styles.

use std::collections::HashMap;
use std::num::NonZeroUsize;
use std::rc::Rc;

use float_pigment_css::length_num::LengthNum;
use float_pigment_css::property::NodeProperties;
use float_pigment_css::sheet::PropertyMeta;
use float_pigment_forest::{
    ChildOperation, Len, MeasureMode, Node as ForestNode, NodePtr, OptionNum, OptionSize, Size,
};
use serde_json::Value;

use crate::display_list::{build_display_list, DisplayList, PaintNodeSnapshot};
use crate::hit_test::hit_test_tree;
use crate::layout::{apply_layout_style, fallback_measure_text};
use crate::ops::{
    HitTestResult, InspectSkylineNode, NodeRect, SkylineFeatureFlags, SkylineOp, SkylineViewport,
    StyleSheetInput, TextMeasureRequest, TextMeasureResult,
};
use crate::style::{
    display_name, format_computed_style, parse_style_declarations, resolve_visual_style,
    NodeQueryData, ResolvedVisualStyle, ScopedClass, StyleEngine,
};

/// Host-provided text measurer (Canvas2D on Web, CoreText on iOS).
pub type TextMeasurer = Rc<dyn Fn(&TextMeasureRequest) -> TextMeasureResult>;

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
    kind: ShadowNodeKind,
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
    forest: Option<ForestHandle>,
    computed_props: Option<NodeProperties>,
    visual: ResolvedVisualStyle,
    /// Absolute page-space bounding rect updated after layout.
    abs_x: f32,
    abs_y: f32,
    width: f32,
    height: f32,
}

impl ShadowNode {
    fn new_element(id: String, tag: String, styling_name: Option<String>) -> Self {
        let style_tag = styling_name.unwrap_or_else(|| tag.clone());
        Self {
            id,
            kind: ShadowNodeKind::Element,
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
            forest: Some(ForestHandle::new()),
            computed_props: None,
            visual: ResolvedVisualStyle::default(),
            abs_x: 0.0,
            abs_y: 0.0,
            width: 0.0,
            height: 0.0,
        }
    }

    fn new_text(id: String, text: String) -> Self {
        let forest = ForestHandle::new();
        forest.as_ref().set_measurable(true);
        Self {
            id,
            kind: ShadowNodeKind::Text,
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
            forest: Some(forest),
            computed_props: None,
            visual: ResolvedVisualStyle::default(),
            abs_x: 0.0,
            abs_y: 0.0,
            width: 0.0,
            height: 0.0,
        }
    }

    fn new_fragment(id: String) -> Self {
        Self {
            id,
            kind: ShadowNodeKind::Fragment,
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
            forest: None,
            computed_props: None,
            visual: ResolvedVisualStyle::default(),
            abs_x: 0.0,
            abs_y: 0.0,
            width: 0.0,
            height: 0.0,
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
            scroll_left: 0.0,
            scroll_top: 0.0,
        }
    }
}

/// One Skyline page context: owns its `StyleEngine`, `ShadowTree`, `float-pigment-forest` layout,
/// painted `DisplayList`, and hit-testing state.
pub struct SkylinePage {
    style_engine: StyleEngine,
    viewport: SkylineViewport,
    scroll_top: f32,
    root_id: Option<String>,
    nodes: HashMap<String, ShadowNode>,
    text_measurer: TextMeasurer,
    last_paint_tree: Option<PaintNodeSnapshot>,
    dirty: bool,
}

impl SkylinePage {
    pub fn new(viewport: SkylineViewport, feature_flags: SkylineFeatureFlags) -> Self {
        Self {
            style_engine: StyleEngine::new(feature_flags),
            viewport,
            scroll_top: 0.0,
            root_id: None,
            nodes: HashMap::new(),
            text_measurer: Rc::new(fallback_measure_text),
            last_paint_tree: None,
            dirty: true,
        }
    }

    pub fn set_text_measurer(&mut self, measurer: TextMeasurer) {
        self.text_measurer = measurer;
        self.dirty = true;
    }

    pub fn set_viewport(&mut self, viewport: SkylineViewport) {
        if self.viewport != viewport {
            self.viewport = viewport;
            self.dirty = true;
        }
    }

    pub fn viewport(&self) -> &SkylineViewport {
        &self.viewport
    }

    pub fn set_feature_flags(&mut self, flags: SkylineFeatureFlags) {
        self.style_engine.set_feature_flags(flags);
        self.dirty = true;
    }

    pub fn feature_flags(&self) -> &SkylineFeatureFlags {
        self.style_engine.feature_flags()
    }

    pub fn set_scroll_top(&mut self, scroll_top: f32) {
        let max_scroll = self.content_height().saturating_sub_f32(self.viewport.height);
        self.scroll_top = scroll_top.clamp(0.0, max_scroll);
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
        self.dirty = true;
    }

    pub fn clear_style_sheets(&mut self) {
        self.style_engine.clear_style_sheets();
        self.dirty = true;
    }

    pub fn apply_ops(&mut self, ops: &[SkylineOp]) {
        for op in ops {
            self.apply_op(op);
        }
        if !ops.is_empty() {
            self.dirty = true;
        }
    }

    pub fn apply_op(&mut self, op: &SkylineOp) {
        match op {
            SkylineOp::CreateElement {
                id,
                tag,
                styling_name,
            } => {
                let node = ShadowNode::new_element(id.clone(), tag.clone(), styling_name.clone());
                self.nodes.insert(id.clone(), node);
            }
            SkylineOp::CreateText { id, text } => {
                let node = ShadowNode::new_text(id.clone(), text.clone());
                self.nodes.insert(id.clone(), node);
            }
            SkylineOp::CreateFragment { id } => {
                let node = ShadowNode::new_fragment(id.clone());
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
                if let Some(node) = self.nodes.remove(id) {
                    for child_id in node.children {
                        if let Some(child) = self.nodes.get_mut(&child_id) {
                            child.parent = None;
                        }
                    }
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
                        _ => {}
                    }
                    node.attributes.insert(name.clone(), value.clone());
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
                self.dirty = true;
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

    /// Recompute styles (via `float-pigment-css`), run layout (via `float-pigment-forest`),
    /// and generate the frame's `DisplayList`.
    pub fn layout_and_paint(&mut self) -> DisplayList {
        self.ensure_layout();
        let content_height = self.content_height();
        let max_scroll = content_height.saturating_sub_f32(self.viewport.height);
        self.scroll_top = self.scroll_top.clamp(0.0, max_scroll);
        if let Some(root_snapshot) = &self.last_paint_tree {
            build_display_list(
                root_snapshot,
                self.viewport.width,
                self.viewport.height,
                content_height,
                self.scroll_top,
            )
        } else {
            DisplayList {
                width: self.viewport.width,
                height: self.viewport.height,
                content_height: self.viewport.height,
                scroll_top: self.scroll_top,
                commands: Vec::new(),
            }
        }
    }

    /// Ensure styles and layout geometry are fresh without emitting a full `DisplayList`.
    pub fn ensure_layout(&mut self) {
        if !self.dirty {
            return;
        }
        let Some(root_id) = self.root_id.clone() else {
            self.last_paint_tree = None;
            self.dirty = false;
            return;
        };
        if !self.nodes.contains_key(&root_id) {
            self.last_paint_tree = None;
            self.dirty = false;
            return;
        }

        // 1. Style recalculation pass (top-down with ancestor query stack + inherited properties).
        let mut ancestor_stack = Vec::new();
        self.recalc_style_recursive(&root_id, &mut ancestor_stack, None);

        // 2. Execute float-pigment-forest layout starting from root.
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

        // 3. Collect absolute page coordinates & paint tree snapshot.
        let snapshot = self.collect_layout_and_snapshot(&root_id, 0.0, 0.0);
        self.last_paint_tree = snapshot;
        self.dirty = false;
    }

    fn recalc_style_recursive(
        &mut self,
        node_id: &str,
        ancestors: &mut Vec<NodeQueryData>,
        parent_props: Option<&NodeProperties>,
    ) {
        let (kind, query_data, inline_styles, animated_styles, text, children) = {
            let Some(node) = self.nodes.get(node_id) else {
                return;
            };
            (
                node.kind,
                node.to_query_data(),
                node.inline_styles.clone(),
                node.animated_styles.clone(),
                node.text.clone(),
                node.children.clone(),
            )
        };

        let is_text = kind == ShadowNodeKind::Text;
        let props = if is_text {
            // Text nodes inherit typography from their parent element.
            NodeProperties::new(parent_props)
        } else {
            ancestors.push(query_data);
            self.style_engine.compute_node_properties(
                ancestors,
                parent_props,
                &inline_styles,
                &animated_styles,
                &self.viewport,
            )
        };

        let visual = resolve_visual_style(&props, &self.viewport);
        let rendered_text = if is_text {
            collapse_text_for_whitespace(&text, props.white_space())
        } else {
            text
        };
        if let Some(node) = self.nodes.get_mut(node_id) {
            if let Some(forest) = &node.forest {
                unsafe {
                    apply_layout_style(forest.as_ref(), &props, &self.viewport, is_text);
                }
                if is_text {
                    let measurer = Rc::clone(&self.text_measurer);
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
                }
            }
            node.computed_props = Some(props.clone());
            node.visual = visual;
        }

        for child_id in children {
            self.recalc_style_recursive(&child_id, ancestors, Some(&props));
        }

        if !is_text {
            ancestors.pop();
        }
    }

    fn collect_layout_and_snapshot(
        &mut self,
        node_id: &str,
        parent_abs_x: f32,
        parent_abs_y: f32,
    ) -> Option<PaintNodeSnapshot> {
        let (is_text, text, visual, children, x, y, width, height) = {
            let node = self.nodes.get_mut(node_id)?;
            let white_space = node
                .computed_props
                .as_ref()
                .map(|p| p.white_space())
                .unwrap_or(float_pigment_css::typing::WhiteSpace::Normal);
            let display_text = if node.kind == ShadowNodeKind::Text {
                collapse_text_for_whitespace(&node.text, white_space)
            } else {
                String::new()
            };
            let pos = node
                .forest
                .as_ref()
                .map(|f| f.as_ref().layout_position())
                .unwrap_or_default();
            let left = pos.left.to_f32();
            let top = pos.top.to_f32();
            let w = pos.width.to_f32().max(0.0);
            let h = pos.height.to_f32().max(0.0);
            let (abs_x, abs_y) = if matches!(node.visual.position, float_pigment_css::typing::Position::Fixed) {
                (left, top + self.scroll_top)
            } else {
                (parent_abs_x + left, parent_abs_y + top)
            };
            node.abs_x = abs_x;
            node.abs_y = abs_y;
            node.width = w;
            node.height = h;
            (
                node.kind == ShadowNodeKind::Text,
                display_text,
                node.visual.clone(),
                node.children.clone(),
                abs_x,
                abs_y,
                w,
                h,
            )
        };

        let mut child_snapshots = Vec::with_capacity(children.len());
        for child_id in children {
            if let Some(child_snap) = self.collect_layout_and_snapshot(&child_id, x, y) {
                child_snapshots.push(child_snap);
            }
        }

        Some(PaintNodeSnapshot {
            id: node_id.to_string(),
            is_text,
            text,
            x,
            y,
            width,
            height,
            visual,
            children: child_snapshots,
        })
    }

    /// Hit-test viewport coordinates `(x, y)` against the laid-out Skyline tree.
    pub fn hit_test(&mut self, viewport_x: f32, viewport_y: f32) -> Option<HitTestResult> {
        self.ensure_layout();
        let root = self.last_paint_tree.as_ref()?;
        let raw = hit_test_tree(root, viewport_x, viewport_y, self.scroll_top)?;
        let target = self.nodes.get(&raw.target_id)?;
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
