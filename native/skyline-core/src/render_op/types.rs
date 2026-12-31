//! Binary `RenderOp` v1 wire constants, enums, and op payloads.

pub const RENDER_OP_MAGIC: [u8; 4] = *b"TSRO";
pub const RENDER_OP_VERSION: u16 = 1;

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
    pub text_decoration: u8,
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
    SetPageProps = 0x53,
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
            0x53 => Self::SetPageProps,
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
        padding_left: f32,
        padding_top: f32,
        padding_right: f32,
        padding_bottom: f32,
        text_decoration: u8,
    },
    SetRichTextContent {
        node_id: NodeId,
        runs: Vec<RichTextRunOp>,
        line_height: f32,
        text_align: TextAlignKind,
        ellipsis: bool,
        nowrap: bool,
        max_lines: u32,
        padding_left: f32,
        padding_top: f32,
        padding_right: f32,
        padding_bottom: f32,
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
        auto_height: bool,
        adjust_position: bool,
        input_type: u8,
        confirm_type: u8,
        max_length: i32,
        font_size: f32,
        line_height: f32,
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
    SetPageProps {
        background_color: [u8; 4],
        background_color_top: [u8; 4],
        background_color_bottom: [u8; 4],
        background_text_style: u8,
        disable_scroll: bool,
        enable_pull_down_refresh: bool,
        pull_down_refreshing: bool,
        on_reach_bottom_distance: f32,
        scroll_to_top: f32,
        scroll_to_duration_ms: u32,
        scroll_to_seq: u32,
        refresh_seq: u32,
    },
}
