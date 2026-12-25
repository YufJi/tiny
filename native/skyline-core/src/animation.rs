//! CSS `@keyframes` animation engine for Skyline (ADR-0036 Phase 1).
//!
//! Evaluates `float-pigment-css` `@keyframes` rules at each Flutter VSync `BeginFrame`,
//! producing fast-path `opacity`, 2D `transform`, and `background_color` overrides
//! without rebuilding the ShadowTree.

use float_pigment_css::property::NodeProperties;
use float_pigment_css::sheet::KeyFrames;
use float_pigment_css::typing::{
    AnimationDirection, AnimationDirectionItem, AnimationFillMode, AnimationFillModeItem,
    AnimationIterationCount, AnimationIterationCountItem, AnimationName, AnimationNameItem,
    AnimationPlayState, AnimationPlayStateItem, StepPosition, TransitionTime, TransitionTimingFn,
    TransitionTimingFnItem,
};
use std::num::NonZeroUsize;

use crate::ops::SkylineViewport;
use crate::style::{
    resolve_color, resolve_length_or_percent, resolve_length_px, resolve_number, resolve_transforms,
    LengthOrPercent, ResolvedTransformOp, StyleEngine,
};

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TimingCurve {
    Linear,
    CubicBezier(f32, f32, f32, f32),
    Steps { count: i32, jump_start: bool },
}

impl TimingCurve {
    pub fn from_css(item: &TransitionTimingFnItem) -> Self {
        match item {
            TransitionTimingFnItem::Linear => Self::Linear,
            TransitionTimingFnItem::Ease => Self::CubicBezier(0.25, 0.1, 0.25, 1.0),
            TransitionTimingFnItem::EaseIn => Self::CubicBezier(0.42, 0.0, 1.0, 1.0),
            TransitionTimingFnItem::EaseOut => Self::CubicBezier(0.0, 0.0, 0.58, 1.0),
            TransitionTimingFnItem::EaseInOut => Self::CubicBezier(0.42, 0.0, 0.58, 1.0),
            TransitionTimingFnItem::StepStart => Self::Steps {
                count: 1,
                jump_start: true,
            },
            TransitionTimingFnItem::StepEnd => Self::Steps {
                count: 1,
                jump_start: false,
            },
            TransitionTimingFnItem::Steps(count, pos) => Self::Steps {
                count: (*count).max(1),
                jump_start: matches!(pos, StepPosition::Start | StepPosition::JumpStart | StepPosition::JumpBoth),
            },
            TransitionTimingFnItem::CubicBezier(x1, y1, x2, y2) => {
                Self::CubicBezier(*x1, *y1, *x2, *y2)
            }
        }
    }

    pub fn sample(self, t: f32) -> f32 {
        let t = t.clamp(0.0, 1.0);
        match self {
            Self::Linear => t,
            Self::Steps { count, jump_start } => {
                let n = count.max(1) as f32;
                let step = if jump_start {
                    (t * n).ceil().clamp(1.0, n)
                } else {
                    (t * n).floor().clamp(0.0, n)
                };
                (step / n).clamp(0.0, 1.0)
            }
            Self::CubicBezier(x1, y1, x2, y2) => sample_cubic_bezier(x1, y1, x2, y2, t),
        }
    }
}

fn sample_cubic_bezier(x1: f32, y1: f32, x2: f32, y2: f32, x: f32) -> f32 {
    if x <= 0.0 {
        return 0.0;
    }
    if x >= 1.0 {
        return 1.0;
    }
    let sample_x = |u: f32| (((1.0 - 3.0 * x2 + 3.0 * x1) * u + (3.0 * x2 - 6.0 * x1)) * u + 3.0 * x1) * u;
    let sample_y = |u: f32| (((1.0 - 3.0 * y2 + 3.0 * y1) * u + (3.0 * y2 - 6.0 * y1)) * u + 3.0 * y1) * u;
    let slope_x = |u: f32| (3.0 * (1.0 - 3.0 * x2 + 3.0 * x1) * u + 2.0 * (3.0 * x2 - 6.0 * x1)) * u + 3.0 * x1;

    let mut u = x;
    for _ in 0..6 {
        let err = sample_x(u) - x;
        if err.abs() < 1e-5 {
            return sample_y(u);
        }
        let d = slope_x(u);
        if d.abs() < 1e-6 {
            break;
        }
        u -= err / d;
    }
    if !(0.0..=1.0).contains(&u) {
        let (mut lo, mut hi) = (0.0f32, 1.0f32);
        u = x;
        for _ in 0..12 {
            let sx = sample_x(u);
            if (sx - x).abs() < 1e-5 {
                break;
            }
            if sx < x {
                lo = u;
            } else {
                hi = u;
            }
            u = 0.5 * (lo + hi);
        }
    }
    sample_y(u.clamp(0.0, 1.0))
}

