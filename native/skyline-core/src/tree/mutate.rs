//! `SkylineOp` command dispatch, host-driven component state mutators, and ShadowTree child mutations.

use std::num::NonZeroUsize;

use float_pigment_forest::ChildOperation;
use serde_json::Value;

use crate::geometry::camel_to_kebab;
use crate::layout::ForestHandle;
use crate::ops::{ScrollChangeEvent, SkylineOp};
use crate::render_op::NodeId;
use crate::style::{parse_style_declarations, ScopedClass};
use super::attrs::{attr_f32, attr_string, attr_u64, is_truthy_attr, parse_scroll_attr_px};
use super::node::{ShadowNode, ShadowNodeKind};
use super::SkylinePage;

/// Native Skyline primitive tags whose attributes are read during materialization or layout.
/// Custom component hosts (`<case-view>`, `<nav-bar>`, etc.) never consume attributes directly
/// in `skyline-core` unless referenced by a CSS attribute selector.
fn is_native_skyline_primitive(tag: &str) -> bool {
    matches!(
        tag,
        "scroll-view"
            | "image"
            | "text"
            | "input"
            | "textarea"
            | "swiper"
            | "grid-view"
            | "list-view"
            | "list-builder"
            | "sticky-header"
            | "draggable-sheet"
            | "share-element"
            | "root-portal"
    )
}

/// Pointer/gesture-only attributes consumed on hit-test / hover activation, never during commit.
fn is_pointer_only_attr(attr: &str) -> bool {
    matches!(
        attr,
        "hover-class"
            | "hoverClass"
            | "hover-stop-propagation"
            | "hoverStopPropagation"
            | "hover-start-time"
            | "hoverStartTime"
            | "hover-stay-time"
            | "hoverStayTime"
            | "native-view"
            | "nativeView"
            | "simultaneous-handlers"
            | "simultaneousHandlers"
            | "wait-for"
            | "waitFor"
            | "max-duration"
            | "maxDuration"
            | "min-distance"
            | "minDistance"
            | "pointers"
    )
}

fn primitive_attr_affects_layout(tag: &str, attr: &str) -> bool {
    match tag {
        "image" => matches!(attr, "src" | "mode"),
        "text" => matches!(attr, "space" | "decode" | "max-lines" | "maxLines"),
        "textarea" => matches!(attr, "value" | "placeholder" | "auto-height" | "autoHeight"),
        "input" => matches!(attr, "auto-height" | "autoHeight"),
        "swiper" => matches!(
            attr,
            "vertical"
                | "previous-margin"
                | "previousMargin"
                | "next-margin"
                | "nextMargin"
                | "display-multiple-items"
                | "displayMultipleItems"
        ),
        "grid-view" | "list-view" | "list-builder" | "sticky-header" => true,
        _ => false,
    }
}

