//! Compact little-endian binary `RenderOp` v1 codec (ADR-0036).
//!
//! Shared by `native/skyline-core`, `native/skyline-ffi`, and Dart
//! `sdks/flutter/skyline_flutter/lib/core/render_op.dart`.

use std::fmt;

/// Magic bytes prefixing every encoded `RenderOp` batch (`"TSRO"`).
pub const RENDER_OP_MAGIC: [u8; 4] = *b"TSRO";
/// Wire format version frozen by ADR-0036.
pub const RENDER_OP_VERSION: u16 = 1;
/// Header size in bytes: `magic[4] + version(u16) + flags(u16) + op_count(u32)`.
pub const RENDER_OP_HEADER_BYTES: usize = 12;

/// Compact integer identity for every Skyline render node (`0` = invalid / null).
pub type NodeId = u32;
pub const INVALID_NODE_ID: NodeId = 0;

/// Strongly typed Skyline render node categories aligned with WeChat Skyline.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum RenderNodeKind {
    View = 1,
    Text = 2,
    TextSpan = 3,
    WidgetSpan = 4,
    Image = 5,
    Input = 6,
    ScrollView = 7,
    ListView = 8,
    ListBuilder = 9,
    ListBuilderItem = 10,
    GridView = 11,
    GridBuilder = 12,
    GridBuilderItem = 13,
    StickySection = 14,
    StickyHeader = 15,
    NestedScrollHeader = 16,
    NestedScrollBody = 17,
    DraggableSheet = 18,
    Swiper = 19,
    PickerViewColumn = 20,
    Hero = 21,
    OpenContainer = 22,
    Snapshot = 23,
    BackdropFilter = 24,
    Texture = 25,
    Selection = 26,
}

impl RenderNodeKind {
    pub fn from_u8(raw: u8) -> Option<Self> {
        Some(match raw {
            1 => Self::View,
            2 => Self::Text,
            3 => Self::TextSpan,
            4 => Self::WidgetSpan,
            5 => Self::Image,
            6 => Self::Input,
            7 => Self::ScrollView,
            8 => Self::ListView,
            9 => Self::ListBuilder,
            10 => Self::ListBuilderItem,
            11 => Self::GridView,
            12 => Self::GridBuilder,
            13 => Self::GridBuilderItem,
            14 => Self::StickySection,
            15 => Self::StickyHeader,
            16 => Self::NestedScrollHeader,
            17 => Self::NestedScrollBody,
            18 => Self::DraggableSheet,
            19 => Self::Swiper,
            20 => Self::PickerViewColumn,
            21 => Self::Hero,
            22 => Self::OpenContainer,
            23 => Self::Snapshot,
            24 => Self::BackdropFilter,
            25 => Self::Texture,
            26 => Self::Selection,
            _ => return None,
        })
    }