/// Resolved primary CSS animation declaration extracted from `NodeProperties`.
#[derive(Debug, Clone, PartialEq)]
pub struct ResolvedAnimationSpec {
    pub name: String,
    pub scope: Option<NonZeroUsize>,
    pub duration_ms: f32,
    pub delay_ms: f32,
    pub timing: TimingCurve,
    /// `None` means `infinite`.
    pub iteration_count: Option<f32>,
    pub reverse: bool,
    pub alternate: bool,
    pub fill_forwards: bool,
    pub paused: bool,
}

impl ResolvedAnimationSpec {
    pub fn from_properties(
        props: &NodeProperties,
        scope: Option<NonZeroUsize>,
    ) -> Option<Self> {
        let name = match props.animation_name_ref() {
            AnimationName::List(list) => list.iter().find_map(|item| match item {
                AnimationNameItem::CustomIdent(ident) if !ident.as_str().is_empty() => {
                    Some(ident.as_str().to_owned())
                }
                _ => None,
            }),
        }?;

        let duration_ms = match props.animation_duration_ref() {
            TransitionTime::List(list) => list.iter().next().copied().unwrap_or(0) as f32,
            TransitionTime::ListI32(list) => list.iter().next().copied().unwrap_or(0) as f32,
        };
        if duration_ms <= 0.0 {
            return None;
        }

        let delay_ms = match props.animation_delay_ref() {
            TransitionTime::List(list) => list.iter().next().copied().unwrap_or(0) as f32,
            TransitionTime::ListI32(list) => list.iter().next().copied().unwrap_or(0) as f32,
        };

        let timing = match props.animation_timing_function_ref() {
            TransitionTimingFn::List(list) => list
                .iter()
                .next()
                .map(TimingCurve::from_css)
                .unwrap_or(TimingCurve::CubicBezier(0.25, 0.1, 0.25, 1.0)),
        };

        let iteration_count = match props.animation_iteration_count_ref() {
            AnimationIterationCount::List(list) => match list.iter().next() {
                Some(AnimationIterationCountItem::Infinite) => None,
                Some(AnimationIterationCountItem::Number(n)) => Some((*n).max(0.0)),
                None => Some(1.0),
            },
        };

        let (reverse, alternate) = match props.animation_direction_ref() {
            AnimationDirection::List(list) => match list.iter().next() {
                Some(AnimationDirectionItem::Reverse) => (true, false),
                Some(AnimationDirectionItem::Alternate) => (false, true),
                Some(AnimationDirectionItem::AlternateReverse) => (true, true),
                _ => (false, false),
            },
        };

        let fill_forwards = match props.animation_fill_mode_ref() {
            AnimationFillMode::List(list) => matches!(
                list.iter().next(),
                Some(AnimationFillModeItem::Forwards | AnimationFillModeItem::Both)
            ),
        };

        let paused = match props.animation_play_state_ref() {
            AnimationPlayState::List(list) => {
                matches!(list.iter().next(), Some(AnimationPlayStateItem::Paused))
            }
        };

        Some(Self {
            name,
            scope,
            duration_ms,
            delay_ms,
            timing,
            iteration_count,
            reverse,
            alternate,
            fill_forwards,
            paused,
        })
    }
}

/// Fast-path animated visual values produced at a given VSync timestamp.
#[derive(Debug, Clone, PartialEq)]
pub struct AnimatedFrameSample {
    pub opacity: Option<f32>,
    pub transforms: Option<Vec<ResolvedTransformOp>>,
    pub background_color: Option<[u8; 4]>,
    pub still_running: bool,
}

#[derive(Debug, Clone)]
struct KeyframeStop {
    ratio: f32,
    opacity: Option<f32>,
    transforms: Option<Vec<ResolvedTransformOp>>,
    background_color: Option<[u8; 4]>,
}

