//! CSS cascade pass, pseudo-element (`::before`/`::after`) synchronization, and input placeholder style resolution.

use std::sync::Arc;

use float_pigment_css::length_num::LengthNum;
use float_pigment_css::property::NodeProperties;
use float_pigment_css::sheet::PseudoElements;
use float_pigment_css::typing::{
    Color as CssColor, Display as LayoutDisplay, FlexDirection, Overflow as LayoutOverflow,
    PointerEvents, Position as LayoutPosition,
};
use float_pigment_forest::{ChildOperation, Len, MeasureMode, Size, StyleSetter};

use crate::layout::{apply_layout_style, ForestHandle};
use crate::ops::TextMeasureRequest;
use crate::style::{
    parse_style_declarations, resolve_visual_style, NodeQueryData, ResolvedAnimationSpec,
    ScopedClass,
};
use super::attrs::{attr_f32, attr_string, attr_u64, collapse_text_for_whitespace};
use super::node::{ShadowNode, ShadowNodeKind};
use super::SkylinePage;

impl SkylinePage {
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
                        } else if tag == "textarea" {
                            let auto_h = node
                                .attributes
                                .get("auto-height")
                                .or_else(|| node.attributes.get("autoHeight"))
                                .map(super::attrs::is_truthy_attr)
                                .unwrap_or(false);
                            if auto_h {
                                forest.as_ref().set_height(float_pigment_layout::DefLength::Auto);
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
                              max_content_w,
                              _max_content_h| {
                            let limit = match width_mode {
                                MeasureMode::Undefined => None,
                                MeasureMode::Exactly | MeasureMode::AtMost => {
                                    let w = max_width.to_f32();
                                    if w.is_finite() && w > 0.0 && w < 1e6 {
                                        Some(w)
                                    } else if !nowrap && matches!(width_mode, MeasureMode::AtMost) {
                                        let cw = max_content_w.to_f32();
                                        if cw.is_finite() && cw > 0.0 && cw < 1e6 {
                                            Some(cw)
                                        } else {
                                            None
                                        }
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
                let attr_max = attr_u64(&node.attributes, &["max-lines", "maxLines"], 0);
                let max_lines = if attr_max > 0 { attr_max } else { node.visual.line_clamp as u64 };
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
                              max_content_w,
                              _max_content_h| {
                            let limit = match width_mode {
                                MeasureMode::Undefined => None,
                                MeasureMode::Exactly | MeasureMode::AtMost => {
                                    let w = max_width.to_f32();
                                    if w.is_finite() && w > 0.0 && w < 1e6 {
                                        Some(w)
                                    } else if !nowrap && matches!(width_mode, MeasureMode::AtMost) {
                                        let cw = max_content_w.to_f32();
                                        if cw.is_finite() && cw > 0.0 && cw < 1e6 {
                                            Some(cw)
                                        } else {
                                            None
                                        }
                                    } else {
                                        None
                                    }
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


    pub(super) fn resolve_input_placeholder_color(&self, node_id: &str, node: &ShadowNode) -> [u8; 4] {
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

}