    pub fn from_tag(tag: &str) -> Self {
        match tag {
            "text" => Self::Text,
            "span" => Self::TextSpan,
            "image" => Self::Image,
            "input" | "textarea" => Self::Input,
            "scroll-view" => Self::ScrollView,
            "list-view" => Self::ListView,
            "list-builder" => Self::ListBuilder,
            "grid-view" => Self::GridView,
            "grid-builder" => Self::GridBuilder,
            "sticky-section" => Self::StickySection,
            "sticky-header" => Self::StickyHeader,
            "nested-scroll-header" => Self::NestedScrollHeader,
            "nested-scroll-body" => Self::NestedScrollBody,
            "draggable-sheet" => Self::DraggableSheet,
            "swiper" => Self::Swiper,
            "picker-view-column" => Self::PickerViewColumn,
            "share-element" => Self::Hero,
            "open-container" => Self::OpenContainer,
            "snapshot" => Self::Snapshot,
            "canvas" | "video" | "camera" | "live-player" | "live-pusher" => Self::Texture,
            _ => Self::View,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum PointerEventsMode {
    Auto = 0,
    None = 1,
}

impl PointerEventsMode {
    pub fn from_u8(v: u8) -> Option<Self> {
        match v {
            0 => Some(Self::Auto),
            1 => Some(Self::None),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum BorderLineStyle {
    None = 0,
    Solid = 1,
    Dashed = 2,
    Dotted = 3,
    Double = 4,
}

impl BorderLineStyle {
    pub fn from_u8(v: u8) -> Option<Self> {
        match v {
            0 => Some(Self::None),
            1 => Some(Self::Solid),
            2 => Some(Self::Dashed),
            3 => Some(Self::Dotted),
            4 => Some(Self::Double),
            _ => None,
        }
    }

    pub fn from_css_name(name: &str) -> Self {
        match name {
            "solid" => Self::Solid,
            "dashed" => Self::Dashed,
            "dotted" => Self::Dotted,
            "double" => Self::Double,
            _ => Self::None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BorderEdgeOp {
    pub width: f32,
    pub style: BorderLineStyle,
    pub color: [u8; 4],
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GradientStopOp {
    pub color: [u8; 4],
    pub position: Option<f32>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BoxShadowOp {
    pub inset: bool,
    pub offset_x: f32,
    pub offset_y: f32,
    pub blur: f32,
    pub spread: f32,
    pub color: [u8; 4],
}

/// One styled inline run inside a Skyline `<text>` rich paragraph.
#[derive(Debug, Clone, PartialEq)]
pub struct RichTextRunOp {
    pub text: String,
    pub color: [u8; 4],
    pub font_size: f32,
    pub font_weight: u16,
    pub font_style: TextFontStyle,
    pub font_family: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum TextFontStyle {
    Normal = 0,
    Italic = 1,
}

impl TextFontStyle {
    pub fn from_u8(v: u8) -> Option<Self> {
        match v {
            0 => Some(Self::Normal),
            1 => Some(Self::Italic),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum TextAlignKind {
    Left = 0,
    Center = 1,
    Right = 2,
    Justify = 3,
}

impl TextAlignKind {
    pub fn from_u8(v: u8) -> Option<Self> {
        match v {
            0 => Some(Self::Left),
            1 => Some(Self::Center),
            2 => Some(Self::Right),
            3 => Some(Self::Justify),
            _ => None,
        }
    }
}

/// All 13 WeChat `<image mode="...">` modes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum ImageResizeMode {
    ScaleToFill = 0,
    AspectFit = 1,
    AspectFill = 2,
    WidthFix = 3,
    HeightFix = 4,
    Top = 5,
    Bottom = 6,
    Center = 7,
    Left = 8,
    Right = 9,
    TopLeft = 10,
    TopRight = 11,
    BottomLeft = 12,
    BottomRight = 13,
}

impl ImageResizeMode {
    pub fn from_u8(v: u8) -> Option<Self> {
        Some(match v {
            0 => Self::ScaleToFill,
            1 => Self::AspectFit,
            2 => Self::AspectFill,
            3 => Self::WidthFix,
            4 => Self::HeightFix,
            5 => Self::Top,
            6 => Self::Bottom,
            7 => Self::Center,
            8 => Self::Left,
            9 => Self::Right,
            10 => Self::TopLeft,
            11 => Self::TopRight,
            12 => Self::BottomLeft,
            13 => Self::BottomRight,
            _ => return None,
        })
    }

    pub fn from_wechat_mode(mode: &str) -> Self {
        match mode {
            "aspectFit" => Self::AspectFit,
            "aspectFill" => Self::AspectFill,
            "widthFix" => Self::WidthFix,
            "heightFix" => Self::HeightFix,
            "top" => Self::Top,
            "bottom" => Self::Bottom,
            "center" => Self::Center,
            "left" => Self::Left,
            "right" => Self::Right,
            "top left" => Self::TopLeft,
            "top right" => Self::TopRight,
            "bottom left" => Self::BottomLeft,
            "bottom right" => Self::BottomRight,
            _ => Self::ScaleToFill,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum GridLayoutKind {
    Aligned = 0,
    Masonry = 1,
}

impl GridLayoutKind {
    pub fn from_u8(v: u8) -> Option<Self> {
        match v {
            0 => Some(Self::Aligned),
            1 => Some(Self::Masonry),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum RefresherDefaultStyle {
    None = 0,
    Black = 1,
    White = 2,
}

impl RefresherDefaultStyle {
    pub fn from_u8(v: u8) -> Option<Self> {
        match v {
            0 => Some(Self::None),
            1 => Some(Self::Black),
            2 => Some(Self::White),
            _ => None,
        }
    }

    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "none" | "" => Self::None,
            "white" => Self::White,
            _ => Self::Black,
        }
    }
}

/// Wire opcodes frozen by ADR-0036.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum RenderOpCode {
    CreateNode = 0x01,
    DisposeNode = 0x02,
    SetRoot = 0x03,

    AppendChild = 0x10,
    InsertBefore = 0x11,
    RemoveChild = 0x12,
    MoveChild = 0x13,

    MarkLayoutDirty = 0x20,
    SetVisibility = 0x21,
    SetOpacity = 0x22,
    SetTransform = 0x23,
    SetBackgroundColor = 0x24,
    SetBorderRadius = 0x25,
    SetBorders = 0x26,
    SetClip = 0x27,
    SetZIndex = 0x28,
    SetLinearGradient = 0x29,
    SetBoxShadows = 0x2A,
    SetBackgroundImage = 0x2B,
    SetBackdropFilter = 0x2C,

    SetTextContent = 0x30,
    SetImageProps = 0x31,
    SetInputProps = 0x32,
    SetRichTextContent = 0x33,

    SetScrollProps = 0x40,
    SetListBuilderProps = 0x41,
    SetGridProps = 0x42,
    SetStickyHeaderProps = 0x43,
    SetSwiperProps = 0x44,
    SetDraggableSheetProps = 0x45,
    SetHeroProps = 0x46,

    SetInspectorHighlight = 0x50,
    TakeSnapshot = 0x51,
    SetTextureId = 0x52,
}

impl RenderOpCode {
    pub fn from_u8(raw: u8) -> Option<Self> {
        Some(match raw {
            0x01 => Self::CreateNode,
            0x02 => Self::DisposeNode,
            0x03 => Self::SetRoot,
            0x10 => Self::AppendChild,
            0x11 => Self::InsertBefore,
            0x12 => Self::RemoveChild,
            0x13 => Self::MoveChild,
            0x20 => Self::MarkLayoutDirty,
            0x21 => Self::SetVisibility,
            0x22 => Self::SetOpacity,
            0x23 => Self::SetTransform,
            0x24 => Self::SetBackgroundColor,
            0x25 => Self::SetBorderRadius,
            0x26 => Self::SetBorders,
            0x27 => Self::SetClip,
            0x28 => Self::SetZIndex,
            0x29 => Self::SetLinearGradient,
            0x2A => Self::SetBoxShadows,
            0x2B => Self::SetBackgroundImage,
            0x2C => Self::SetBackdropFilter,
            0x30 => Self::SetTextContent,
            0x31 => Self::SetImageProps,
            0x32 => Self::SetInputProps,
            0x33 => Self::SetRichTextContent,
            0x40 => Self::SetScrollProps,
            0x41 => Self::SetListBuilderProps,
            0x42 => Self::SetGridProps,
            0x43 => Self::SetStickyHeaderProps,
            0x44 => Self::SetSwiperProps,
            0x45 => Self::SetDraggableSheetProps,
            0x46 => Self::SetHeroProps,
            0x50 => Self::SetInspectorHighlight,
            0x51 => Self::TakeSnapshot,
            0x52 => Self::SetTextureId,
            _ => return None,
        })
    }
}

/// Incremental render instruction emitted by Rust `skyline-core` and consumed by Dart `skyline_flutter`.
#[derive(Debug, Clone, PartialEq)]
pub enum RenderOp {
    CreateNode {
        node_id: NodeId,
        kind: RenderNodeKind,
    },
    DisposeNode {
        node_id: NodeId,
    },
    SetRoot {
        node_id: NodeId,
    },
    AppendChild {
        parent: NodeId,
        child: NodeId,
    },
    InsertBefore {
        parent: NodeId,
        child: NodeId,
        before: NodeId,
    },
    RemoveChild {
        parent: NodeId,
        child: NodeId,
    },
    MoveChild {
        parent: NodeId,
        child: NodeId,
        before: NodeId,
    },
    MarkLayoutDirty {
        node_id: NodeId,
    },
    SetVisibility {
        node_id: NodeId,
        visible: bool,
        pointer_events: PointerEventsMode,
    },
    SetOpacity {
        node_id: NodeId,
        opacity: f32,
    },
    SetTransform {
        node_id: NodeId,
        matrix: [f32; 6],
    },
    SetBackgroundColor {
        node_id: NodeId,
        color: [u8; 4],
    },
    SetBorderRadius {
        node_id: NodeId,
        radii: [f32; 4],
    },
    SetBorders {
        node_id: NodeId,
        top: BorderEdgeOp,
        right: BorderEdgeOp,
        bottom: BorderEdgeOp,
        left: BorderEdgeOp,
    },
    SetClip {
        node_id: NodeId,
        clip_overflow: bool,
    },
    SetZIndex {
        node_id: NodeId,
        z_index: i32,
        has_z_index: bool,
    },
    SetLinearGradient {
        node_id: NodeId,
        angle_deg: f32,
        stops: Vec<GradientStopOp>,
    },
    SetBoxShadows {
        node_id: NodeId,
        shadows: Vec<BoxShadowOp>,
    },
    SetBackgroundImage {
        node_id: NodeId,
        url: String,
    },
    SetBackdropFilter {
        node_id: NodeId,
        blur_sigma: f32,
    },
    SetTextContent {
        node_id: NodeId,
        text: String,
        font_size: f32,
        line_height: f32,
        font_weight: u16,
        font_style: TextFontStyle,
        text_align: TextAlignKind,
        ellipsis: bool,
        nowrap: bool,
        max_lines: u32,
        color: [u8; 4],
        font_family: String,
    },
    SetRichTextContent {
        node_id: NodeId,
        runs: Vec<RichTextRunOp>,
        line_height: f32,
        text_align: TextAlignKind,
        ellipsis: bool,
        nowrap: bool,
        max_lines: u32,
    },
    SetImageProps {
        node_id: NodeId,
        src: String,
        mode: ImageResizeMode,
    },
    SetInputProps {
        node_id: NodeId,
        value: String,
        placeholder: String,
        multiline: bool,
        password: bool,
        disabled: bool,
        focused: bool,
        max_length: i32,
        font_size: f32,
        color: [u8; 4],
        placeholder_color: [u8; 4],
        padding_left: f32,
        padding_top: f32,
        padding_right: f32,
        padding_bottom: f32,
    },
    SetScrollProps {
        node_id: NodeId,
        scroll_x: bool,
        scroll_y: bool,
        bounces: bool,
        show_scrollbar: bool,
        refresher_enabled: bool,
        refresher_triggered: bool,
        scroll_enabled: bool,
        paging_enabled: bool,
        fast_deceleration: bool,
        scroll_with_animation: bool,
        refresher_default_style: RefresherDefaultStyle,
        refresher_background: [u8; 4],
        refresher_threshold: f32,
        scroll_left: f32,
        scroll_top: f32,
        cache_extent: f32,
        programmatic_scroll_seq: u32,
        refresher_triggered_seq: u32,
        refresher_slot_node_id: NodeId,
        snap_interval: f32,
    },
    SetListBuilderProps {
        node_id: NodeId,
        child_count: u32,
        default_item_extent: f32,
    },
    SetGridProps {
        node_id: NodeId,
        grid_type: GridLayoutKind,
        cross_axis_count: u32,
        main_axis_gap: f32,
        cross_axis_gap: f32,
    },
    SetStickyHeaderProps {
        node_id: NodeId,
        offset_top: f32,
        allow_overlapping: bool,
    },
    SetSwiperProps {
        node_id: NodeId,
        current: u32,
        vertical: bool,
        circular: bool,
        autoplay: bool,
        interval_ms: u32,
        duration_ms: u32,
        indicator_dots: bool,
        indicator_color: [u8; 4],
        indicator_active_color: [u8; 4],
        previous_margin: f32,
        next_margin: f32,
        display_multiple_items: u32,
        current_seq: u32,
    },
    SetDraggableSheetProps {
        node_id: NodeId,
        initial_child_size: f32,
        min_child_size: f32,
        max_child_size: f32,
        snap: bool,
    },
    SetHeroProps {
        node_id: NodeId,
        tag: String,
    },
    SetInspectorHighlight {
        node_id: NodeId,
        visible: bool,
    },
    TakeSnapshot {
        node_id: NodeId,
        request_id: u64,
    },
    SetTextureId {
        node_id: NodeId,
        texture_id: i64,
    },
}

/// Reusable little-endian encoder for a batch of `RenderOp`s.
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
            } => {
                self.u8(RenderOpCode::SetTextContent as u8);
                self.u32(*node_id);
                self.str(text);
                self.f32(*font_size);
                self.f32(*line_height);
                self.u16(*font_weight);
                self.u8(*font_style as u8);
                self.u8(*text_align as u8);
                let flags = (u8::from(*ellipsis)) | (u8::from(*nowrap) << 1);
                self.u8(flags);
                self.u32(*max_lines);
                self.rgba(*color);
                self.str(font_family);
            }
            RenderOp::SetRichTextContent {
                node_id,
                runs,
                line_height,
                text_align,
                ellipsis,
                nowrap,
                max_lines,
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
                }
                self.f32(*line_height);
                self.u8(*text_align as u8);
                let flags = (u8::from(*ellipsis)) | (u8::from(*nowrap) << 1);
                self.u8(flags);
                self.u32(*max_lines);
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
                max_length,
                font_size,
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
                    | (u8::from(*focused) << 3);
                self.u8(flags);
                self.i32(*max_length);
                self.f32(*font_size);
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
                    runs.push(RichTextRunOp {
                        text,
                        color,
                        font_size,
                        font_weight,
                        font_style,
                        font_family,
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
                RenderOp::SetRichTextContent {
                    node_id,
                    runs,
                    line_height,
                    text_align,
                    ellipsis: (flags & 1) != 0,
                    nowrap: (flags & 2) != 0,
                    max_lines,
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
                let max_length = self.i32()?;
                let font_size = self.f32()?;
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
                    max_length,
                    font_size,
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_every_render_op_variant() {
        let sample = vec![
            RenderOp::CreateNode {
                node_id: 1,
                kind: RenderNodeKind::View,
            },
            RenderOp::CreateNode {
                node_id: 2,
                kind: RenderNodeKind::Text,
            },
            RenderOp::SetRoot { node_id: 1 },
            RenderOp::AppendChild {
                parent: 1,
                child: 2,
            },
            RenderOp::InsertBefore {
                parent: 1,
                child: 3,
                before: 2,
            },
            RenderOp::MoveChild {
                parent: 1,
                child: 3,
                before: 0,
            },
            RenderOp::RemoveChild {
                parent: 1,
                child: 3,
            },
            RenderOp::MarkLayoutDirty { node_id: 1 },
            RenderOp::SetVisibility {
                node_id: 1,
                visible: true,
                pointer_events: PointerEventsMode::None,
            },
            RenderOp::SetOpacity {
                node_id: 1,
                opacity: 0.75,
            },
            RenderOp::SetTransform {
                node_id: 1,
                matrix: [1.0, 0.0, 0.0, 1.0, 12.5, -4.0],
            },
            RenderOp::SetBackgroundColor {
                node_id: 1,
                color: [7, 193, 96, 255],
            },
            RenderOp::SetBorderRadius {
                node_id: 1,
                radii: [8.0, 8.0, 4.0, 4.0],
            },
            RenderOp::SetBorders {
                node_id: 1,
                top: BorderEdgeOp {
                    width: 1.0,
                    style: BorderLineStyle::Solid,
                    color: [0, 0, 0, 255],
                },
                right: BorderEdgeOp {
                    width: 2.0,
                    style: BorderLineStyle::Dashed,
                    color: [255, 0, 0, 128],
                },
                bottom: BorderEdgeOp {
                    width: 0.5,
                    style: BorderLineStyle::Dotted,
                    color: [0, 255, 0, 255],
                },
                left: BorderEdgeOp {
                    width: 0.0,
                    style: BorderLineStyle::None,
                    color: [0, 0, 0, 0],
                },
            },
            RenderOp::SetClip {
                node_id: 1,
                clip_overflow: true,
            },
            RenderOp::SetZIndex {
                node_id: 1,
                z_index: -3,
                has_z_index: true,
            },
            RenderOp::SetLinearGradient {
                node_id: 1,
                angle_deg: 135.0,
                stops: vec![
                    GradientStopOp {
                        color: [255, 0, 0, 255],
                        position: Some(0.0),
                    },
                    GradientStopOp {
                        color: [0, 0, 255, 255],
                        position: None,
                    },
                ],
            },
            RenderOp::SetBoxShadows {
                node_id: 1,
                shadows: vec![BoxShadowOp {
                    inset: false,
                    offset_x: 0.0,
                    offset_y: 4.0,
                    blur: 12.0,
                    spread: 1.0,
                    color: [0, 0, 0, 40],
                }],
            },
            RenderOp::SetBackgroundImage {
                node_id: 1,
                url: "data:image/svg+xml;utf8,<svg/>".into(),
            },
            RenderOp::SetBackdropFilter {
                node_id: 1,
                blur_sigma: 12.0,
            },
            RenderOp::SetTextContent {
                node_id: 2,
                text: "微信 Skyline 按钮".into(),
                font_size: 17.0,
                line_height: 24.0,
                font_weight: 700,
                font_style: TextFontStyle::Italic,
                text_align: TextAlignKind::Center,
                ellipsis: true,
                nowrap: true,
                max_lines: 1,
                color: [255, 255, 255, 255],
                font_family: "PingFang SC".into(),
            },
            RenderOp::SetRichTextContent {
                node_id: 11,
                runs: vec![
                    RichTextRunOp {
                        text: "Hello ".into(),
                        color: [0, 0, 0, 255],
                        font_size: 16.0,
                        font_weight: 400,
                        font_style: TextFontStyle::Normal,
                        font_family: "sans-serif".into(),
                    },
                    RichTextRunOp {
                        text: "Skyline".into(),
                        color: [7, 193, 96, 255],
                        font_size: 16.0,
                        font_weight: 700,
                        font_style: TextFontStyle::Italic,
                        font_family: "sans-serif".into(),
                    },
                ],
                line_height: 22.0,
                text_align: TextAlignKind::Left,
                ellipsis: false,
                nowrap: false,
                max_lines: 2,
            },
            RenderOp::SetImageProps {
                node_id: 4,
                src: "/assets/hero.png".into(),
                mode: ImageResizeMode::AspectFill,
            },
            RenderOp::SetInputProps {
                node_id: 5,
                value: "hello".into(),
                placeholder: "请输入".into(),
                multiline: false,
                password: true,
                disabled: false,
                focused: true,
                max_length: 140,
                font_size: 15.0,
                color: [17, 17, 17, 255],
                placeholder_color: [250, 81, 81, 255],
                padding_left: 12.0,
                padding_top: 4.0,
                padding_right: 12.0,
                padding_bottom: 4.0,
            },
            RenderOp::SetScrollProps {
                node_id: 6,
                scroll_x: false,
                scroll_y: true,
                bounces: true,
                show_scrollbar: false,
                refresher_enabled: true,
                refresher_triggered: false,
                scroll_enabled: true,
                paging_enabled: false,
                fast_deceleration: false,
                scroll_with_animation: true,
                refresher_default_style: RefresherDefaultStyle::White,
                refresher_background: [144, 238, 144, 255],
                refresher_threshold: 80.0,
                scroll_left: 0.0,
                scroll_top: 120.5,
                cache_extent: 250.0,
                programmatic_scroll_seq: 1,
                refresher_triggered_seq: 2,
                refresher_slot_node_id: 99,
                snap_interval: 44.0,
            },
            RenderOp::SetListBuilderProps {
                node_id: 7,
                child_count: 1000,
                default_item_extent: 64.0,
            },
            RenderOp::SetGridProps {
                node_id: 8,
                grid_type: GridLayoutKind::Masonry,
                cross_axis_count: 2,
                main_axis_gap: 12.0,
                cross_axis_gap: 8.0,
            },
            RenderOp::SetStickyHeaderProps {
                node_id: 9,
                offset_top: 44.0,
                allow_overlapping: true,
            },
            RenderOp::SetSwiperProps {
                node_id: 12,
                current: 1,
                vertical: false,
                circular: true,
                autoplay: true,
                interval_ms: 3000,
                duration_ms: 400,
                indicator_dots: true,
                indicator_color: [255, 255, 255, 115],
                indicator_active_color: [255, 255, 255, 255],
                previous_margin: 12.0,
                next_margin: 12.0,
                display_multiple_items: 1,
                current_seq: 2,
            },
            RenderOp::SetDraggableSheetProps {
                node_id: 13,
                initial_child_size: 0.5,
                min_child_size: 0.25,
                max_child_size: 0.9,
                snap: true,
            },
            RenderOp::SetHeroProps {
                node_id: 14,
                tag: "avatar-hero".into(),
            },
            RenderOp::SetInspectorHighlight {
                node_id: 2,
                visible: true,
            },
            RenderOp::TakeSnapshot {
                node_id: 1,
                request_id: 0x0123_4567_89ab_cdef,
            },
            RenderOp::SetTextureId {
                node_id: 10,
                texture_id: 42,
            },
            RenderOp::DisposeNode { node_id: 10 },
        ];

        let mut enc = RenderOpEncoder::new();
        for op in &sample {
            enc.push(op);
        }
        let bytes = enc.finish();
        let decoded = RenderOpDecoder::decode_all(&bytes).expect("decode all ops");
        assert_eq!(decoded, sample);
    }

    #[test]
    fn rejects_corrupt_header_and_truncated_stream() {
        assert!(matches!(
            RenderOpDecoder::decode_all(b"BAD!01234567"),
            Err(RenderOpDecodeError::BadMagic(_))
        ));

        let mut bad_ver = Vec::from(RENDER_OP_MAGIC);
        bad_ver.extend_from_slice(&99u16.to_le_bytes());
        bad_ver.extend_from_slice(&0u16.to_le_bytes());
        bad_ver.extend_from_slice(&0u32.to_le_bytes());
        assert_eq!(
            RenderOpDecoder::decode_all(&bad_ver),
            Err(RenderOpDecodeError::UnsupportedVersion(99))
        );

        let mut enc = RenderOpEncoder::new();
        enc.push(&RenderOp::SetOpacity {
            node_id: 1,
            opacity: 0.5,
        });
        let mut bytes = enc.finish();
        bytes.pop();
        assert!(matches!(
            RenderOpDecoder::decode_all(&bytes),
            Err(RenderOpDecodeError::Truncated { .. })
        ));
    }

    #[test]
    fn golden_wire_bytes_match_dart() {
        let mut enc = RenderOpEncoder::new();
        enc.push(&RenderOp::CreateNode {
            node_id: 1,
            kind: RenderNodeKind::View,
        });
        enc.push(&RenderOp::SetBackgroundColor {
            node_id: 1,
            color: [7, 193, 96, 255],
        });
        enc.push(&RenderOp::SetOpacity {
            node_id: 1,
            opacity: 0.5,
        });
        enc.push(&RenderOp::SetRoot { node_id: 1 });
        let expected: &[u8] = &[
            0x54, 0x53, 0x52, 0x4F, 0x01, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00,
            0x01, 0x01, 0x00, 0x00, 0x00, 0x01,
            0x24, 0x01, 0x00, 0x00, 0x00, 0x07, 0xC1, 0x60, 0xFF,
            0x22, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3F,
            0x03, 0x01, 0x00, 0x00, 0x00,
        ];
        assert_eq!(enc.finish().as_slice(), expected);
    }
}