/// Evaluate a CSS `@keyframes` animation at `elapsed_ms` since the animation started.
pub fn sample_keyframe_animation(
    spec: &ResolvedAnimationSpec,
    keyframes: &KeyFrames,
    elapsed_ms: f32,
    base_props: Option<&NodeProperties>,
    viewport: &SkylineViewport,
) -> AnimatedFrameSample {
    let local_ms = elapsed_ms - spec.delay_ms;
    if local_ms < 0.0 {
        return AnimatedFrameSample {
            opacity: None,
            transforms: None,
            background_color: None,
            still_running: !spec.paused,
        };
    }

    let raw_iterations = local_ms / spec.duration_ms.max(1.0);
    let (iteration_idx, raw_progress, still_running) = match spec.iteration_count {
        None => {
            let idx = raw_iterations.floor().max(0.0) as u64;
            (idx, raw_iterations.fract(), !spec.paused)
        }
        Some(limit) if limit <= 0.0 => (0, 0.0, false),
        Some(limit) => {
            if raw_iterations >= limit {
                if !spec.fill_forwards {
                    return AnimatedFrameSample {
                        opacity: None,
                        transforms: None,
                        background_color: None,
                        still_running: false,
                    };
                }
                let final_idx = (limit.ceil().max(1.0) as u64).saturating_sub(1);
                let final_p = if (limit - limit.floor()).abs() < 1e-5 {
                    1.0
                } else {
                    limit.fract()
                };
                (final_idx, final_p, false)
            } else {
                let idx = raw_iterations.floor().max(0.0) as u64;
                (idx, raw_iterations.fract(), !spec.paused)
            }
        }
    };

    let directed = if spec.reverse ^ (spec.alternate && (iteration_idx % 2 == 1)) {
        1.0 - raw_progress
    } else {
        raw_progress
    };
    let eased = spec.timing.sample(directed);

    let mq = StyleEngine::media_query_status(viewport);
    let font_size = base_props
        .and_then(|p| resolve_length_px(p.font_size_ref(), &mq, mq.base_font_size))
        .unwrap_or(mq.base_font_size)
        .max(1.0);

    let mut stops: Vec<KeyframeStop> = Vec::new();
    for rule in &keyframes.keyframes {
        let mut frame_props = NodeProperties::new(base_props);
        for meta in &rule.properties {
            match meta {
                float_pigment_css::sheet::PropertyMeta::Normal { property }
                | float_pigment_css::sheet::PropertyMeta::Important { property } => {
                    frame_props.merge_property(property, base_props, font_size);
                }
                _ => {}
            }
        }
        let has_opacity = rule
            .properties
            .iter()
            .any(|m| matches!(m, float_pigment_css::sheet::PropertyMeta::Normal { property: float_pigment_css::property::Property::Opacity(_) } | float_pigment_css::sheet::PropertyMeta::Important { property: float_pigment_css::property::Property::Opacity(_) }));
        let has_transform = rule
            .properties
            .iter()
            .any(|m| matches!(m, float_pigment_css::sheet::PropertyMeta::Normal { property: float_pigment_css::property::Property::Transform(_) } | float_pigment_css::sheet::PropertyMeta::Important { property: float_pigment_css::property::Property::Transform(_) }));
        let has_bg = rule
            .properties
            .iter()
            .any(|m| matches!(m, float_pigment_css::sheet::PropertyMeta::Normal { property: float_pigment_css::property::Property::BackgroundColor(_) } | float_pigment_css::sheet::PropertyMeta::Important { property: float_pigment_css::property::Property::BackgroundColor(_) }));

        let opacity = has_opacity
            .then(|| resolve_number(frame_props.opacity_ref(), &mq, font_size).clamp(0.0, 1.0));
        let transforms = has_transform
            .then(|| resolve_transforms(frame_props.transform_ref(), &mq, font_size));
        let background_color = has_bg.then(|| {
            resolve_color(
                frame_props.background_color_ref(),
                [0, 0, 0, 255],
                [0, 0, 0, 0],
            )
        });

        for kf in &rule.keyframe {
            stops.push(KeyframeStop {
                ratio: kf.ratio().clamp(0.0, 1.0),
                opacity,
                transforms: transforms.clone(),
                background_color,
            });
        }
    }

    if stops.is_empty() {
        return AnimatedFrameSample {
            opacity: None,
            transforms: None,
            background_color: None,
            still_running,
        };
    }
    stops.sort_by(|a, b| a.ratio.total_cmp(&b.ratio));

    let opacity = interpolate_scalar(&stops, eased, |s| s.opacity);
    let background_color = interpolate_color(&stops, eased);
    let transforms = interpolate_transforms(&stops, eased);

    AnimatedFrameSample {
        opacity,
        transforms,
        background_color,
        still_running,
    }
}

