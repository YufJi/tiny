//! Skyline animation subsystem: `@keyframes`, `this.animate`, and CSS `transition` (Layer 2).
//!
//! Strictly depends inward on Layer 0 (`geometry`, `ops`) and Layer 1 (`style`).

pub mod keyframes;
pub mod transition;
pub mod view_animation;

pub use crate::geometry::{
    apply_matrix, compute_element_transform_matrix, invert_matrix, mul_matrix, resolve_radii,
    TimingCurve,
};
pub use crate::style::{parse_backdrop_blur_sigma, ResolvedAnimationSpec};
pub use keyframes::{sample_keyframe_animation, AnimatedFrameSample};
pub use transition::{parse_transition_spec, ActiveTransition};
pub use view_animation::{
    parse_view_keyframes, sample_view_animation_css, ClearViewAnimationRequest,
    NormalizedViewKeyframe, ViewAnimationRequest, ViewAnimationScrollSpec,
};
