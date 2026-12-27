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
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedRichText {
    pub runs: Vec<RichTextRunOp>,
    pub line_height: f32,
    pub text_align: TextAlignKind,
    pub ellipsis: bool,
    pub nowrap: bool,
    pub max_lines: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MaterializedInput {
    pub value: String,
    pub placeholder: String,
    pub multiline: bool,
    pub password: bool,
    pub disabled: bool,
    pub focused: bool,
    pub max_length: i32,
    pub font_size: f32,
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

        // 4. Dispose removed nodes.
        let mut removed: Vec<NodeId> = self
            .committed
            .keys()
            .copied()
            .filter(|id| !next_nodes.contains_key(id))
            .collect();
        removed.sort_unstable();
        for id in removed {
            self.encoder.push(&RenderOp::DisposeNode { node_id: id });
            any_layout_dirty = true;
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

fn emit_content_props(enc: &mut RenderOpEncoder, n: &MaterializedNode) {
    if let Some(t) = &n.text_content {
        enc.push(&RenderOp::SetTextContent {
            node_id: n.node_id,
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
        });
    }
    if let Some(rt) = &n.rich_text_content {
        enc.push(&RenderOp::SetRichTextContent {
            node_id: n.node_id,
            runs: rt.runs.clone(),
            line_height: rt.line_height,
            text_align: rt.text_align,
            ellipsis: rt.ellipsis,
            nowrap: rt.nowrap,
            max_lines: rt.max_lines,
        });
    }
    if let Some((src, mode)) = &n.image_props {
        enc.push(&RenderOp::SetImageProps {
            node_id: n.node_id,
            src: src.clone(),
            mode: *mode,
        });
    }
    if let Some(inp) = &n.input_props {
        enc.push(&RenderOp::SetInputProps {
            node_id: n.node_id,
            value: inp.value.clone(),
            placeholder: inp.placeholder.clone(),
            multiline: inp.multiline,
            password: inp.password,
            disabled: inp.disabled,
            focused: inp.focused,
            max_length: inp.max_length,
            font_size: inp.font_size,
            color: inp.color,
            placeholder_color: inp.placeholder_color,
            padding_left: inp.padding_left,
            padding_top: inp.padding_top,
            padding_right: inp.padding_right,
            padding_bottom: inp.padding_bottom,
        });
    }
    if let Some(sc) = &n.scroll_props {
        enc.push(&RenderOp::SetScrollProps {
            node_id: n.node_id,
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
    if let Some((child_count, default_item_extent)) = n.list_builder_props {
        enc.push(&RenderOp::SetListBuilderProps {
            node_id: n.node_id,
            child_count,
            default_item_extent,
        });
    }
    if let Some(g) = &n.grid_props {
        enc.push(&RenderOp::SetGridProps {
            node_id: n.node_id,
            grid_type: g.grid_type,
            cross_axis_count: g.cross_axis_count,
            main_axis_gap: g.main_axis_gap,
            cross_axis_gap: g.cross_axis_gap,
        });
    }
    if let Some((offset_top, allow_overlapping)) = n.sticky_props {
        enc.push(&RenderOp::SetStickyHeaderProps {
            node_id: n.node_id,
            offset_top,
            allow_overlapping,
        });
    }
    if let Some(sw) = &n.swiper_props {
        enc.push(&RenderOp::SetSwiperProps {
            node_id: n.node_id,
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
    if let Some(sh) = &n.sheet_props {
        enc.push(&RenderOp::SetDraggableSheetProps {
            node_id: n.node_id,
            initial_child_size: sh.initial_child_size,
            min_child_size: sh.min_child_size,
            max_child_size: sh.max_child_size,
            snap: sh.snap,
        });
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
        layout_dirty = true;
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
        let (angle_deg, stops) = next
            .linear_gradient
            .clone()
            .unwrap_or((0.0, Vec::new()));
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
            enc.push(&RenderOp::SetTextContent {
                node_id: next.node_id,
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
            });
            layout_dirty = true;
        }
    }
    if prev.rich_text_content != next.rich_text_content {
        if let Some(rt) = &next.rich_text_content {
            enc.push(&RenderOp::SetRichTextContent {
                node_id: next.node_id,
                runs: rt.runs.clone(),
                line_height: rt.line_height,
                text_align: rt.text_align,
                ellipsis: rt.ellipsis,
                nowrap: rt.nowrap,
                max_lines: rt.max_lines,
            });
            layout_dirty = true;
        }
    }
    if prev.image_props != next.image_props {
        if let Some((src, mode)) = &next.image_props {
            enc.push(&RenderOp::SetImageProps {
                node_id: next.node_id,
                src: src.clone(),
                mode: *mode,
            });
            layout_dirty = true;
        }
    }
    if prev.input_props != next.input_props {
        if let Some(inp) = &next.input_props {
            enc.push(&RenderOp::SetInputProps {
                node_id: next.node_id,
                value: inp.value.clone(),
                placeholder: inp.placeholder.clone(),
                multiline: inp.multiline,
                password: inp.password,
                disabled: inp.disabled,
                focused: inp.focused,
                max_length: inp.max_length,
                font_size: inp.font_size,
                color: inp.color,
                placeholder_color: inp.placeholder_color,
                padding_left: inp.padding_left,
                padding_top: inp.padding_top,
                padding_right: inp.padding_right,
                padding_bottom: inp.padding_bottom,
            });
        }
    }
    if prev.scroll_props != next.scroll_props {
        if let Some(sc) = &next.scroll_props {
            enc.push(&RenderOp::SetScrollProps {
                node_id: next.node_id,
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
            enc.push(&RenderOp::SetGridProps {
                node_id: next.node_id,
                grid_type: g.grid_type,
                cross_axis_count: g.cross_axis_count,
                main_axis_gap: g.main_axis_gap,
                cross_axis_gap: g.cross_axis_gap,
            });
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
            enc.push(&RenderOp::SetSwiperProps {
                node_id: next.node_id,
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
    }
    if prev.sheet_props != next.sheet_props {
        if let Some(sh) = &next.sheet_props {
            enc.push(&RenderOp::SetDraggableSheetProps {
                node_id: next.node_id,
                initial_child_size: sh.initial_child_size,
                min_child_size: sh.min_child_size,
                max_child_size: sh.max_child_size,
                snap: sh.snap,
            });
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