fn find_bracket<'a, T>(
    stops: &'a [KeyframeStop],
    t: f32,
    extract: impl Fn(&'a KeyframeStop) -> Option<T>,
) -> Option<(f32, T, f32, T)>
where
    T: Clone,
{
    let filtered: Vec<(f32, T)> = stops
        .iter()
        .filter_map(|s| extract(s).map(|v| (s.ratio, v)))
        .collect();
    if filtered.is_empty() {
        return None;
    }
    if t <= filtered[0].0 {
        return Some((filtered[0].0, filtered[0].1.clone(), filtered[0].0, filtered[0].1.clone()));
    }
    let last = filtered.last().unwrap();
    if t >= last.0 {
        return Some((last.0, last.1.clone(), last.0, last.1.clone()));
    }
    for pair in filtered.windows(2) {
        if t >= pair[0].0 && t <= pair[1].0 {
            return Some((pair[0].0, pair[0].1.clone(), pair[1].0, pair[1].1.clone()));
        }
    }
    Some((last.0, last.1.clone(), last.0, last.1.clone()))
}

fn seg_fraction(t: f32, r0: f32, r1: f32) -> f32 {
    let span = r1 - r0;
    if span.abs() < 1e-6 {
        1.0
    } else {
        ((t - r0) / span).clamp(0.0, 1.0)
    }
}

fn interpolate_scalar(
    stops: &[KeyframeStop],
    t: f32,
    extract: impl Fn(&KeyframeStop) -> Option<f32>,
) -> Option<f32> {
    let (r0, v0, r1, v1) = find_bracket(stops, t, extract)?;
    let f = seg_fraction(t, r0, r1);
    Some(v0 + (v1 - v0) * f)
}

fn interpolate_color(stops: &[KeyframeStop], t: f32) -> Option<[u8; 4]> {
    let (r0, c0, r1, c1) = find_bracket(stops, t, |s| s.background_color)?;
    let f = seg_fraction(t, r0, r1);
    let lerp = |a: u8, b: u8| -> u8 {
        ((a as f32) + ((b as f32) - (a as f32)) * f)
            .round()
            .clamp(0.0, 255.0) as u8
    };
    Some([
        lerp(c0[0], c1[0]),
        lerp(c0[1], c1[1]),
        lerp(c0[2], c1[2]),
        lerp(c0[3], c1[3]),
    ])
}

fn interpolate_len(a: LengthOrPercent, b: LengthOrPercent, f: f32) -> LengthOrPercent {
    match (a, b) {
        (LengthOrPercent::Px(x), LengthOrPercent::Px(y)) => LengthOrPercent::Px(x + (y - x) * f),
        (LengthOrPercent::Percent(x), LengthOrPercent::Percent(y)) => {
            LengthOrPercent::Percent(x + (y - x) * f)
        }
        _ => if f < 0.5 { a } else { b },
    }
}