impl SkylinePage {
    pub fn apply_ops(&mut self, ops: &[SkylineOp]) {
        if ops.is_empty() {
            return;
        }
        let mut needs_full_dirty = false;
        let mut dirty_style: Vec<(String, bool)> = Vec::new();
        let mut dirty_commit: Vec<String> = Vec::new();
        let mut needs_layout_epoch = false;
        let mut needs_full_commit = false;

        for op in ops {
            match op {
                SkylineOp::CreateElement { .. }
                | SkylineOp::CreateText { .. }
                | SkylineOp::CreateFragment { .. }
                | SkylineOp::SetRoot { .. }
                | SkylineOp::AppendChild { .. }
                | SkylineOp::InsertBefore { .. }
                | SkylineOp::RemoveChild { .. }
                | SkylineOp::ReplaceChild { .. }
                | SkylineOp::SpliceChildren { .. }
                | SkylineOp::Release { .. } => {
                    needs_full_dirty = true;
                }
                SkylineOp::SetStyle { id, .. }
                | SkylineOp::SetAnimatedStyle { id, .. }
                | SkylineOp::ClearAnimatedStyle { id, .. } => {
                    dirty_style.push((id.clone(), false));
                }
                SkylineOp::AddClass { id, .. }
                | SkylineOp::RemoveClass { id, .. }
                | SkylineOp::SetId { id, .. }
                | SkylineOp::SetStyleScope { id, .. } => {
                    dirty_style.push((id.clone(), true));
                }
                SkylineOp::SetAttribute { id, name, .. }
                | SkylineOp::RemoveAttribute { id, name } => {
                    let tag = self.nodes.get(id).map(|n| n.tag.as_str()).unwrap_or("");
                    let attr = name.as_str();
                    if matches!(attr, "hidden" | "slot" | "enable" | "data-portal-content") {
                        dirty_style.push((id.clone(), true));
                        needs_full_commit = true;
                        needs_layout_epoch = true;
                    } else if self.style_engine.has_attribute_selector(attr) {
                        dirty_style.push((id.clone(), true));
                    } else if is_native_skyline_primitive(tag) && !is_pointer_only_attr(attr) {
                        dirty_commit.push(id.clone());
                        if tag == "scroll-view"
                            && matches!(
                                attr,
                                "scroll-top"
                                    | "scrollTop"
                                    | "scroll-left"
                                    | "scrollLeft"
                                    | "scroll-into-view"
                                    | "scrollIntoView"
                            )
                        {
                            self.has_pending_programmatic_scroll = true;
                        }
                        if matches!(tag, "input" | "textarea")
                            && matches!(
                                attr,
                                "placeholder-style"
                                    | "placeholderStyle"
                                    | "placeholder-class"
                                    | "placeholderClass"
                                    | "auto-height"
                                    | "autoHeight"
                            )
                        {
                            dirty_style.push((id.clone(), false));
                        }
                        if matches!(tag, "grid-view" | "list-view")
                            && matches!(
                                attr,
                                "type"
                                    | "cross-axis-count"
                                    | "crossAxisCount"
                                    | "cross-axis-gap"
                                    | "crossAxisGap"
                                    | "main-axis-gap"
                                    | "mainAxisGap"
                                    | "padding"
                            )
                        {
                            dirty_style.push((id.clone(), false));
                        }
                        if primitive_attr_affects_layout(tag, attr) {
                            needs_layout_epoch = true;
                        }
                    }
                }
                SkylineOp::SetText { id, .. } => {
                    self.dirty = true;
                    dirty_commit.push(id.clone());
                }
                SkylineOp::SetDataset { .. } | SkylineOp::SetListenerStats { .. } => {}
            }
            self.apply_op(op);
        }

        if needs_full_dirty {
            self.mark_dirty();
        } else {
            for (id, include_descendants) in dirty_style {
                self.mark_node_style_dirty(&id, include_descendants);
            }
            for id in dirty_commit {
                self.mark_node_commit_dirty(&id);
            }
            if needs_full_commit {
                self.full_commit_needed = true;
                self.full_dart_layout_needed = true;
            }
            if needs_layout_epoch {
                self.dirty = true;
                self.layout_epoch = self.layout_epoch.wrapping_add(1);
            }
        }
        if !self.pending_view_animations.is_empty() {
            self.flush_pending_view_animations();
        }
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
                    self.animated_keyframe_nodes.remove(&pid);
                    self.last_visual_state.remove(&pid);
                    if let Some(num) = self.str_to_num.remove(&pid) {
                        self.num_to_str.remove(&num);
                    }
                }
                self.animated_keyframe_nodes.remove(id);
                self.last_visual_state.remove(id);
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
                        "scroll-top" | "scrollTop" if node.tag == "scroll-view" => {
                            if let Some(px) = parse_scroll_attr_px(value, self.viewport.width) {
                                node.pending_scroll_top = Some(px);
                            }
                        }
                        "scroll-left" | "scrollLeft" if node.tag == "scroll-view" => {
                            if let Some(px) = parse_scroll_attr_px(value, self.viewport.width) {
                                node.pending_scroll_left = Some(px);
                            }
                        }
                        "scroll-into-view" | "scrollIntoView" if node.tag == "scroll-view" => {
                            if let Some(target) = value.as_str() {
                                if !target.trim().is_empty() {
                                    node.pending_scroll_into_view = Some(target.trim().to_string());
                                }
                            }
                        }
                        "refresher-triggered" | "refresherTriggered" if node.tag == "scroll-view" => {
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
                    if node.tag == "textarea"
                        && matches!(name.as_str(), "value" | "placeholder" | "auto-height" | "autoHeight")
                    {
                        node.text_measure_dirty = true;
                        if let Some(forest) = &node.forest {
                            unsafe {
                                forest.as_ref().mark_dirty_propagate();
                            }
                        }
                    }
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
                let mut parent_cursor = None;
                if let Some(node) = self.nodes.get_mut(id) {
                    if node.text != *text {
                        node.text = text.clone();
                        node.text_measure_dirty = true;
                        if let Some(forest) = &node.forest {
                            unsafe {
                                forest.as_ref().mark_dirty_propagate();
                            }
                        }
                        parent_cursor = node.parent.clone();
                    }
                }
                // Propagate text measurement dirtiness to any enclosing `<text>` rich-text root
                // (whose child text nodes have `display: none` and are measured via the `<text>` root).
                while let Some(pid) = parent_cursor {
                    let mut mark_rich_root = false;
                    let next_parent = if let Some(pnode) = self.nodes.get_mut(&pid) {
                        if pnode.kind == ShadowNodeKind::Fragment
                            || (pnode.kind == ShadowNodeKind::Element && pnode.tag == "text")
                        {
                            pnode.text_measure_dirty = true;
                            if pnode.kind == ShadowNodeKind::Element && pnode.tag == "text" {
                                mark_rich_root = true;
                            }
                            if let Some(forest) = &pnode.forest {
                                unsafe {
                                    forest.as_ref().mark_dirty_propagate();
                                }
                            }
                            pnode.parent.clone()
                        } else {
                            None
                        }
                    } else {
                        None
                    };
                    if mark_rich_root {
                        self.mark_node_commit_dirty(&pid);
                    }
                    parent_cursor = next_parent;
                }
            }
            SkylineOp::SetDataset { id, name, value } => {
                if let Some(node) = self.nodes.get_mut(id) {
                    node.dataset.insert(name.clone(), value.clone());
                }
            }
            SkylineOp::SetListenerStats { id, event, .. } => {
                self.has_listener_stats = true;
                let bit = super::node::listener_bit_for_event(event);
                if bit != 0 {
                    if let Some(node) = self.nodes.get_mut(id) {
                        node.listener_mask |= bit;
                    }
                }
            }
        }
    }

    /// Toggle Skyline `<view hover-class="...">` state directly in the ShadowTree.
    pub fn set_hover_active(&mut self, id: &str, active: bool) -> bool {
        if let Some(node) = self.nodes.get_mut(id) {
            if !node.hover_classes.is_empty() && node.hover_active != active {
                node.hover_active = active;
                self.mark_node_style_dirty(id, true);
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
                forest.as_ref().mark_dirty_propagate();
            }
        }
        self.dirty = true;
        self.layout_epoch = self.layout_epoch.wrapping_add(1);
        self.mark_node_style_dirty(id, false);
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
        self.scroll_node_to_ex(id, scroll_left, scroll_top).0
    }

    /// Scroll a `<scroll-view>` node and also report whether any scroll-driven animation
    /// bound to this specific `id` actually updated.
    pub fn scroll_node_to_ex(
        &mut self,
        id: &str,
        scroll_left: Option<f32>,
        scroll_top: Option<f32>,
    ) -> (Option<ScrollChangeEvent>, bool) {
        if self.styles_dirty || self.full_dart_layout_needed || self.last_hit_tree.is_none() {
            self.ensure_layout();
        }
        let Some(node) = self.nodes.get_mut(id) else {
            return (None, false);
        };
        if node.tag != "scroll-view" {
            return (None, false);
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
            return (None, false);
        }
        node.scroll_left = new_x;
        node.scroll_top = new_y;
        node.pending_scroll_left = None;
        node.pending_scroll_top = None;
        node.pending_scroll_into_view = None;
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
        let anim_mutated = if !self.scroll_animations.is_empty() {
            self.evaluate_scroll_animations_for_source(id)
        } else {
            false
        };
        (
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
            }),
            anim_mutated,
        )
    }

    /// Find the innermost `<scroll-view>` at viewport `(x, y)` that accepts scrolling along the given axes.

    pub fn set_input_focused(&mut self, id: Option<&str>) {
        let next = id.map(|s| s.to_string());
        if self.focused_input_id != next {
            let prev = self.focused_input_id.clone();
            self.focused_input_id = next.clone();
            if let Some(old_id) = prev {
                self.mark_node_commit_dirty(&old_id);
            }
            if let Some(new_id) = next {
                self.mark_node_commit_dirty(&new_id);
            }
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
        let is_textarea = node.tag == "textarea";
        if is_textarea {
            node.text_measure_dirty = true;
            if let Some(forest) = &node.forest {
                unsafe {
                    forest.as_ref().mark_dirty_propagate();
                }
            }
        }
        if is_textarea {
            self.dirty = true;
            self.layout_epoch = self.layout_epoch.wrapping_add(1);
        }
        self.mark_node_commit_dirty(id);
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
        self.mark_node_commit_dirty(&key);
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
}
