//! Incremental binary `RenderOp` diffing and commit state for `SkylinePage` (ADR-0036).

use std::collections::{HashMap, HashSet};

use crate::render_op::{
    BorderEdgeOp, BoxShadowOp, GradientStopOp, GridLayoutKind, ImageResizeMode, NodeId,
    PointerEventsMode, RefresherDefaultStyle, RenderNodeKind, RenderOp, RenderOpEncoder,
    RichTextRunOp, TextAlignKind, TextFontStyle, INVALID_NODE_ID,
};

/// Materialized render-side properties for one node at commit time.
#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedNode {
    pub node_id: NodeId,
    pub kind: RenderNodeKind,
    pub children: Vec<NodeId>,
    pub visible: bool,
    pub pointer_events: PointerEventsMode,
    pub opacity: f32,
    pub transform: [f32; 6],
    pub background_color: [u8; 4],
    pub border_radius: [f32; 4],
    pub borders: [BorderEdgeOp; 4],
    pub clip_overflow: bool,
    pub z_index: i32,
    pub has_z_index: bool,
    pub linear_gradient: Option<(f32, Vec<GradientStopOp>)>,
    pub box_shadows: Vec<BoxShadowOp>,
    pub background_image_url: String,
    pub backdrop_blur_sigma: f32,
    pub text_content: Option<MaterializedText>,
    pub rich_text_content: Option<MaterializedRichText>,
    pub image_props: Option<(String, ImageResizeMode)>,
    pub input_props: Option<MaterializedInput>,
    pub scroll_props: Option<MaterializedScroll>,
    pub list_builder_props: Option<(u32, f32)>,
    pub grid_props: Option<MaterializedGrid>,
    pub sticky_props: Option<(f32, bool)>,
    pub swiper_props: Option<MaterializedSwiper>,
    pub sheet_props: Option<MaterializedDraggableSheet>,
    pub hero_tag: Option<String>,
    pub texture_id: Option<i64>,
    pub layout_signature: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedText {
    pub text: String,
    pub font_size: f32,
    pub line_height: f32,
    pub font_weight: u16,
    pub font_style: TextFontStyle,
    pub text_align: TextAlignKind,
    pub ellipsis: bool,
    pub nowrap: bool,
    pub max_lines: u32,
    pub color: [u8; 4],
    pub font_family: String,
    pub padding_left: f32,
    pub padding_top: f32,
    pub padding_right: f32,
    pub padding_bottom: f32,
    pub text_decoration: u8,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedRichText {
    pub runs: Vec<RichTextRunOp>,
    pub line_height: f32,
    pub text_align: TextAlignKind,
    pub ellipsis: bool,
    pub nowrap: bool,
    pub max_lines: u32,
    pub padding_left: f32,
    pub padding_top: f32,
    pub padding_right: f32,
    pub padding_bottom: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedInput {
    pub value: String,
    pub placeholder: String,
    pub multiline: bool,
    pub password: bool,
    pub disabled: bool,
    pub focused: bool,
    pub auto_height: bool,
    pub adjust_position: bool,
    pub input_type: u8,
    pub confirm_type: u8,
    pub max_length: i32,
    pub font_size: f32,
    pub line_height: f32,
    pub color: [u8; 4],
    pub placeholder_color: [u8; 4],
    pub padding_left: f32,
    pub padding_top: f32,
    pub padding_right: f32,
    pub padding_bottom: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedScroll {
    pub scroll_x: bool,
    pub scroll_y: bool,
    pub bounces: bool,
    pub show_scrollbar: bool,
    pub refresher_enabled: bool,
    pub refresher_triggered: bool,
    pub scroll_enabled: bool,
    pub paging_enabled: bool,
    pub fast_deceleration: bool,
    pub scroll_with_animation: bool,
    pub refresher_default_style: RefresherDefaultStyle,
    pub refresher_background: [u8; 4],
    pub refresher_threshold: f32,
    pub scroll_left: f32,
    pub scroll_top: f32,
    pub cache_extent: f32,
    pub programmatic_scroll_seq: u32,
    pub refresher_triggered_seq: u32,
    pub refresher_slot_node_id: NodeId,
    pub snap_interval: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedGrid {
    pub grid_type: GridLayoutKind,
    pub cross_axis_count: u32,
    pub main_axis_gap: f32,
    pub cross_axis_gap: f32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedSwiper {
    pub current: u32,
    pub vertical: bool,
    pub circular: bool,
    pub autoplay: bool,
    pub interval_ms: u32,
    pub duration_ms: u32,
    pub indicator_dots: bool,
    pub indicator_color: [u8; 4],
    pub indicator_active_color: [u8; 4],
    pub previous_margin: f32,
    pub next_margin: f32,
    pub display_multiple_items: u32,
    pub current_seq: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedDraggableSheet {
    pub initial_child_size: f32,
    pub min_child_size: f32,
    pub max_child_size: f32,
    pub snap: bool,
}

/// Tracks the last state sent to Dart so each commit emits only changed `RenderOp`s.
#[derive(Default)]
pub struct RenderCommitTracker {
    committed: HashMap<NodeId, MaterializedNode>,
    committed_root: Option<NodeId>,
    encoder: RenderOpEncoder,
}

impl RenderCommitTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn reset(&mut self) {
        self.committed.clear();
        self.committed_root = None;
        self.encoder.reset();
    }

    pub fn committed_children(&self, node_id: NodeId) -> Option<&[NodeId]> {
        self.committed.get(&node_id).map(|n| n.children.as_slice())
    }

    pub fn has_committed_node(&self, node_id: NodeId) -> bool {
        self.committed.contains_key(&node_id)
    }

    /// Incrementally diff only the `K` mutated nodes against their previously committed
    /// snapshots, leaving untouched nodes in `self.committed` completely unvisited (O(K)).
    pub fn diff_dirty_nodes(
        &mut self,
        mut dirty_nodes: HashMap<NodeId, MaterializedNode>,
        force_layout_dirty: bool,
    ) -> Vec<u8> {
        self.encoder.reset();
        let mut any_layout_dirty = force_layout_dirty;

        let mut ordered_ids: Vec<NodeId> = dirty_nodes.keys().copied().collect();
        ordered_ids.sort_unstable();

        for id in ordered_ids {
            let Some(next) = dirty_nodes.remove(&id) else {
                continue;
            };
            if let Some(prev) = self.committed.get(&id) {
                if prev.kind == next.kind && emit_changed_props(&mut self.encoder, prev, &next) {
                    any_layout_dirty = true;
                }
            }
            self.committed.insert(id, next);
        }

        if any_layout_dirty {
            if let Some(root_id) = self.committed_root {
                self.encoder
                    .push(&RenderOp::MarkLayoutDirty { node_id: root_id });
            }
        }

        if self.encoder.is_empty() {
            Vec::new()
        } else {
            self.encoder.as_bytes().to_vec()
        }
    }

    /// Diff `next_nodes` (reachable from `next_root`) against the previous commit
    /// and return an encoded binary `RenderOp` v1 batch (empty if nothing changed).
    pub fn diff_and_encode(
        &mut self,
        next_root: Option<NodeId>,
        next_nodes: HashMap<NodeId, MaterializedNode>,
        force_layout_dirty: bool,
    ) -> Vec<u8> {
        self.encoder.reset();
        let mut any_layout_dirty = force_layout_dirty;

        // 1. Create new nodes or recreate nodes whose kind changed.
        let mut ordered_ids: Vec<NodeId> = next_nodes.keys().copied().collect();
        ordered_ids.sort_unstable();

        for &id in &ordered_ids {
            let next = &next_nodes[&id];
            match self.committed.get(&id) {
                None => {
                    self.encoder.push(&RenderOp::CreateNode {
                        node_id: id,
                        kind: next.kind,
                    });
                    emit_all_props(&mut self.encoder, next);
                    any_layout_dirty = true;
                }
                Some(prev) if prev.kind != next.kind => {
                    self.encoder.push(&RenderOp::DisposeNode { node_id: id });
                    self.encoder.push(&RenderOp::CreateNode {
                        node_id: id,
                        kind: next.kind,
                    });
                    emit_all_props(&mut self.encoder, next);
                    any_layout_dirty = true;
                }
                Some(prev) => {
                    if emit_changed_props(&mut self.encoder, prev, next) {
                        any_layout_dirty = true;
                    }
                }
            }
        }

        // 2. Reconcile child lists.
        for &id in &ordered_ids {
            let next = &next_nodes[&id];
            let prev_children = self
                .committed
                .get(&id)
                .filter(|p| p.kind == next.kind)
                .map(|p| p.children.as_slice())
                .unwrap_or(&[]);

            if prev_children != next.children.as_slice() {
                any_layout_dirty = true;
                // Remove children no longer present or out of order.
                let next_set: HashSet<NodeId> = next.children.iter().copied().collect();
                for &old_child in prev_children {
                    if !next_set.contains(&old_child) {
                        self.encoder.push(&RenderOp::RemoveChild {
                            parent: id,
                            child: old_child,
                        });
                    }
                }
                // Rebuild exact order deterministically.
                let mut current: Vec<NodeId> = prev_children
                    .iter()
                    .copied()
                    .filter(|c| next_set.contains(c))
                    .collect();
                for (target_idx, &child_id) in next.children.iter().enumerate() {
                    if current.get(target_idx) == Some(&child_id) {
                        continue;
                    }
                    let before = next
                        .children
                        .get(target_idx + 1)
                        .copied()
                        .filter(|b| current.contains(b))
                        .unwrap_or(INVALID_NODE_ID);
                    if let Some(pos) = current.iter().position(|&c| c == child_id) {
                        current.remove(pos);
                        if before == INVALID_NODE_ID {
                            self.encoder.push(&RenderOp::MoveChild {
                                parent: id,
                                child: child_id,
                                before: INVALID_NODE_ID,
                            });
                            current.push(child_id);
                        } else {
                            self.encoder.push(&RenderOp::MoveChild {
                                parent: id,
                                child: child_id,
                                before,
                            });
                            let insert_at =
                                current.iter().position(|&c| c == before).unwrap_or(current.len());
                            current.insert(insert_at, child_id);
                        }
                    } else if before == INVALID_NODE_ID {
                        self.encoder.push(&RenderOp::AppendChild {
                            parent: id,
                            child: child_id,
                        });
                        current.push(child_id);
                    } else {
                        self.encoder.push(&RenderOp::InsertBefore {
                            parent: id,
                            child: child_id,
                            before,
                        });
                        let insert_at =
                            current.iter().position(|&c| c == before).unwrap_or(current.len());
                        current.insert(insert_at, child_id);
                    }
                }
            }
        }

        // 3. Update root if changed.
        if self.committed_root != next_root {
            any_layout_dirty = true;
            if let Some(root_id) = next_root {
                self.encoder.push(&RenderOp::SetRoot { node_id: root_id });
            } else {
                self.encoder.push(&RenderOp::SetRoot {
                    node_id: INVALID_NODE_ID,
                });
            }
        }

        // 4. Dispose removed nodes in post-order (children before parents) so render
        //    hosts never observe a parent disposed while descendants still reference it.
        let removed_set: HashSet<NodeId> = self
            .committed
            .keys()
            .copied()
            .filter(|id| !next_nodes.contains_key(id))
            .collect();
        if !removed_set.is_empty() {
            let mut sorted_removed: Vec<NodeId> = removed_set.iter().copied().collect();
            sorted_removed.sort_unstable();
            let mut visited = HashSet::with_capacity(removed_set.len());
            let mut post_order = Vec::with_capacity(removed_set.len());
            fn visit_post_order(
                id: NodeId,
                removed_set: &HashSet<NodeId>,
                committed: &HashMap<NodeId, MaterializedNode>,
                visited: &mut HashSet<NodeId>,
                out: &mut Vec<NodeId>,
            ) {
                if !visited.insert(id) {
                    return;
                }
                if let Some(prev) = committed.get(&id) {
                    for &cid in &prev.children {
                        if removed_set.contains(&cid) {
                            visit_post_order(cid, removed_set, committed, visited, out);
                        }
                    }
                }
                out.push(id);
            }
            for id in sorted_removed {
                visit_post_order(
                    id,
                    &removed_set,
                    &self.committed,
                    &mut visited,
                    &mut post_order,
                );
            }
            for id in post_order {
                self.encoder.push(&RenderOp::DisposeNode { node_id: id });
                any_layout_dirty = true;
            }
        }

        // 5. Mark root layout dirty once if any structural/layout property changed.
        if any_layout_dirty {
            if let Some(root_id) = next_root {
                self.encoder
                    .push(&RenderOp::MarkLayoutDirty { node_id: root_id });
            }
        }

        self.committed = next_nodes;
        self.committed_root = next_root;

        if self.encoder.is_empty() {
            Vec::new()
        } else {
            self.encoder.as_bytes().to_vec()
        }
    }
}

fn emit_all_props(enc: &mut RenderOpEncoder, n: &MaterializedNode) {
    if !n.visible || n.pointer_events != PointerEventsMode::Auto {
        enc.push(&RenderOp::SetVisibility {
            node_id: n.node_id,
            visible: n.visible,
            pointer_events: n.pointer_events,
        });
    }
    if (n.opacity - 1.0).abs() > 1e-4 {
        enc.push(&RenderOp::SetOpacity {
            node_id: n.node_id,
            opacity: n.opacity,
        });
    }
    if n.transform != [1.0, 0.0, 0.0, 1.0, 0.0, 0.0] {
        enc.push(&RenderOp::SetTransform {
            node_id: n.node_id,
            matrix: n.transform,
        });
    }
    if n.background_color[3] > 0 {
        enc.push(&RenderOp::SetBackgroundColor {
            node_id: n.node_id,
            color: n.background_color,
        });
    }
    if n.border_radius.iter().any(|&r| r != 0.0) {
        enc.push(&RenderOp::SetBorderRadius {
            node_id: n.node_id,
            radii: n.border_radius,
        });
    }
    if n.borders.iter().any(|b| b.width > 0.0) {
        enc.push(&RenderOp::SetBorders {
            node_id: n.node_id,
            top: n.borders[0],
            right: n.borders[1],
            bottom: n.borders[2],
            left: n.borders[3],
        });
    }
    if n.clip_overflow {
        enc.push(&RenderOp::SetClip {
            node_id: n.node_id,
            clip_overflow: true,
        });
    }
    if n.has_z_index {
        enc.push(&RenderOp::SetZIndex {
            node_id: n.node_id,
            z_index: n.z_index,
            has_z_index: true,
        });
    }
    if let Some((angle_deg, stops)) = &n.linear_gradient {
        enc.push(&RenderOp::SetLinearGradient {
            node_id: n.node_id,
            angle_deg: *angle_deg,
            stops: stops.clone(),
        });
    }
    if !n.box_shadows.is_empty() {
        enc.push(&RenderOp::SetBoxShadows {
            node_id: n.node_id,
            shadows: n.box_shadows.clone(),
        });
    }
    if !n.background_image_url.is_empty() {
        enc.push(&RenderOp::SetBackgroundImage {
            node_id: n.node_id,
            url: n.background_image_url.clone(),
        });
    }
    if n.backdrop_blur_sigma > 0.01 {
        enc.push(&RenderOp::SetBackdropFilter {
            node_id: n.node_id,
            blur_sigma: n.backdrop_blur_sigma,
        });
    }
    emit_content_props(enc, n);
}

fn emit_text_op(enc: &mut RenderOpEncoder, node_id: NodeId, t: &MaterializedText) {
    enc.push(&RenderOp::SetTextContent {
        node_id,
        text: t.text.clone(),
        font_size: t.font_size,
        line_height: t.line_height,
        font_weight: t.font_weight,
        font_style: t.font_style,
        text_align: t.text_align,
        ellipsis: t.ellipsis,
        nowrap: t.nowrap,
        max_lines: t.max_lines,
        color: t.color,
        font_family: t.font_family.clone(),
        padding_left: t.padding_left,
        padding_top: t.padding_top,
        padding_right: t.padding_right,
        padding_bottom: t.padding_bottom,
        text_decoration: t.text_decoration,
    });
}

fn emit_rich_text_op(enc: &mut RenderOpEncoder, node_id: NodeId, rt: &MaterializedRichText) {
    enc.push(&RenderOp::SetRichTextContent {
        node_id,
        runs: rt.runs.clone(),
        line_height: rt.line_height,
        text_align: rt.text_align,
        ellipsis: rt.ellipsis,
        nowrap: rt.nowrap,
        max_lines: rt.max_lines,
        padding_left: rt.padding_left,
        padding_top: rt.padding_top,
        padding_right: rt.padding_right,
        padding_bottom: rt.padding_bottom,
    });
}

fn emit_image_op(enc: &mut RenderOpEncoder, node_id: NodeId, src: &str, mode: ImageResizeMode) {
    enc.push(&RenderOp::SetImageProps {
        node_id,
        src: src.to_owned(),
        mode,
    });
}

fn emit_input_op(enc: &mut RenderOpEncoder, node_id: NodeId, inp: &MaterializedInput) {
    enc.push(&RenderOp::SetInputProps {
        node_id,
        value: inp.value.clone(),
        placeholder: inp.placeholder.clone(),
        multiline: inp.multiline,
        password: inp.password,
        disabled: inp.disabled,
        focused: inp.focused,
        auto_height: inp.auto_height,
        adjust_position: inp.adjust_position,
        input_type: inp.input_type,
        confirm_type: inp.confirm_type,
        max_length: inp.max_length,
        font_size: inp.font_size,
        line_height: inp.line_height,
        color: inp.color,
        placeholder_color: inp.placeholder_color,
        padding_left: inp.padding_left,
        padding_top: inp.padding_top,
        padding_right: inp.padding_right,
        padding_bottom: inp.padding_bottom,
    });
}

fn emit_scroll_op(enc: &mut RenderOpEncoder, node_id: NodeId, sc: &MaterializedScroll) {
    enc.push(&RenderOp::SetScrollProps {
        node_id,
        scroll_x: sc.scroll_x,
        scroll_y: sc.scroll_y,
        bounces: sc.bounces,
        show_scrollbar: sc.show_scrollbar,
        refresher_enabled: sc.refresher_enabled,
        refresher_triggered: sc.refresher_triggered,
        scroll_enabled: sc.scroll_enabled,
        paging_enabled: sc.paging_enabled,
        fast_deceleration: sc.fast_deceleration,
        scroll_with_animation: sc.scroll_with_animation,
        refresher_default_style: sc.refresher_default_style,
        refresher_background: sc.refresher_background,
        refresher_threshold: sc.refresher_threshold,
        scroll_left: sc.scroll_left,
        scroll_top: sc.scroll_top,
        cache_extent: sc.cache_extent,
        programmatic_scroll_seq: sc.programmatic_scroll_seq,
        refresher_triggered_seq: sc.refresher_triggered_seq,
        refresher_slot_node_id: sc.refresher_slot_node_id,
        snap_interval: sc.snap_interval,
    });
}

fn emit_grid_op(enc: &mut RenderOpEncoder, node_id: NodeId, g: &MaterializedGrid) {
    enc.push(&RenderOp::SetGridProps {
        node_id,
        grid_type: g.grid_type,
        cross_axis_count: g.cross_axis_count,
        main_axis_gap: g.main_axis_gap,
        cross_axis_gap: g.cross_axis_gap,
    });
}

fn emit_swiper_op(enc: &mut RenderOpEncoder, node_id: NodeId, sw: &MaterializedSwiper) {
    enc.push(&RenderOp::SetSwiperProps {
        node_id,
        current: sw.current,
        vertical: sw.vertical,
        circular: sw.circular,
        autoplay: sw.autoplay,
        interval_ms: sw.interval_ms,
        duration_ms: sw.duration_ms,
        indicator_dots: sw.indicator_dots,
        indicator_color: sw.indicator_color,
        indicator_active_color: sw.indicator_active_color,
        previous_margin: sw.previous_margin,
        next_margin: sw.next_margin,
        display_multiple_items: sw.display_multiple_items,
        current_seq: sw.current_seq,
    });
}

fn emit_sheet_op(enc: &mut RenderOpEncoder, node_id: NodeId, sh: &MaterializedDraggableSheet) {
    enc.push(&RenderOp::SetDraggableSheetProps {
        node_id,
        initial_child_size: sh.initial_child_size,
        min_child_size: sh.min_child_size,
        max_child_size: sh.max_child_size,
        snap: sh.snap,
    });
}

fn emit_content_props(enc: &mut RenderOpEncoder, n: &MaterializedNode) {
    if let Some(t) = &n.text_content {
        emit_text_op(enc, n.node_id, t);
    }
    if let Some(rt) = &n.rich_text_content {
        emit_rich_text_op(enc, n.node_id, rt);
    }
    if let Some((src, mode)) = &n.image_props {
        emit_image_op(enc, n.node_id, src, *mode);
    }
    if let Some(inp) = &n.input_props {
        emit_input_op(enc, n.node_id, inp);
    }
    if let Some(sc) = &n.scroll_props {
        emit_scroll_op(enc, n.node_id, sc);
    }
    if let Some((child_count, default_item_extent)) = n.list_builder_props {
        enc.push(&RenderOp::SetListBuilderProps {
            node_id: n.node_id,
            child_count,
            default_item_extent,
        });
    }
    if let Some(g) = &n.grid_props {
        emit_grid_op(enc, n.node_id, g);
    }
    if let Some((offset_top, allow_overlapping)) = n.sticky_props {
        enc.push(&RenderOp::SetStickyHeaderProps {
            node_id: n.node_id,
            offset_top,
            allow_overlapping,
        });
    }
    if let Some(sw) = &n.swiper_props {
        emit_swiper_op(enc, n.node_id, sw);
    }
    if let Some(sh) = &n.sheet_props {
        emit_sheet_op(enc, n.node_id, sh);
    }
    if let Some(tag) = &n.hero_tag {
        enc.push(&RenderOp::SetHeroProps {
            node_id: n.node_id,
            tag: tag.clone(),
        });
    }
    if let Some(tex_id) = n.texture_id {
        enc.push(&RenderOp::SetTextureId {
            node_id: n.node_id,
            texture_id: tex_id,
        });
    }
}

/// Compare scroll props while ignoring live `scroll_left`/`scroll_top` echoed back
/// from Flutter's native scroll synchronization unless `programmatic_scroll_seq` changed.
fn scroll_props_changed(
    prev: &Option<MaterializedScroll>,
    next: &Option<MaterializedScroll>,
) -> bool {
    match (prev, next) {
        (None, None) => false,
        (Some(a), Some(b)) => {
            if a.programmatic_scroll_seq != b.programmatic_scroll_seq
                || a.refresher_triggered_seq != b.refresher_triggered_seq
            {
                return true;
            }
            a.scroll_x != b.scroll_x
                || a.scroll_y != b.scroll_y
                || a.bounces != b.bounces
                || a.show_scrollbar != b.show_scrollbar
                || a.refresher_enabled != b.refresher_enabled
                || a.refresher_triggered != b.refresher_triggered
                || a.scroll_enabled != b.scroll_enabled
                || a.paging_enabled != b.paging_enabled
                || a.fast_deceleration != b.fast_deceleration
                || a.scroll_with_animation != b.scroll_with_animation
                || a.refresher_default_style != b.refresher_default_style
                || a.refresher_background != b.refresher_background
                || a.refresher_threshold != b.refresher_threshold
                || a.cache_extent != b.cache_extent
                || a.refresher_slot_node_id != b.refresher_slot_node_id
                || a.snap_interval != b.snap_interval
        }
        _ => true,
    }
}

/// Emit only properties that differ from `prev`. Returns `true` if layout may be affected.
fn emit_changed_props(
    enc: &mut RenderOpEncoder,
    prev: &MaterializedNode,
    next: &MaterializedNode,
) -> bool {
    let mut layout_dirty = prev.layout_signature != next.layout_signature;

    if prev.visible != next.visible || prev.pointer_events != next.pointer_events {
        enc.push(&RenderOp::SetVisibility {
            node_id: next.node_id,
            visible: next.visible,
            pointer_events: next.pointer_events,
        });
    }
    if (prev.opacity - next.opacity).abs() > 1e-4 {
        enc.push(&RenderOp::SetOpacity {
            node_id: next.node_id,
            opacity: next.opacity,
        });
    }
    if prev.transform != next.transform {
        enc.push(&RenderOp::SetTransform {
            node_id: next.node_id,
            matrix: next.transform,
        });
    }
    if prev.background_color != next.background_color {
        enc.push(&RenderOp::SetBackgroundColor {
            node_id: next.node_id,
            color: next.background_color,
        });
    }
    if prev.border_radius != next.border_radius {
        enc.push(&RenderOp::SetBorderRadius {
            node_id: next.node_id,
            radii: next.border_radius,
        });
    }
    if prev.borders != next.borders {
        enc.push(&RenderOp::SetBorders {
            node_id: next.node_id,
            top: next.borders[0],
            right: next.borders[1],
            bottom: next.borders[2],
            left: next.borders[3],
        });
        let border_layout_changed = prev.borders.iter().zip(next.borders.iter()).any(|(a, b)| {
            (a.width - b.width).abs() > 1e-3
                || (a.style == crate::render_op::BorderLineStyle::None)
                    != (b.style == crate::render_op::BorderLineStyle::None)
        });
        if border_layout_changed {
            layout_dirty = true;
        }
    }
    if prev.clip_overflow != next.clip_overflow {
        enc.push(&RenderOp::SetClip {
            node_id: next.node_id,
            clip_overflow: next.clip_overflow,
        });
    }
    if prev.z_index != next.z_index || prev.has_z_index != next.has_z_index {
        enc.push(&RenderOp::SetZIndex {
            node_id: next.node_id,
            z_index: next.z_index,
            has_z_index: next.has_z_index,
        });
    }
    if prev.linear_gradient != next.linear_gradient {
        let (angle_deg, stops) = next.linear_gradient.clone().unwrap_or((0.0, Vec::new()));
        enc.push(&RenderOp::SetLinearGradient {
            node_id: next.node_id,
            angle_deg,
            stops,
        });
    }
    if prev.box_shadows != next.box_shadows {
        enc.push(&RenderOp::SetBoxShadows {
            node_id: next.node_id,
            shadows: next.box_shadows.clone(),
        });
    }
    if prev.background_image_url != next.background_image_url {
        enc.push(&RenderOp::SetBackgroundImage {
            node_id: next.node_id,
            url: next.background_image_url.clone(),
        });
    }
    if (prev.backdrop_blur_sigma - next.backdrop_blur_sigma).abs() > 0.01 {
        enc.push(&RenderOp::SetBackdropFilter {
            node_id: next.node_id,
            blur_sigma: next.backdrop_blur_sigma,
        });
    }
    if prev.text_content != next.text_content {
        if let Some(t) = &next.text_content {
            emit_text_op(enc, next.node_id, t);
            let style_changed = prev.text_content.as_ref().map_or(true, |p| {
                (p.font_size - t.font_size).abs() > 1e-3
                    || (p.line_height - t.line_height).abs() > 1e-3
                    || p.font_weight != t.font_weight
                    || p.font_style != t.font_style
                    || p.font_family != t.font_family
                    || p.nowrap != t.nowrap
                    || p.ellipsis != t.ellipsis
                    || p.max_lines != t.max_lines
                    || (p.padding_left - t.padding_left).abs() > 1e-3
                    || (p.padding_top - t.padding_top).abs() > 1e-3
                    || (p.padding_right - t.padding_right).abs() > 1e-3
                    || (p.padding_bottom - t.padding_bottom).abs() > 1e-3
            });
            if style_changed {
                layout_dirty = true;
            }
        }
    }
    if prev.rich_text_content != next.rich_text_content {
        if let Some(rt) = &next.rich_text_content {
            emit_rich_text_op(enc, next.node_id, rt);
            let style_changed = prev.rich_text_content.as_ref().map_or(true, |p| {
                (p.line_height - rt.line_height).abs() > 1e-3
                    || p.nowrap != rt.nowrap
                    || p.ellipsis != rt.ellipsis
                    || p.max_lines != rt.max_lines
                    || (p.padding_left - rt.padding_left).abs() > 1e-3
                    || (p.padding_top - rt.padding_top).abs() > 1e-3
                    || (p.padding_right - rt.padding_right).abs() > 1e-3
                    || (p.padding_bottom - rt.padding_bottom).abs() > 1e-3
                    || p.runs.len() != rt.runs.len()
                    || p.runs.iter().zip(rt.runs.iter()).any(|(a, b)| {
                        (a.font_size - b.font_size).abs() > 1e-3
                            || a.font_weight != b.font_weight
                            || a.font_style != b.font_style
                            || a.font_family != b.font_family
                    })
            });
            if style_changed {
                layout_dirty = true;
            }
        }
    }
    if prev.image_props != next.image_props {
        if let Some((src, mode)) = &next.image_props {
            emit_image_op(enc, next.node_id, src, *mode);
            layout_dirty = true;
        }
    }
    if prev.input_props != next.input_props {
        if let Some(inp) = &next.input_props {
            emit_input_op(enc, next.node_id, inp);
        }
    }
    if scroll_props_changed(&prev.scroll_props, &next.scroll_props) {
        if let Some(sc) = &next.scroll_props {
            emit_scroll_op(enc, next.node_id, sc);
        }
    }
    if prev.list_builder_props != next.list_builder_props {
        if let Some((child_count, default_item_extent)) = next.list_builder_props {
            enc.push(&RenderOp::SetListBuilderProps {
                node_id: next.node_id,
                child_count,
                default_item_extent,
            });
            layout_dirty = true;
        }
    }
    if prev.grid_props != next.grid_props {
        if let Some(g) = &next.grid_props {
            emit_grid_op(enc, next.node_id, g);
            layout_dirty = true;
        }
    }
    if prev.sticky_props != next.sticky_props {
        if let Some((offset_top, allow_overlapping)) = next.sticky_props {
            enc.push(&RenderOp::SetStickyHeaderProps {
                node_id: next.node_id,
                offset_top,
                allow_overlapping,
            });
        }
    }
    if prev.swiper_props != next.swiper_props {
        if let Some(sw) = &next.swiper_props {
            emit_swiper_op(enc, next.node_id, sw);
        }
    }
    if prev.sheet_props != next.sheet_props {
        if let Some(sh) = &next.sheet_props {
            emit_sheet_op(enc, next.node_id, sh);
        }
    }
    if prev.hero_tag != next.hero_tag {
        if let Some(tag) = &next.hero_tag {
            enc.push(&RenderOp::SetHeroProps {
                node_id: next.node_id,
                tag: tag.clone(),
            });
        }
    }
    if prev.texture_id != next.texture_id {
        enc.push(&RenderOp::SetTextureId {
            node_id: next.node_id,
            texture_id: next.texture_id.unwrap_or(-1),
        });
    }

    layout_dirty
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::render_op::{BorderLineStyle, RenderOpDecoder};

    fn make_view_node(node_id: NodeId, children: Vec<NodeId>) -> MaterializedNode {
        let zero_border = BorderEdgeOp {
            width: 0.0,
            style: BorderLineStyle::None,
            color: [0, 0, 0, 0],
        };
        MaterializedNode {
            node_id,
            kind: RenderNodeKind::View,
            children,
            visible: true,
            pointer_events: PointerEventsMode::Auto,
            opacity: 1.0,
            transform: [1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
            background_color: [0, 0, 0, 0],
            border_radius: [0.0; 4],
            borders: [zero_border; 4],
            clip_overflow: false,
            z_index: 0,
            has_z_index: false,
            linear_gradient: None,
            box_shadows: Vec::new(),
            background_image_url: String::new(),
            backdrop_blur_sigma: 0.0,
            text_content: None,
            rich_text_content: None,
            image_props: None,
            input_props: None,
            scroll_props: None,
            list_builder_props: None,
            grid_props: None,
            sticky_props: None,
            swiper_props: None,
            sheet_props: None,
            hero_tag: None,
            texture_id: None,
            layout_signature: 0,
        }
    }

    #[test]
    fn disposes_removed_subtree_children_before_parents() {
        let mut tracker = RenderCommitTracker::new();
        let initial: HashMap<NodeId, MaterializedNode> = [
            (1, make_view_node(1, vec![55])),
            (55, make_view_node(55, vec![56])),
            (56, make_view_node(56, vec![57])),
            (57, make_view_node(57, vec![])),
        ]
        .into_iter()
        .collect();
        let _ = tracker.diff_and_encode(Some(1), initial, false);

        // Remove the nested subtree 55 -> 56 -> 57 in one commit.
        let next: HashMap<NodeId, MaterializedNode> = [(1, make_view_node(1, vec![]))]
            .into_iter()
            .collect();
        let bytes = tracker.diff_and_encode(Some(1), next, false);
        let ops = RenderOpDecoder::decode_all(&bytes).expect("decode render ops");
        let disposed: Vec<NodeId> = ops
            .into_iter()
            .filter_map(|op| match op {
                RenderOp::DisposeNode { node_id } => Some(node_id),
                _ => None,
            })
            .collect();
        assert_eq!(disposed, vec![57, 56, 55]);
    }
}
