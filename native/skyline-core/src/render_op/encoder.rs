//! Little-endian binary `RenderOp` v1 encoder.

use super::types::*;

#[derive(Debug, Clone)]
pub struct RenderOpEncoder {
    buf: Vec<u8>,
    op_count: u32,
}

impl Default for RenderOpEncoder {
    fn default() -> Self {
        Self::new()
    }
}

impl RenderOpEncoder {
    pub fn new() -> Self {
        Self::with_capacity(256)
    }

    pub fn with_capacity(capacity: usize) -> Self {
        let mut encoder = Self {
            buf: Vec::with_capacity(capacity.max(RENDER_OP_HEADER_BYTES)),
            op_count: 0,
        };
        encoder.write_header();
        encoder
    }

    fn write_header(&mut self) {
        self.buf.clear();
        self.buf.extend_from_slice(&RENDER_OP_MAGIC);
        self.buf.extend_from_slice(&RENDER_OP_VERSION.to_le_bytes());
        self.buf.extend_from_slice(&0u16.to_le_bytes());
        self.buf.extend_from_slice(&0u32.to_le_bytes());
        self.op_count = 0;
    }

    /// Clear encoded operations while keeping the backing allocation.
    pub fn reset(&mut self) {
        self.write_header();
    }

    pub fn op_count(&self) -> u32 {
        self.op_count
    }

    pub fn is_empty(&self) -> bool {
        self.op_count == 0
    }

