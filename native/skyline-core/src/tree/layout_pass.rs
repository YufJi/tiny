//! `float-pigment-forest` layout execution, Dart unified text measurement bridge, and component post-layout passes.

use float_pigment_css::length_num::LengthNum;
use float_pigment_css::typing::Display as LayoutDisplay;
use float_pigment_forest::{Len, MeasureMode, OptionNum, OptionSize, Size, StyleSetter};

use crate::hit_test::HitTestNode;
use crate::layout::{ComputedLayoutRect, ForestHandle};
use crate::render_op::NodeId;
use super::attrs::{attr_f32, attr_string, attr_u64, is_truthy_attr, parse_scroll_attr_px};
use super::node::{ShadowNode, ShadowNodeKind};
use super::SkylinePage;

impl SkylinePage {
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
        let full_remeasure =
            self.full_dart_layout_needed || self.last_dart_layout_viewport != Some((vw, vh));

        let shared_measurer = std::rc::Rc::new(measure_node);
        let mut dart_measured_nodes: Vec<(String, std::rc::Rc<std::cell::Cell<(f32, f32)>>)> =
            Vec::new();
        for (id, node) in &self.nodes {
            let is_text_leaf = node.kind == ShadowNodeKind::Text;
            let is_rich_root = node.kind == ShadowNodeKind::Element && node.tag == "text";
            let is_auto_height_textarea = node.kind == ShadowNodeKind::Element
                && node.tag == "textarea"
                && node
                    .attributes
                    .get("auto-height")
                    .or_else(|| node.attributes.get("autoHeight"))
                    .map(is_truthy_attr)
                    .unwrap_or(false);
            if !(is_text_leaf || is_rich_root || is_auto_height_textarea) {
                continue;
            }
            if !full_remeasure && !node.text_measure_dirty {
                continue;
            }
            let Some(forest) = &node.forest else {
                continue;
            };
            let num_id = node.numeric_id;
            let attr_max = attr_u64(&node.attributes, &["max-lines", "maxLines"], 0);
            let max_lines = if attr_max > 0 { attr_max } else { node.visual.line_clamp as u64 };
            let line_height = node.visual.line_height;
            let allow_max_content_wrap = (is_text_leaf || is_rich_root) && !node.visual.nowrap;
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
                      max_cw,
                      _max_ch| {
                    let limit_w = match w_mode {
                        MeasureMode::Undefined => None,
                        MeasureMode::Exactly | MeasureMode::AtMost => {
                            let w = max_w.to_f32();
                            if w.is_finite() && w >= 0.0 && w < 1e6 {
                                Some(w)
                            } else if allow_max_content_wrap && matches!(w_mode, MeasureMode::AtMost) {
                                // `float-pigment-layout` passes the containing block's available
                                // content width in `max_content_width` when `align-items: center`
                                // or block flow measures a wrapping text node without `max-width`.
                                let cw = max_cw.to_f32();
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
                if full_remeasure {
                    forest.as_ref().mark_self_dirty();
                } else {
                    forest.as_ref().mark_dirty_propagate();
                }
            }
        }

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
                if full_remeasure {
                    root.mark_dirty_propagate_to_descendants();
                }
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
        //
        // If `commit_dirty` is still true, Rust has uncommitted style/text mutations
        // that Dart has not yet received via `begin_frame`, so the measurements just
        // returned by Dart reflected stale text styles. Keep `text_measure_dirty` and
        // `full_dart_layout_needed` set so the layout pass after the next commit
        // re-measures every text node with its real styles.
        let keep_text_dirty = self.commit_dirty;
        for (id, last_size) in dart_measured_nodes {
            if let Some(node) = self.nodes.get_mut(&id) {
                if !keep_text_dirty {
                    node.text_measure_dirty = false;
                }
                if let Some(forest) = &node.forest {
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
        }

        self.dirty = false;
        self.paint_dirty = false;
        if !keep_text_dirty {
            self.full_dart_layout_needed = false;
            self.last_dart_layout_viewport = Some((vw, vh));
        }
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
        self.ensure_styles();
        if self.dirty {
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
            let max_x = (content_w - width).max(0.0);
            let max_y = (content_h - height).max(0.0);
            let into_view = self.nodes.get_mut(node_id).and_then(|n| {
                let can_scroll = (n.allows_scroll_x() && max_x > 0.0)
                    || (n.allows_scroll_y() && max_y > 0.0);
                if can_scroll {
                    n.pending_scroll_into_view.take()
                } else {
                    None
                }
            });
            let target_rect = into_view
                .and_then(|dom_id| self.find_descendant_by_dom_id(node_id, &dom_id));
            if let Some(node) = self.nodes.get_mut(node_id) {
                node.content_width = content_w;
                node.content_height = content_h;
                let mut programmatic_changed = false;
                if let Some(sx) = node.pending_scroll_left {
                    // Defer non-zero programmatic scroll while the container still has zero
                    // scrollable extent (e.g. initial TSNO ops committed before stylesheets
                    // or dynamic list items finish laying out).
                    if sx <= 0.0 || max_x > 0.0 {
                        node.pending_scroll_left = None;
                        node.scroll_left = sx;
                        programmatic_changed = true;
                    }
                }
                if let Some(sy) = node.pending_scroll_top {
                    if sy <= 0.0 || max_y > 0.0 {
                        node.pending_scroll_top = None;
                        node.scroll_top = sy;
                        programmatic_changed = true;
                    }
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
}
