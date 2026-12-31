//! Bounds-checked binary `RenderOp` v1 decoder.

use std::fmt;

use super::types::*;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RenderOpDecodeError {
    Truncated { offset: usize, needed: usize },
    BadMagic([u8; 4]),
    UnsupportedVersion(u16),
    UnknownOpcode(u8),
    InvalidEnumValue { field: &'static str, value: u8 },
    InvalidUtf8 { offset: usize },
    TrailingBytes(usize),
}

impl fmt::Display for RenderOpDecodeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Truncated { offset, needed } => {
                write!(f, "truncated RenderOp stream at byte {offset} (needed {needed} bytes)")
            }
            Self::BadMagic(magic) => write!(f, "invalid RenderOp magic: {magic:?}"),
            Self::UnsupportedVersion(v) => write!(f, "unsupported RenderOp version: {v}"),
            Self::UnknownOpcode(op) => write!(f, "unknown RenderOp opcode: 0x{op:02x}"),
            Self::InvalidEnumValue { field, value } => {
                write!(f, "invalid enum value {value} for field `{field}`")
            }
            Self::InvalidUtf8 { offset } => write!(f, "invalid UTF-8 string at byte {offset}"),
            Self::TrailingBytes(n) => write!(f, "{n} unexpected trailing bytes after op_count"),
        }
    }
}

impl std::error::Error for RenderOpDecodeError {}

/// Bounds-checked decoder for a `RenderOp` v1 byte batch.
pub struct RenderOpDecoder<'a> {
    buf: &'a [u8],
    offset: usize,
    remaining_ops: u32,
}

impl<'a> RenderOpDecoder<'a> {
    pub fn new(buf: &'a [u8]) -> Result<Self, RenderOpDecodeError> {
        if buf.len() < RENDER_OP_HEADER_BYTES {
            return Err(RenderOpDecodeError::Truncated {
                offset: 0,
                needed: RENDER_OP_HEADER_BYTES,
            });
        }
        let magic = [buf[0], buf[1], buf[2], buf[3]];
        if magic != RENDER_OP_MAGIC {
            return Err(RenderOpDecodeError::BadMagic(magic));
        }
        let version = u16::from_le_bytes([buf[4], buf[5]]);
        if version != RENDER_OP_VERSION {
            return Err(RenderOpDecodeError::UnsupportedVersion(version));
        }
        let op_count = u32::from_le_bytes([buf[8], buf[9], buf[10], buf[11]]);
        Ok(Self {
            buf,
            offset: RENDER_OP_HEADER_BYTES,
            remaining_ops: op_count,
        })
    }

    pub fn decode_all(buf: &'a [u8]) -> Result<Vec<RenderOp>, RenderOpDecodeError> {
        let mut decoder = Self::new(buf)?;
        let mut out = Vec::with_capacity(decoder.remaining_ops as usize);
        while let Some(op) = decoder.next_op()? {
            out.push(op);
        }
        if decoder.offset != decoder.buf.len() {
            return Err(RenderOpDecodeError::TrailingBytes(
                decoder.buf.len() - decoder.offset,
            ));
        }
        Ok(out)
    }