fn interpolate_transforms(stops: &[KeyframeStop], t: f32) -> Option<Vec<ResolvedTransformOp>> {
    let (r0, a, r1, b) = find_bracket(stops, t, |s| s.transforms.clone())?;
    let f = seg_fraction(t, r0, r1);
    if a.len() == b.len() {
        let mut out = Vec::with_capacity(a.len());
        for (op0, op1) in a.iter().zip(b.iter()) {
            match (*op0, *op1) {
                (ResolvedTransformOp::RotateRad(x), ResolvedTransformOp::RotateRad(y)) => {
                    out.push(ResolvedTransformOp::RotateRad(x + (y - x) * f));
                }
                (ResolvedTransformOp::Scale(sx0, sy0), ResolvedTransformOp::Scale(sx1, sy1)) => {
                    out.push(ResolvedTransformOp::Scale(
                        sx0 + (sx1 - sx0) * f,
                        sy0 + (sy1 - sy0) * f,
                    ));
                }
                (
                    ResolvedTransformOp::Translate(tx0, ty0),
                    ResolvedTransformOp::Translate(tx1, ty1),
                ) => {
                    out.push(ResolvedTransformOp::Translate(
                        interpolate_len(tx0, tx1, f),
                        interpolate_len(ty0, ty1, f),
                    ));
                }
                (ResolvedTransformOp::SkewRad(ax0, ay0), ResolvedTransformOp::SkewRad(ax1, ay1)) => {
                    out.push(ResolvedTransformOp::SkewRad(
                        ax0 + (ax1 - ax0) * f,
                        ay0 + (ay1 - ay0) * f,
                    ));
                }
                (ResolvedTransformOp::Matrix(m0), ResolvedTransformOp::Matrix(m1)) => {
                    let mut m = [0.0; 6];
                    for i in 0..6 {
                        m[i] = m0[i] + (m1[i] - m0[i]) * f;
                    }
                    out.push(ResolvedTransformOp::Matrix(m));
                }
                _ => out.push(if f < 0.5 { *op0 } else { *op1 }),
            }
        }
        return Some(out);
    }
    Some(if f < 0.5 { a } else { b })
}

/// Evaluate CSS 2D affine matrix `[a, b, c, d, e, f]` from resolved transform ops around a box.
pub fn compute_element_transform_matrix(
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    ops: &[ResolvedTransformOp],
    origin: (LengthOrPercent, LengthOrPercent),
) -> Option<[f32; 6]> {
    if ops.is_empty() {
        return None;
    }
    let ox = x + origin.0.resolve(width);
    let oy = y + origin.1.resolve(height);
    let mut m = [1.0f32, 0.0, 0.0, 1.0, ox, oy];
    for op in ops {
        let step = match *op {
            ResolvedTransformOp::Matrix(mat) => mat,
            ResolvedTransformOp::Translate(tx, ty) => {
                [1.0, 0.0, 0.0, 1.0, tx.resolve(width), ty.resolve(height)]
            }
            ResolvedTransformOp::Scale(sx, sy) => [sx, 0.0, 0.0, sy, 0.0, 0.0],
            ResolvedTransformOp::RotateRad(rad) => {
                let c = rad.cos();
                let s = rad.sin();
                [c, s, -s, c, 0.0, 0.0]
            }
            ResolvedTransformOp::SkewRad(ax, ay) => [1.0, ay.tan(), ax.tan(), 1.0, 0.0, 0.0],
        };
        m = mul_matrix(m, step);
    }
    m = mul_matrix(m, [1.0, 0.0, 0.0, 1.0, -ox, -oy]);
    Some(m)
}

pub fn mul_matrix(m1: [f32; 6], m2: [f32; 6]) -> [f32; 6] {
    [
        m1[0] * m2[0] + m1[2] * m2[1],
        m1[1] * m2[0] + m1[3] * m2[1],
        m1[0] * m2[2] + m1[2] * m2[3],
        m1[1] * m2[2] + m1[3] * m2[3],
        m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
        m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
    ]
}

pub fn invert_matrix(m: [f32; 6]) -> Option<[f32; 6]> {
    let det = m[0] * m[3] - m[1] * m[2];
    if det.abs() < 1e-6 {
        return None;
    }
    let inv = 1.0 / det;
    Some([
        m[3] * inv,
        -m[1] * inv,
        -m[2] * inv,
        m[0] * inv,
        (m[2] * m[5] - m[3] * m[4]) * inv,
        (m[1] * m[4] - m[0] * m[5]) * inv,
    ])
}

