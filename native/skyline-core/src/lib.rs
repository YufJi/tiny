//! Shared Rust Skyline rendering core for Tiny.
//!
//! Powered by WeChat's `float-pigment-css` + `float-pigment-layout` + `float-pigment-forest`,
//! implementing the composed `ShadowTree` -> `StyleEngine` (`.fpcssb` bincode + source) ->
//! `Layout` -> binary `RenderOp` v1 / `HitTest` pipeline shared across mobile and desktop hosts.
//!
//! Strict inward layer hierarchy:
//! - Layer 0: `geometry`, `ops`, `render_op` (pure data & math; zero engine deps)
//! - Layer 1: `style` (`float-pigment-css` cascade, `.fpcssb` bincode, CSS variables, animation specs)
//! - Layer 2: `layout`, `animation`, `hit_test`, `worklet`, `render_commit` (acyclic subsystems)
//! - Layer 3: `tree` (composed `ShadowTree` & `SkylinePage` orchestration)

pub mod animation;
pub mod geometry;
pub mod hit_test;
pub mod layout;
pub mod ops;
pub mod render_commit;
pub mod render_op;
pub mod style;
pub mod tree;
pub mod tsno;
pub mod worklet;

// Compatibility module aliases for internal callers.
pub use style::bincode as bincode_css;
pub use style::css_vars;

pub use animation::{
    parse_view_keyframes, sample_keyframe_animation, sample_view_animation_css,
    AnimatedFrameSample, ClearViewAnimationRequest, NormalizedViewKeyframe, ViewAnimationRequest,
    ViewAnimationScrollSpec,
};
pub use geometry::{
    apply_matrix, compute_element_transform_matrix, invert_matrix, mul_matrix, resolve_radii,
    LengthOrPercent, ResolvedTransformOp, TimingCurve,
};
pub use layout::{compute_image_rects, ComputedLayoutRect};
pub use ops::{
    GestureTarget, HitTestResult, InspectSkylineNode, NodeRect, ScrollChangeEvent,
    SkylineFeatureFlags, SkylineOp, SkylineViewport, StyleSheetInput, TextMeasureRequest,
    TextMeasureResult,
};
pub use render_op::{
    BorderEdgeOp, BorderLineStyle, BoxShadowOp, GradientStopOp, GridLayoutKind, ImageResizeMode,
    NodeId, PointerEventsMode, RefresherDefaultStyle, RenderNodeKind, RenderOp, RenderOpCode,
    RenderOpDecodeError, RenderOpDecoder, RenderOpEncoder, RichTextRunOp, TextAlignKind,
    TextFontStyle, INVALID_NODE_ID, RENDER_OP_HEADER_BYTES, RENDER_OP_MAGIC, RENDER_OP_VERSION,
};
pub use style::{
    compile_stylesheet_bincode, validate_stylesheet_bincode, BincodeStyleSheetInput,
    CompiledBincodeStyleSheet, GradientStop, PaintBorderSide, PaintBorders, ResolvedAnimationSpec,
};
pub use tree::{
    SkylineCommitStats, SkylinePage, TextMeasurer, LISTENER_DRAGGING, LISTENER_DRAG_END,
    LISTENER_DRAG_START, LISTENER_REFRESHER_ABORT, LISTENER_REFRESHER_PULLING,
    LISTENER_REFRESHER_REFRESH, LISTENER_REFRESHER_RESTORE, LISTENER_SCROLL, LISTENER_SCROLL_END,
    LISTENER_SCROLL_LOWER, LISTENER_SCROLL_START, LISTENER_SCROLL_UPPER, LISTENER_TOUCH_MOVE,
};
pub use tsno::{
    decode_tsno_skyline_ops, encode_tsno_skyline_ops, TsnoDecodeError, TSNO_FLAG_COMPOSED,
    TSNO_MAGIC, TSNO_VERSION,
};
pub use worklet::{
    MapperId, SharedValueId, WorkletAnimationSpec, WorkletEventBinding, WorkletJsEvalFn,
    WorkletRuntime, WorkletStyleMapper,
};