    pub fn next_op(&mut self) -> Result<Option<RenderOp>, RenderOpDecodeError> {
        if self.remaining_ops == 0 {
            return Ok(None);
        }
        self.remaining_ops -= 1;
        let raw_opcode = self.u8()?;
        let opcode = RenderOpCode::from_u8(raw_opcode)
            .ok_or(RenderOpDecodeError::UnknownOpcode(raw_opcode))?;

        let op = match opcode {
            RenderOpCode::CreateNode => {
                let node_id = self.u32()?;
                let raw_kind = self.u8()?;
                let kind = RenderNodeKind::from_u8(raw_kind).ok_or(
                    RenderOpDecodeError::InvalidEnumValue {
                        field: "kind",
                        value: raw_kind,
                    },
                )?;
                RenderOp::CreateNode { node_id, kind }
            }
            RenderOpCode::DisposeNode => RenderOp::DisposeNode {
                node_id: self.u32()?,
            },
            RenderOpCode::SetRoot => RenderOp::SetRoot {
                node_id: self.u32()?,
            },
            RenderOpCode::AppendChild => RenderOp::AppendChild {
                parent: self.u32()?,
                child: self.u32()?,
            },
            RenderOpCode::InsertBefore => RenderOp::InsertBefore {
                parent: self.u32()?,
                child: self.u32()?,
                before: self.u32()?,
            },
            RenderOpCode::RemoveChild => RenderOp::RemoveChild {
                parent: self.u32()?,
                child: self.u32()?,
            },
            RenderOpCode::MoveChild => RenderOp::MoveChild {
                parent: self.u32()?,
                child: self.u32()?,
                before: self.u32()?,
            },
            RenderOpCode::MarkLayoutDirty => RenderOp::MarkLayoutDirty {
                node_id: self.u32()?,
            },
            RenderOpCode::SetVisibility => {
                let node_id = self.u32()?;
                let visible = self.bool()?;
                let raw_pe = self.u8()?;
                let pointer_events = PointerEventsMode::from_u8(raw_pe).ok_or(
                    RenderOpDecodeError::InvalidEnumValue {
                        field: "pointer_events",
                        value: raw_pe,
                    },
                )?;
                RenderOp::SetVisibility {
                    node_id,
                    visible,
                    pointer_events,
                }
            }
            RenderOpCode::SetOpacity => RenderOp::SetOpacity {
                node_id: self.u32()?,
                opacity: self.f32()?,
            },
            RenderOpCode::SetTransform => RenderOp::SetTransform {
                node_id: self.u32()?,
                matrix: [
                    self.f32()?,
                    self.f32()?,
                    self.f32()?,
                    self.f32()?,
                    self.f32()?,
                    self.f32()?,
                ],
            },
            RenderOpCode::SetBackgroundColor => RenderOp::SetBackgroundColor {
                node_id: self.u32()?,
                color: self.rgba()?,
            },
            RenderOpCode::SetBorderRadius => RenderOp::SetBorderRadius {
                node_id: self.u32()?,
                radii: [self.f32()?, self.f32()?, self.f32()?, self.f32()?],
            },
            RenderOpCode::SetBorders => {
                let node_id = self.u32()?;
                let top = self.border_edge()?;
                let right = self.border_edge()?;
                let bottom = self.border_edge()?;
                let left = self.border_edge()?;
                RenderOp::SetBorders {
                    node_id,
                    top,
                    right,
                    bottom,
                    left,
                }
            }
            RenderOpCode::SetClip => RenderOp::SetClip {
                node_id: self.u32()?,
                clip_overflow: self.bool()?,
            },
            RenderOpCode::SetZIndex => RenderOp::SetZIndex {
                node_id: self.u32()?,
                z_index: self.i32()?,
                has_z_index: self.bool()?,
            },
            RenderOpCode::SetLinearGradient => {
                let node_id = self.u32()?;
                let angle_deg = self.f32()?;
                let count = self.u16()? as usize;
                let mut stops = Vec::with_capacity(count);
                for _ in 0..count {
                    let color = self.rgba()?;
                    let has_pos = self.bool()?;
                    let pos = self.f32()?;
                    stops.push(GradientStopOp {
                        color,
                        position: has_pos.then_some(pos),
                    });
                }
                RenderOp::SetLinearGradient {
                    node_id,
                    angle_deg,
                    stops,
                }
            }
            RenderOpCode::SetBoxShadows => {
                let node_id = self.u32()?;
                let count = self.u16()? as usize;
                let mut shadows = Vec::with_capacity(count);
                for _ in 0..count {
                    shadows.push(BoxShadowOp {
                        inset: self.bool()?,
                        offset_x: self.f32()?,
                        offset_y: self.f32()?,
                        blur: self.f32()?,
                        spread: self.f32()?,
                        color: self.rgba()?,
                    });
                }
                RenderOp::SetBoxShadows { node_id, shadows }
            }
            RenderOpCode::SetBackgroundImage => RenderOp::SetBackgroundImage {
                node_id: self.u32()?,
                url: self.str()?,
            },
            RenderOpCode::SetBackdropFilter => RenderOp::SetBackdropFilter {
                node_id: self.u32()?,
                blur_sigma: self.f32()?,
            },
            RenderOpCode::SetTextContent => {
                let node_id = self.u32()?;
                let text = self.str()?;
                let font_size = self.f32()?;
                let line_height = self.f32()?;
                let font_weight = self.u16()?;
                let raw_style = self.u8()?;
                let font_style = TextFontStyle::from_u8(raw_style).ok_or(
                    RenderOpDecodeError::InvalidEnumValue {
                        field: "font_style",
                        value: raw_style,
                    },
                )?;
                let raw_align = self.u8()?;
                let text_align = TextAlignKind::from_u8(raw_align).ok_or(
                    RenderOpDecodeError::InvalidEnumValue {
                        field: "text_align",
                        value: raw_align,
                    },
                )?;
                let flags = self.u8()?;
                let max_lines = self.u32()?;
                let color = self.rgba()?;
                let font_family = self.str()?;
                let padding_left = self.f32()?;
                let padding_top = self.f32()?;
                let padding_right = self.f32()?;
                let padding_bottom = self.f32()?;
                RenderOp::SetTextContent {
                    node_id,
                    text,
                    font_size,
                    line_height,
                    font_weight,
                    font_style,
                    text_align,
                    ellipsis: (flags & 1) != 0,
                    nowrap: (flags & 2) != 0,
                    max_lines,
                    color,
                    font_family,
                    padding_left,
                    padding_top,
                    padding_right,
                    padding_bottom,
                    text_decoration: (flags >> 2) & 0x7,
                }
            }
            RenderOpCode::SetRichTextContent => {
                let node_id = self.u32()?;
                let count = self.u16()? as usize;
                let mut runs = Vec::with_capacity(count);
                for _ in 0..count {
                    let text = self.str()?;
                    let color = self.rgba()?;
                    let font_size = self.f32()?;
                    let font_weight = self.u16()?;
                    let raw_style = self.u8()?;
                    let font_style = TextFontStyle::from_u8(raw_style).ok_or(
                        RenderOpDecodeError::InvalidEnumValue {
                            field: "font_style",
                            value: raw_style,
                        },
                    )?;
                    let font_family = self.str()?;
                    let text_decoration = self.u8()?;
                    runs.push(RichTextRunOp {
                        text,
                        color,
                        font_size,
                        font_weight,
                        font_style,
                        font_family,
                        text_decoration,
                    });
                }
                let line_height = self.f32()?;
                let raw_align = self.u8()?;
                let text_align = TextAlignKind::from_u8(raw_align).ok_or(
                    RenderOpDecodeError::InvalidEnumValue {
                        field: "text_align",
                        value: raw_align,
                    },
                )?;
                let flags = self.u8()?;
                let max_lines = self.u32()?;
                let padding_left = self.f32()?;
                let padding_top = self.f32()?;
                let padding_right = self.f32()?;
                let padding_bottom = self.f32()?;
                RenderOp::SetRichTextContent {
                    node_id,
                    runs,
                    line_height,
                    text_align,
                    ellipsis: (flags & 1) != 0,
                    nowrap: (flags & 2) != 0,
                    max_lines,
                    padding_left,
                    padding_top,
                    padding_right,
                    padding_bottom,
                }
            }
            RenderOpCode::SetImageProps => {
                let node_id = self.u32()?;
                let src = self.str()?;
                let raw_mode = self.u8()?;
                let mode = ImageResizeMode::from_u8(raw_mode).ok_or(
                    RenderOpDecodeError::InvalidEnumValue {
                        field: "mode",
                        value: raw_mode,
                    },
                )?;
                RenderOp::SetImageProps { node_id, src, mode }
            }
            RenderOpCode::SetInputProps => {
                let node_id = self.u32()?;
                let value = self.str()?;
                let placeholder = self.str()?;
                let flags = self.u8()?;
                let input_type = self.u8()?;
                let confirm_type = self.u8()?;
                let max_length = self.i32()?;
                let font_size = self.f32()?;
                let line_height = self.f32()?;
                let color = self.rgba()?;
                let placeholder_color = self.rgba()?;
                let padding_left = self.f32()?;
                let padding_top = self.f32()?;
                let padding_right = self.f32()?;
                let padding_bottom = self.f32()?;
                RenderOp::SetInputProps {
                    node_id,
                    value,
                    placeholder,
                    multiline: (flags & 1) != 0,
                    password: (flags & 2) != 0,
                    disabled: (flags & 4) != 0,
                    focused: (flags & 8) != 0,
                    auto_height: (flags & 16) != 0,
                    adjust_position: (flags & 32) != 0,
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
                }
            }
            RenderOpCode::SetScrollProps => {
                let node_id = self.u32()?;
                let flags = self.u16()?;
                let raw_style = self.u8()?;
                let refresher_default_style = RefresherDefaultStyle::from_u8(raw_style).ok_or(
                    RenderOpDecodeError::InvalidEnumValue {
                        field: "refresher_default_style",
                        value: raw_style,
                    },
                )?;
                let refresher_background = self.rgba()?;
                let refresher_threshold = self.f32()?;
                let scroll_left = self.f32()?;
                let scroll_top = self.f32()?;
                let cache_extent = self.f32()?;
                let programmatic_scroll_seq = self.u32()?;
                let refresher_triggered_seq = self.u32()?;
                let refresher_slot_node_id = self.u32()?;
                let snap_interval = self.f32()?;
                RenderOp::SetScrollProps {
                    node_id,
                    scroll_x: (flags & 1) != 0,
                    scroll_y: (flags & 2) != 0,
                    bounces: (flags & 4) != 0,
                    show_scrollbar: (flags & 8) != 0,
                    refresher_enabled: (flags & 16) != 0,
                    refresher_triggered: (flags & 32) != 0,
                    scroll_enabled: (flags & 64) != 0,
                    paging_enabled: (flags & 128) != 0,
                    fast_deceleration: (flags & 256) != 0,
                    scroll_with_animation: (flags & 512) != 0,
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
                }
            }
            RenderOpCode::SetListBuilderProps => RenderOp::SetListBuilderProps {
                node_id: self.u32()?,
                child_count: self.u32()?,
                default_item_extent: self.f32()?,
            },
            RenderOpCode::SetGridProps => {
                let node_id = self.u32()?;
                let raw_type = self.u8()?;
                let grid_type = GridLayoutKind::from_u8(raw_type).ok_or(
                    RenderOpDecodeError::InvalidEnumValue {
                        field: "grid_type",
                        value: raw_type,
                    },
                )?;
                let cross_axis_count = self.u32()?;
                let main_axis_gap = self.f32()?;
                let cross_axis_gap = self.f32()?;
                RenderOp::SetGridProps {
                    node_id,
                    grid_type,
                    cross_axis_count,
                    main_axis_gap,
                    cross_axis_gap,
                }
            }
            RenderOpCode::SetStickyHeaderProps => RenderOp::SetStickyHeaderProps {
                node_id: self.u32()?,
                offset_top: self.f32()?,
                allow_overlapping: self.bool()?,
            },
            RenderOpCode::SetSwiperProps => {
                let node_id = self.u32()?;
                let current = self.u32()?;
                let flags = self.u8()?;
                let interval_ms = self.u32()?;
                let duration_ms = self.u32()?;
                let indicator_color = self.rgba()?;
                let indicator_active_color = self.rgba()?;
                let previous_margin = self.f32()?;
                let next_margin = self.f32()?;
                let display_multiple_items = self.u32()?;
                let current_seq = self.u32()?;
                RenderOp::SetSwiperProps {
                    node_id,
                    current,
                    vertical: (flags & 1) != 0,
                    circular: (flags & 2) != 0,
                    autoplay: (flags & 4) != 0,
                    indicator_dots: (flags & 8) != 0,
                    interval_ms,
                    duration_ms,
                    indicator_color,
                    indicator_active_color,
                    previous_margin,
                    next_margin,
                    display_multiple_items,
                    current_seq,
                }
            }
            RenderOpCode::SetDraggableSheetProps => RenderOp::SetDraggableSheetProps {
                node_id: self.u32()?,
                initial_child_size: self.f32()?,
                min_child_size: self.f32()?,
                max_child_size: self.f32()?,
                snap: self.bool()?,
            },
            RenderOpCode::SetHeroProps => RenderOp::SetHeroProps {
                node_id: self.u32()?,
                tag: self.str()?,
            },
            RenderOpCode::SetInspectorHighlight => RenderOp::SetInspectorHighlight {
                node_id: self.u32()?,
                visible: self.bool()?,
            },
            RenderOpCode::TakeSnapshot => RenderOp::TakeSnapshot {
                node_id: self.u32()?,
                request_id: self.u64()?,
            },
            RenderOpCode::SetTextureId => RenderOp::SetTextureId {
                node_id: self.u32()?,
                texture_id: self.i64()?,
            },
            RenderOpCode::SetPageProps => {
                let background_color = self.rgba()?;
                let background_color_top = self.rgba()?;
                let background_color_bottom = self.rgba()?;
                let background_text_style = self.u8()?;
                let flags = self.u8()?;
                let on_reach_bottom_distance = self.f32()?;
                let scroll_to_top = self.f32()?;
                let scroll_to_duration_ms = self.u32()?;
                let scroll_to_seq = self.u32()?;
                let refresh_seq = self.u32()?;
                RenderOp::SetPageProps {
                    background_color,
                    background_color_top,
                    background_color_bottom,
                    background_text_style,
                    disable_scroll: (flags & 1) != 0,
                    enable_pull_down_refresh: (flags & 2) != 0,
                    pull_down_refreshing: (flags & 4) != 0,
                    on_reach_bottom_distance,
                    scroll_to_top,
                    scroll_to_duration_ms,
                    scroll_to_seq,
                    refresh_seq,
                }
            }
        };
        Ok(Some(op))
    }

