//! Materializing `ShadowNode`s into `MaterializedNode`s and committing incremental binary `RenderOp`s.

use std::collections::HashMap;

use float_pigment_css::typing::{
    Display as LayoutDisplay, Overflow as LayoutOverflow, PointerEvents, Visibility,
};

use crate::geometry::{compute_element_transform_matrix, resolve_radii};
use crate::render_commit::{
    MaterializedDraggableSheet, MaterializedGrid, MaterializedInput, MaterializedNode,
    MaterializedRichText, MaterializedScroll, MaterializedSwiper, MaterializedText,
};
use crate::render_op::{
    BorderEdgeOp, BorderLineStyle, BoxShadowOp, GradientStopOp, GridLayoutKind, ImageResizeMode,
    NodeId, PointerEventsMode, RefresherDefaultStyle, RenderNodeKind, RichTextRunOp,
    TextAlignKind, INVALID_NODE_ID,
};
use crate::style::{parse_backdrop_blur_sigma, parse_css_color, resolve_length_px, StyleEngine};
use super::attrs::{
    apply_wxml_space, attr_f32, attr_string, attr_u64, collapse_inline_whitespace,
    collapse_text_for_whitespace, decode_wxml_entities, is_truthy_attr, parse_font_style_enum,
    parse_font_weight_u16, parse_scroll_attr_px,
};
use super::node::ShadowNodeKind;
use super::SkylinePage;

impl SkylinePage {
    pub fn commit_render_ops(&mut self) -> Vec<u8> {
        if !self.commit_dirty && !self.styles_dirty {
            return Vec::new();
        }
        self.ensure_styles();
        let force_layout = self.full_dart_layout_needed;
        if self.has_pending_programmatic_scroll {
            self.ensure_layout();
            self.has_pending_programmatic_scroll = self.nodes.values().any(|n| {
                n.tag == "scroll-view"
                    && (n.pending_scroll_top.is_some()
                        || n.pending_scroll_left.is_some()
                        || n.pending_scroll_into_view.is_some())
            });
        }
        let Some(root_str) = self.root_id.clone() else {
            self.commit_dirty = false;
            self.full_commit_needed = false;
            self.dirty_commit_nodes.clear();
            self.commit_stats.total_commits += 1;
            self.commit_stats.full_commits += 1;
            self.commit_stats.last_materialized_nodes = 0;
            return self.commit_tracker.diff_and_encode(None, HashMap::new(), force_layout);
        };
        if !self.nodes.contains_key(&root_str) {
            self.commit_dirty = false;
            self.full_commit_needed = false;
            self.dirty_commit_nodes.clear();
            self.commit_stats.total_commits += 1;
            self.commit_stats.full_commits += 1;
            self.commit_stats.last_materialized_nodes = 0;
            return self.commit_tracker.diff_and_encode(None, HashMap::new(), force_layout);
        }
        let root_num = self.nodes[&root_str].numeric_id;

        if !self.full_commit_needed && self.commit_tracker.has_committed_node(root_num) {
            let raw_dirty: Vec<String> = self.dirty_commit_nodes.drain().collect();
            let mut dirty_map: HashMap<NodeId, MaterializedNode> =
                HashMap::with_capacity(raw_dirty.len());
            let mut resolved_ids: Vec<String> = Vec::with_capacity(raw_dirty.len());
            for raw_id in raw_dirty {
                // Lift text leaves inside a `<text>` rich-text root up to their owning `<text>` node.
                let mut target_id = raw_id;
                let mut cur = self.nodes.get(&target_id).and_then(|n| n.parent.clone());
                while let Some(pid) = cur {
                    if let Some(pnode) = self.nodes.get(&pid) {
                        if pnode.kind == ShadowNodeKind::Element && pnode.tag == "text" {
                            target_id = pid.clone();
                        }
                        cur = pnode.parent.clone();
                    } else {
                        break;
                    }
                }
                let Some(node) = self.nodes.get(&target_id) else {
                    continue;
                };
                if node.kind == ShadowNodeKind::Fragment {
                    continue;
                }
                let num_id = node.numeric_id;
                if dirty_map.contains_key(&num_id) {
                    continue;
                }
                let Some(prev_children) = self.commit_tracker.committed_children(num_id) else {
                    continue;
                };
                let child_ids = prev_children.to_vec();
                if let Some(mat) = self.materialize_single_node(&target_id, child_ids) {
                    dirty_map.insert(num_id, mat);
                    resolved_ids.push(target_id);
                }
            }
            self.update_implicit_transitions_for_nodes(&resolved_ids);
            self.commit_dirty = false;
            let count = dirty_map.len();
            self.commit_stats.total_commits += 1;
            self.commit_stats.incremental_commits += 1;
            self.commit_stats.last_materialized_nodes = count;
            return self.commit_tracker.diff_dirty_nodes(dirty_map, force_layout);
        }

        self.dirty_commit_nodes.clear();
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
        self.commit_dirty = false;
        self.full_commit_needed = false;
        let count = materialized.len();
        self.commit_stats.total_commits += 1;
        self.commit_stats.full_commits += 1;
        self.commit_stats.last_materialized_nodes = count;
        self.commit_tracker
            .diff_and_encode(Some(root_num), materialized, force_layout)
    }