    pub fn push(&mut self, op: &RenderOp) {
        self.op_count = self.op_count.saturating_add(1);
        match op {
            RenderOp::CreateNode { node_id, kind } => {
                self.u8(RenderOpCode::CreateNode as u8);
                self.u32(*node_id);
                self.u8(*kind as u8);
            }
            RenderOp::DisposeNode { node_id } => {
                self.u8(RenderOpCode::DisposeNode as u8);
                self.u32(*node_id);
            }
            RenderOp::SetRoot { node_id } => {
                self.u8(RenderOpCode::SetRoot as u8);
                self.u32(*node_id);
            }
            RenderOp::AppendChild { parent, child } => {
                self.u8(RenderOpCode::AppendChild as u8);
                self.u32(*parent);
                self.u32(*child);
            }
            RenderOp::InsertBefore {
                parent,
                child,
                before,
            } => {
                self.u8(RenderOpCode::InsertBefore as u8);
                self.u32(*parent);
                self.u32(*child);
                self.u32(*before);
            }
            RenderOp::RemoveChild { parent, child } => {
                self.u8(RenderOpCode::RemoveChild as u8);
                self.u32(*parent);
                self.u32(*child);
            }
            RenderOp::MoveChild {
                parent,
                child,
                before,
            } => {
                self.u8(RenderOpCode::MoveChild as u8);
                self.u32(*parent);
                self.u32(*child);
                self.u32(*before);
            }
            RenderOp::MarkLayoutDirty { node_id } => {
                self.u8(RenderOpCode::MarkLayoutDirty as u8);
                self.u32(*node_id);
            }
            RenderOp::SetVisibility {
                node_id,
                visible,
                pointer_events,
            } => {
                self.u8(RenderOpCode::SetVisibility as u8);
                self.u32(*node_id);
                self.bool(*visible);
                self.u8(*pointer_events as u8);
            }
            RenderOp::SetOpacity { node_id, opacity } => {
                self.u8(RenderOpCode::SetOpacity as u8);
                self.u32(*node_id);
                self.f32(*opacity);
            }
            RenderOp::SetTransform { node_id, matrix } => {
                self.u8(RenderOpCode::SetTransform as u8);
                self.u32(*node_id);
                for value in matrix {
                    self.f32(*value);
                }
            }
            RenderOp::SetBackgroundColor { node_id, color } => {
                self.u8(RenderOpCode::SetBackgroundColor as u8);
                self.u32(*node_id);
                self.rgba(*color);
            }
            RenderOp::SetBorderRadius { node_id, radii } => {
                self.u8(RenderOpCode::SetBorderRadius as u8);
                self.u32(*node_id);
                for r in radii {
                    self.f32(*r);
                }
            }
            RenderOp::SetBorders {
                node_id,
                top,
                right,
                bottom,
                left,
            } => {
                self.u8(RenderOpCode::SetBorders as u8);
                self.u32(*node_id);
                for edge in [top, right, bottom, left] {
                    self.f32(edge.width);
                    self.u8(edge.style as u8);
                    self.rgba(edge.color);
                }
            }
            RenderOp::SetClip {
                node_id,
                clip_overflow,
            } => {
                self.u8(RenderOpCode::SetClip as u8);
                self.u32(*node_id);
                self.bool(*clip_overflow);
            }
            RenderOp::SetZIndex {
                node_id,
                z_index,
                has_z_index,
            } => {
                self.u8(RenderOpCode::SetZIndex as u8);
                self.u32(*node_id);
                self.i32(*z_index);
                self.bool(*has_z_index);
            }
            RenderOp::SetLinearGradient {
                node_id,
                angle_deg,
                stops,
            } => {
                self.u8(RenderOpCode::SetLinearGradient as u8);
                self.u32(*node_id);
                self.f32(*angle_deg);
                let count = stops.len().min(u16::MAX as usize) as u16;
                self.u16(count);
                for stop in stops.iter().take(count as usize) {
                    self.rgba(stop.color);
                    match stop.position {
                        Some(pos) => {
                            self.u8(1);
                            self.f32(pos);
                        }
                        None => {
                            self.u8(0);
                            self.f32(0.0);
                        }
                    }
                }
            }
            RenderOp::SetBoxShadows { node_id, shadows } => {
                self.u8(RenderOpCode::SetBoxShadows as u8);
                self.u32(*node_id);
                let count = shadows.len().min(u16::MAX as usize) as u16;
                self.u16(count);
                for shadow in shadows.iter().take(count as usize) {
                    self.bool(shadow.inset);
                    self.f32(shadow.offset_x);
                    self.f32(shadow.offset_y);
                    self.f32(shadow.blur);
                    self.f32(shadow.spread);
                    self.rgba(shadow.color);
                }
            }
            RenderOp::SetBackgroundImage { node_id, url } => {
                self.u8(RenderOpCode::SetBackgroundImage as u8);
                self.u32(*node_id);
                self.str(url);
            }
            RenderOp::SetBackdropFilter {
                node_id,
                blur_sigma,
            } => {
                self.u8(RenderOpCode::SetBackdropFilter as u8);
                self.u32(*node_id);
                self.f32(*blur_sigma);
            }
            RenderOp::SetTextContent {
                node_id,
                text,
                font_size,
                line_height,
                font_weight,
                font_style,
                text_align,
                ellipsis,
                nowrap,
                max_lines,
                color,
                font_family,
                padding_left,
                padding_top,
                padding_right,
                padding_bottom,
                text_decoration,
            } => {
                self.u8(RenderOpCode::SetTextContent as u8);
                self.u32(*node_id);
                self.str(text);
                self.f32(*font_size);
                self.f32(*line_height);
                self.u16(*font_weight);
                self.u8(*font_style as u8);
                self.u8(*text_align as u8);
                let flags = (u8::from(*ellipsis))
                    | (u8::from(*nowrap) << 1)
                    | ((*text_decoration & 0x7) << 2);
                self.u8(flags);
                self.u32(*max_lines);
                self.rgba(*color);
                self.str(font_family);
                self.f32(*padding_left);
                self.f32(*padding_top);
                self.f32(*padding_right);
                self.f32(*padding_bottom);
            }
            RenderOp::SetRichTextContent {
                node_id,
                runs,
                line_height,
                text_align,
                ellipsis,
                nowrap,
                max_lines,
                padding_left,
                padding_top,
                padding_right,
                padding_bottom,
            } => {
                self.u8(RenderOpCode::SetRichTextContent as u8);
                self.u32(*node_id);
                let count = runs.len().min(u16::MAX as usize) as u16;
                self.u16(count);
                for run in runs.iter().take(count as usize) {
                    self.str(&run.text);
                    self.rgba(run.color);
                    self.f32(run.font_size);
                    self.u16(run.font_weight);
                    self.u8(run.font_style as u8);
                    self.str(&run.font_family);
                    self.u8(run.text_decoration);
                }
                self.f32(*line_height);
                self.u8(*text_align as u8);
                let flags = (u8::from(*ellipsis)) | (u8::from(*nowrap) << 1);
                self.u8(flags);
                self.u32(*max_lines);
                self.f32(*padding_left);
                self.f32(*padding_top);
                self.f32(*padding_right);
                self.f32(*padding_bottom);
            }
            RenderOp::SetImageProps { node_id, src, mode } => {
                self.u8(RenderOpCode::SetImageProps as u8);
                self.u32(*node_id);
                self.str(src);
                self.u8(*mode as u8);
            }
            RenderOp::SetInputProps {
                node_id,
                value,
                placeholder,
                multiline,
                password,
                disabled,
                focused,
                auto_height,
                adjust_position,
                input_type,
                confirm_type,
                max_length,
                font_size,
                line_height,
                color,
                placeholder_color,
                padding_left,
                padding_top,
                padding_right,
                padding_bottom,
            } => {
                self.u8(RenderOpCode::SetInputProps as u8);
                self.u32(*node_id);
                self.str(value);
                self.str(placeholder);
                let flags = (u8::from(*multiline))
                    | (u8::from(*password) << 1)
                    | (u8::from(*disabled) << 2)
                    | (u8::from(*focused) << 3)
                    | (u8::from(*auto_height) << 4)
                    | (u8::from(*adjust_position) << 5);
                self.u8(flags);
                self.u8(*input_type);
                self.u8(*confirm_type);
                self.i32(*max_length);
                self.f32(*font_size);
                self.f32(*line_height);
                self.rgba(*color);
                self.rgba(*placeholder_color);
                self.f32(*padding_left);
                self.f32(*padding_top);
                self.f32(*padding_right);
                self.f32(*padding_bottom);
            }
            RenderOp::SetScrollProps {
                node_id,
                scroll_x,
                scroll_y,
                bounces,
                show_scrollbar,
                refresher_enabled,
                refresher_triggered,
                scroll_enabled,
                paging_enabled,
                fast_deceleration,
                scroll_with_animation,
                refresher_default_style,
                refresher_background,
                refresher_threshold,
                scroll_left,
                scroll_top,
                cache_extent,
                programmatic_scroll_seq,
                refresher_triggered_seq,
                refresher_slot_node_id,
                snap_interval,
            } => {
                self.u8(RenderOpCode::SetScrollProps as u8);
                self.u32(*node_id);
                let flags: u16 = (u16::from(*scroll_x))
                    | (u16::from(*scroll_y) << 1)
                    | (u16::from(*bounces) << 2)
                    | (u16::from(*show_scrollbar) << 3)
                    | (u16::from(*refresher_enabled) << 4)
                    | (u16::from(*refresher_triggered) << 5)
                    | (u16::from(*scroll_enabled) << 6)
                    | (u16::from(*paging_enabled) << 7)
                    | (u16::from(*fast_deceleration) << 8)
                    | (u16::from(*scroll_with_animation) << 9);
                self.u16(flags);
                self.u8(*refresher_default_style as u8);
                self.rgba(*refresher_background);
                self.f32(*refresher_threshold);
                self.f32(*scroll_left);
                self.f32(*scroll_top);
                self.f32(*cache_extent);
                self.u32(*programmatic_scroll_seq);
                self.u32(*refresher_triggered_seq);
                self.u32(*refresher_slot_node_id);
                self.f32(*snap_interval);
            }
            RenderOp::SetListBuilderProps {
                node_id,
                child_count,
                default_item_extent,
            } => {
                self.u8(RenderOpCode::SetListBuilderProps as u8);
                self.u32(*node_id);
                self.u32(*child_count);
                self.f32(*default_item_extent);
            }
            RenderOp::SetGridProps {
                node_id,
                grid_type,
                cross_axis_count,
                main_axis_gap,
                cross_axis_gap,
            } => {
                self.u8(RenderOpCode::SetGridProps as u8);
                self.u32(*node_id);
                self.u8(*grid_type as u8);
                self.u32(*cross_axis_count);
                self.f32(*main_axis_gap);
                self.f32(*cross_axis_gap);
            }
            RenderOp::SetStickyHeaderProps {
                node_id,
                offset_top,
                allow_overlapping,
            } => {
                self.u8(RenderOpCode::SetStickyHeaderProps as u8);
                self.u32(*node_id);
                self.f32(*offset_top);
                self.bool(*allow_overlapping);
            }
            RenderOp::SetSwiperProps {
                node_id,
                current,
                vertical,
                circular,
                autoplay,
                interval_ms,
                duration_ms,
                indicator_dots,
                indicator_color,
                indicator_active_color,
                previous_margin,
                next_margin,
                display_multiple_items,
                current_seq,
            } => {
                self.u8(RenderOpCode::SetSwiperProps as u8);
                self.u32(*node_id);
                self.u32(*current);
                let flags = (u8::from(*vertical))
                    | (u8::from(*circular) << 1)
                    | (u8::from(*autoplay) << 2)
                    | (u8::from(*indicator_dots) << 3);
                self.u8(flags);
                self.u32(*interval_ms);
                self.u32(*duration_ms);
                self.rgba(*indicator_color);
                self.rgba(*indicator_active_color);
                self.f32(*previous_margin);
                self.f32(*next_margin);
                self.u32(*display_multiple_items);
                self.u32(*current_seq);
            }
            RenderOp::SetDraggableSheetProps {
                node_id,
                initial_child_size,
                min_child_size,
                max_child_size,
                snap,
            } => {
                self.u8(RenderOpCode::SetDraggableSheetProps as u8);
                self.u32(*node_id);
                self.f32(*initial_child_size);
                self.f32(*min_child_size);
                self.f32(*max_child_size);
                self.bool(*snap);
            }
            RenderOp::SetHeroProps { node_id, tag } => {
                self.u8(RenderOpCode::SetHeroProps as u8);
                self.u32(*node_id);
                self.str(tag);
            }
            RenderOp::SetInspectorHighlight { node_id, visible } => {
                self.u8(RenderOpCode::SetInspectorHighlight as u8);
                self.u32(*node_id);
                self.bool(*visible);
            }
            RenderOp::TakeSnapshot {
                node_id,
                request_id,
            } => {
                self.u8(RenderOpCode::TakeSnapshot as u8);
                self.u32(*node_id);
                self.u64(*request_id);
            }
            RenderOp::SetTextureId {
                node_id,
                texture_id,
            } => {
                self.u8(RenderOpCode::SetTextureId as u8);
                self.u32(*node_id);
                self.i64(*texture_id);
            }
            RenderOp::SetPageProps {
                background_color,
                background_color_top,
                background_color_bottom,
                background_text_style,
                disable_scroll,
                enable_pull_down_refresh,
                pull_down_refreshing,
                on_reach_bottom_distance,
                scroll_to_top,
                scroll_to_duration_ms,
                scroll_to_seq,
                refresh_seq,
            } => {
                self.u8(RenderOpCode::SetPageProps as u8);
                self.rgba(*background_color);
                self.rgba(*background_color_top);
                self.rgba(*background_color_bottom);
                self.u8(*background_text_style);
                let mut flags = 0u8;
                if *disable_scroll {
                    flags |= 1;
                }
                if *enable_pull_down_refresh {
                    flags |= 2;
                }
                if *pull_down_refreshing {
                    flags |= 4;
                }
                self.u8(flags);
                self.f32(*on_reach_bottom_distance);
                self.f32(*scroll_to_top);
                self.u32(*scroll_to_duration_ms);
                self.u32(*scroll_to_seq);
                self.u32(*refresh_seq);
            }
        }
    }