pub fn apply_matrix(m: [f32; 6], x: f32, y: f32) -> (f32, f32) {
    (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
}

/// Resolve 4 corner radii `[tl, tr, br, bl]` clamped to half the shorter side.
pub fn resolve_radii(radii: [LengthOrPercent; 4], width: f32, height: f32) -> [f32; 4] {
    let reference = width.min(height).max(0.0);
    let max_r = reference * 0.5;
    [
        radii[0].resolve(reference).clamp(0.0, max_r),
        radii[1].resolve(reference).clamp(0.0, max_r),
        radii[2].resolve(reference).clamp(0.0, max_r),
        radii[3].resolve(reference).clamp(0.0, max_r),
    ]
}

#[allow(dead_code)]
fn _keep_resolve_length_or_percent_used(
    len: &float_pigment_css::typing::Length,
    mq: &float_pigment_css::query::MediaQueryStatus<f32>,
    fs: f32,
) -> LengthOrPercent {
    resolve_length_or_percent(len, mq, fs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ops::{SkylineFeatureFlags, StyleSheetInput};
    use crate::style::NodeQueryData;

    #[test]
    fn steps_12_rotation_matches_wechat_loading_spinner() {
        let mut engine = StyleEngine::new(SkylineFeatureFlags::default());
        engine.append_style_sheet(StyleSheetInput {
            path: "loading.wxss".into(),
            content: r#"
                @keyframes wx-spin {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                }
                .spin {
                    animation: wx-spin 1s steps(12, end) infinite;
                }
            "#
            .into(),
            scope_id: None,
        });
        let vp = SkylineViewport::default();
        let node = NodeQueryData {
            tag_name: "view".into(),
            dom_id: String::new(),
            classes: vec![crate::style::ScopedClass {
                name: "spin".into(),
                scope: None,
            }],
            attributes: Default::default(),
            style_scope: None,
            extra_style_scope: None,
            host_style_scope: None,
            pseudo_element: None,
        };
        let props = engine.compute_node_properties(&[node], None, &[], &[], &vp);
        let spec = ResolvedAnimationSpec::from_properties(&props, None).expect("animation spec");
        assert_eq!(spec.name, "wx-spin");
        assert!((spec.duration_ms - 1000.0).abs() < 1.0);
        assert_eq!(spec.iteration_count, None);

        let kf = engine
            .search_keyframes(None, &spec.name, &vp)
            .expect("keyframes found");

        // At 250ms (3/12 of a turn), steps(12, end) yields 90deg = pi/2.
        let s = sample_keyframe_animation(&spec, &kf, 250.0, Some(&props), &vp);
        assert!(s.still_running);
        let ops = s.transforms.expect("transforms");
        match ops[0] {
            ResolvedTransformOp::RotateRad(rad) => {
                assert!((rad - std::f32::consts::FRAC_PI_2).abs() < 1e-3, "rad={rad}");
            }
            other => panic!("expected RotateRad, got {other:?}"),
        }
    }

    #[test]
    fn finite_opacity_animation_respects_forwards_fill() {
        let mut engine = StyleEngine::new(SkylineFeatureFlags::default());
        engine.append_style_sheet(StyleSheetInput {
            path: "fade.wxss".into(),
            content: r#"
                @keyframes fade {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                .f {
                    animation-name: fade;
                    animation-duration: 200ms;
                    animation-timing-function: linear;
                    animation-fill-mode: forwards;
                }
            "#
            .into(),
            scope_id: None,
        });
        let vp = SkylineViewport::default();
        let node = NodeQueryData {
            tag_name: "view".into(),
            dom_id: String::new(),
            classes: vec![crate::style::ScopedClass {
                name: "f".into(),
                scope: None,
            }],
            attributes: Default::default(),
            style_scope: None,
            extra_style_scope: None,
            host_style_scope: None,
            pseudo_element: None,
        };
        let props = engine.compute_node_properties(&[node], None, &[], &[], &vp);
        let spec = ResolvedAnimationSpec::from_properties(&props, None).expect("spec");
        let kf = engine.search_keyframes(None, &spec.name, &vp).expect("kf");

        let mid = sample_keyframe_animation(&spec, &kf, 100.0, Some(&props), &vp);
        assert!(mid.still_running);
        assert!((mid.opacity.unwrap() - 0.5).abs() < 1e-3);

        let done = sample_keyframe_animation(&spec, &kf, 500.0, Some(&props), &vp);
        assert!(!done.still_running);
        assert!((done.opacity.unwrap() - 1.0).abs() < 1e-3);
    }
}
/// Active CSS `transition` interpolation for implicit property changes (`opacity`, `background-color`).
#[derive(Debug, Clone)]
pub struct ActiveTransition {
    pub property: String,
    pub start_us: u64,
    pub duration_ms: f32,
    pub curve: TimingCurve,
    pub from_opacity: Option<f32>,
    pub to_opacity: Option<f32>,
    pub from_color: Option<[u8; 4]>,
    pub to_color: Option<[u8; 4]>,
}

impl ActiveTransition {
    pub fn sample_opacity(&self, now_us: u64) -> Option<(f32, bool)> {
        let (from, to) = (self.from_opacity?, self.to_opacity?);
        if self.duration_ms <= 0.0 {
            return Some((to, true));
        }
        let elapsed_ms = now_us.saturating_sub(self.start_us) as f32 / 1000.0;
        let raw_t = (elapsed_ms / self.duration_ms).clamp(0.0, 1.0);
        let eased = self.curve.sample(raw_t);
        Some((from + (to - from) * eased, raw_t >= 1.0))
    }

    pub fn sample_color(&self, now_us: u64) -> Option<([u8; 4], bool)> {
        let (from, to) = (self.from_color?, self.to_color?);
        if self.duration_ms <= 0.0 {
            return Some((to, true));
        }
        let elapsed_ms = now_us.saturating_sub(self.start_us) as f32 / 1000.0;
        let raw_t = (elapsed_ms / self.duration_ms).clamp(0.0, 1.0);
        let eased = self.curve.sample(raw_t);
        let lerp = |a: u8, b: u8| -> u8 {
            ((a as f32) + ((b as f32) - (a as f32)) * eased)
                .round()
                .clamp(0.0, 255.0) as u8
        };
        Some((
            [
                lerp(from[0], to[0]),
                lerp(from[1], to[1]),
                lerp(from[2], to[2]),
                lerp(from[3], to[3]),
            ],
            raw_t >= 1.0,
        ))
    }
}

/// Parse `transition: opacity 300ms ease-out` from inline CSS declarations.
pub fn parse_transition_spec(css_inline: &str) -> Option<(String, f32, TimingCurve)> {
    for decl in css_inline.split(';') {
        let Some((k, v)) = decl.split_once(':') else {
            continue;
        };
        if k.trim().eq_ignore_ascii_case("transition") {
            let mut prop = "all".to_owned();
            let mut dur_ms = 0.0f32;
            let mut curve = TimingCurve::CubicBezier(0.25, 0.1, 0.25, 1.0);
            for tok in v.split_whitespace() {
                if let Some(ms) = parse_transition_time_ms(tok) {
                    dur_ms = ms;
                } else if tok == "linear" {
                    curve = TimingCurve::Linear;
                } else if tok == "ease-in" {
                    curve = TimingCurve::CubicBezier(0.42, 0.0, 1.0, 1.0);
                } else if tok == "ease-out" {
                    curve = TimingCurve::CubicBezier(0.0, 0.0, 0.58, 1.0);
                } else if tok == "ease-in-out" {
                    curve = TimingCurve::CubicBezier(0.42, 0.0, 0.58, 1.0);
                } else if tok == "ease" {
                    curve = TimingCurve::CubicBezier(0.25, 0.1, 0.25, 1.0);
                } else if matches!(tok, "all" | "opacity" | "background-color" | "transform") {
                    prop = tok.to_owned();
                }
            }
            if dur_ms > 0.0 {
                return Some((prop, dur_ms, curve));
            }
        }
    }
    None
}

/// Parse `backdrop-filter: blur(12px)` from inline CSS declarations.
pub fn parse_backdrop_blur_sigma(css_inline: &str) -> f32 {
    for decl in css_inline.split(';') {
        let Some((k, v)) = decl.split_once(':') else {
            continue;
        };
        let key = k.trim().to_ascii_lowercase();
        if key == "backdrop-filter" || key == "-webkit-backdrop-filter" {
            let lower = v.to_ascii_lowercase();
            if let Some(start) = lower.find("blur(") {
                let rest = &lower[start + 5..];
                if let Some(end) = rest.find(')') {
                    let raw = rest[..end].trim().trim_end_matches("px").trim();
                    if let Ok(val) = raw.parse::<f32>() {
                        return val.max(0.0);
                    }
                }
            }
        }
    }
    0.0
}

fn parse_transition_time_ms(token: &str) -> Option<f32> {
    let t = token.trim().to_ascii_lowercase();
    if let Some(ms) = t.strip_suffix("ms") {
        ms.parse::<f32>().ok()
    } else if let Some(s) = t.strip_suffix('s') {
        s.parse::<f32>().ok().map(|v| v * 1000.0)
    } else {
        None
    }
}