    fn take(&mut self, n: usize) -> Result<&'a [u8], RenderOpDecodeError> {
        let end = self
            .offset
            .checked_add(n)
            .ok_or(RenderOpDecodeError::Truncated {
                offset: self.offset,
                needed: n,
            })?;
        if end > self.buf.len() {
            return Err(RenderOpDecodeError::Truncated {
                offset: self.offset,
                needed: n,
            });
        }
        let slice = &self.buf[self.offset..end];
        self.offset = end;
        Ok(slice)
    }

    fn u8(&mut self) -> Result<u8, RenderOpDecodeError> {
        Ok(self.take(1)?[0])
    }

    fn bool(&mut self) -> Result<bool, RenderOpDecodeError> {
        Ok(self.u8()? != 0)
    }

    fn u16(&mut self) -> Result<u16, RenderOpDecodeError> {
        let b = self.take(2)?;
        Ok(u16::from_le_bytes([b[0], b[1]]))
    }

    fn u32(&mut self) -> Result<u32, RenderOpDecodeError> {
        let b = self.take(4)?;
        Ok(u32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn i32(&mut self) -> Result<i32, RenderOpDecodeError> {
        let b = self.take(4)?;
        Ok(i32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn u64(&mut self) -> Result<u64, RenderOpDecodeError> {
        let b = self.take(8)?;
        Ok(u64::from_le_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }

    fn i64(&mut self) -> Result<i64, RenderOpDecodeError> {
        let b = self.take(8)?;
        Ok(i64::from_le_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }

    fn f32(&mut self) -> Result<f32, RenderOpDecodeError> {
        let b = self.take(4)?;
        Ok(f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn rgba(&mut self) -> Result<[u8; 4], RenderOpDecodeError> {
        let b = self.take(4)?;
        Ok([b[0], b[1], b[2], b[3]])
    }

    fn str(&mut self) -> Result<String, RenderOpDecodeError> {
        let len = self.u32()? as usize;
        let start = self.offset;
        let b = self.take(len)?;
        std::str::from_utf8(b)
            .map(str::to_owned)
            .map_err(|_| RenderOpDecodeError::InvalidUtf8 { offset: start })
    }

    fn border_edge(&mut self) -> Result<BorderEdgeOp, RenderOpDecodeError> {
        let width = self.f32()?;
        let raw_style = self.u8()?;
        let style = BorderLineStyle::from_u8(raw_style).ok_or(
            RenderOpDecodeError::InvalidEnumValue {
                field: "border_style",
                value: raw_style,
            },
        )?;
        let color = self.rgba()?;
        Ok(BorderEdgeOp {
            width,
            style,
            color,
        })
    }
}