    /// Patch the header's `op_count` and borrow the complete encoded byte slice.
    pub fn as_bytes(&mut self) -> &[u8] {
        self.buf[8..12].copy_from_slice(&self.op_count.to_le_bytes());
        &self.buf
    }

    /// Consume the encoder and return the complete encoded byte vector.
    pub fn finish(mut self) -> Vec<u8> {
        let _ = self.as_bytes();
        self.buf
    }

    fn u8(&mut self, v: u8) {
        self.buf.push(v);
    }

    fn bool(&mut self, v: bool) {
        self.buf.push(u8::from(v));
    }

    fn u16(&mut self, v: u16) {
        self.buf.extend_from_slice(&v.to_le_bytes());
    }

    fn u32(&mut self, v: u32) {
        self.buf.extend_from_slice(&v.to_le_bytes());
    }

    fn i32(&mut self, v: i32) {
        self.buf.extend_from_slice(&v.to_le_bytes());
    }

    fn u64(&mut self, v: u64) {
        self.buf.extend_from_slice(&v.to_le_bytes());
    }

    fn i64(&mut self, v: i64) {
        self.buf.extend_from_slice(&v.to_le_bytes());
    }

    fn f32(&mut self, v: f32) {
        self.buf.extend_from_slice(&v.to_le_bytes());
    }

    fn rgba(&mut self, color: [u8; 4]) {
        self.buf.extend_from_slice(&color);
    }

    fn str(&mut self, s: &str) {
        let bytes = s.as_bytes();
        self.u32(bytes.len() as u32);
        self.buf.extend_from_slice(bytes);
    }
}