    pub(super) fn collect_rich_runs(&self, text_root_id: &str) -> Vec<RichTextRunOp> {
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
        self.collect_rich_runs_inner(text_root_id, decode, space.as_deref(), 0, &mut runs);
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
        inherited_decoration: u8,
        out: &mut Vec<RichTextRunOp>,
    ) {
        let Some(node) = self.nodes.get(node_id) else {
            return;
        };
        let effective_decoration = inherited_decoration | node.visual.text_decoration;
        if node.kind == ShadowNodeKind::Text {
            let white_space = node
                .computed_props
                .as_ref()
                .map(|p| p.white_space())
                .unwrap_or(float_pigment_css::typing::WhiteSpace::Normal);
            // Match WeChat `<text>` order: apply `space` and `decode` before whitespace
            // collapsing so consecutive `nbsp`/`ensp`/`emsp` spaces are preserved.
            let mut text = node.text.clone();
            if let Some(sp) = space {
                text = apply_wxml_space(&text, sp);
            }
            if decode {
                text = decode_wxml_entities(&text);
            }
            text = collapse_inline_whitespace(&text, white_space);
            if !text.is_empty() {
                out.push(RichTextRunOp {
                    text,
                    color: node.visual.color,
                    font_size: node.visual.font_size,
                    font_weight: parse_font_weight_u16(&node.visual.font_weight),
                    font_style: parse_font_style_enum(&node.visual.font_style),
                    font_family: node.visual.font_family.clone(),
                    text_decoration: effective_decoration,
                });
            }
            return;
        }
        for child_id in &node.children {
            self.collect_rich_runs_inner(child_id, decode, space, effective_decoration, out);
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

        let Some(materialized) = self.materialize_single_node(node_id, child_ids) else {
            return Vec::new();
        };
        let visible = materialized.visible;
        let hoist = !is_root
            && !self_hidden
            && !suppress_fixed_hoist
            && visible
            && matches!(node.visual.position, float_pigment_css::typing::Position::Fixed);
        let num_id = node.numeric_id;
        out.insert(num_id, materialized);
        if hoist {
            hoisted_fixed.push(num_id);
            Vec::new()
        } else {
            vec![num_id]
        }
    }

    fn materialize_single_node(
        &self,
        node_id: &str,
        child_ids: Vec<NodeId>,
    ) -> Option<MaterializedNode> {
        let node = self.nodes.get(node_id)?;
        let is_text = node.kind == ShadowNodeKind::Text;
        let is_rich_root = node.kind == ShadowNodeKind::Element && node.tag == "text";
        let kind = if is_text {
            RenderNodeKind::Text
        } else if node.is_pseudo {
            RenderNodeKind::View
        } else {
            RenderNodeKind::from_tag(&node.tag)
        };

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
        let attr_max_lines = attr_u64(&node.attributes, &["max-lines", "maxLines"], 0) as u32;
        let max_lines = if attr_max_lines > 0 {
            attr_max_lines
        } else {
            node.visual.line_clamp
        };
        let (text_pad_l, text_pad_t, text_pad_r, text_pad_b) = if is_text || is_rich_root || node.is_pseudo {
            let mq = StyleEngine::media_query_status(&self.viewport);
            let fs = node.visual.font_size;
            if let Some(props) = node.computed_props.as_ref() {
                (
                    resolve_length_px(props.padding_left_ref(), &mq, fs).unwrap_or(0.0).max(0.0),
                    resolve_length_px(props.padding_top_ref(), &mq, fs).unwrap_or(0.0).max(0.0),
                    resolve_length_px(props.padding_right_ref(), &mq, fs).unwrap_or(0.0).max(0.0),
                    resolve_length_px(props.padding_bottom_ref(), &mq, fs).unwrap_or(0.0).max(0.0),
                )
            } else {
                (0.0, 0.0, 0.0, 0.0)
            }
        } else {
            (0.0, 0.0, 0.0, 0.0)
        };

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
                padding_left: text_pad_l,
                padding_top: text_pad_t,
                padding_right: text_pad_r,
                padding_bottom: text_pad_b,
                text_decoration: node.visual.text_decoration,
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
                    padding_left: text_pad_l,
                    padding_top: text_pad_t,
                    padding_right: text_pad_r,
                    padding_bottom: text_pad_b,
                    text_decoration: node.visual.text_decoration,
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
                padding_left: text_pad_l,
                padding_top: text_pad_t,
                padding_right: text_pad_r,
                padding_bottom: text_pad_b,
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
            let input_type_str =
                attr_string(&node.attributes, &["type"]).unwrap_or_else(|| "text".to_string());
            let input_type: u8 = match input_type_str.as_str() {
                "number" => 1,
                "digit" => 2,
                "idcard" => 3,
                "safe-password" => 4,
                "nickname" => 5,
                _ => 0,
            };
            let confirm_type_str = attr_string(&node.attributes, &["confirm-type", "confirmType"])
                .unwrap_or_else(|| {
                    if node.tag == "textarea" {
                        "return".to_string()
                    } else {
                        "done".to_string()
                    }
                });
            let confirm_type: u8 = match confirm_type_str.as_str() {
                "send" => 1,
                "search" => 2,
                "next" => 3,
                "go" => 4,
                "return" => 5,
                _ => 0,
            };
            let password = node
                .attributes
                .get("password")
                .map(is_truthy_attr)
                .unwrap_or(false)
                || input_type_str == "safe-password";
            let disabled = node
                .attributes
                .get("disabled")
                .map(is_truthy_attr)
                .unwrap_or(false);
            let auto_height = node.tag == "textarea"
                && node
                    .attributes
                    .get("auto-height")
                    .or_else(|| node.attributes.get("autoHeight"))
                    .map(is_truthy_attr)
                    .unwrap_or(false);
            let adjust_position = node
                .attributes
                .get("adjust-position")
                .or_else(|| node.attributes.get("adjustPosition"))
                .map(is_truthy_attr)
                .unwrap_or(true);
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
                auto_height,
                adjust_position,
                input_type,
                confirm_type,
                max_length,
                font_size: node.visual.font_size,
                line_height: node.visual.line_height,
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

        Some(MaterializedNode {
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
        })
    }

}
