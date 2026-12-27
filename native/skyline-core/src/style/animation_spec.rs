//! CSS `animation-*` property extraction (Layer 1 — breaks `style <-> animation` cycle).

use std::num::NonZeroUsize;

use float_pigment_css::property::NodeProperties;
use float_pigment_css::typing::{
    AnimationDirection, AnimationDirectionItem, AnimationFillMode, AnimationFillModeItem,
    AnimationIterationCount, AnimationIterationCountItem, AnimationName, AnimationNameItem,
    AnimationPlayState, AnimationPlayStateItem, StepPosition, TransitionTime, TransitionTimingFn,
    TransitionTimingFnItem,
};

use crate::geometry::TimingCurve;

pub fn timing_curve_from_css(item: &TransitionTimingFnItem) -> TimingCurve {
    match item {
        TransitionTimingFnItem::Linear => TimingCurve::Linear,
        TransitionTimingFnItem::Ease => TimingCurve::CubicBezier(0.25, 0.1, 0.25, 1.0),
        TransitionTimingFnItem::EaseIn => TimingCurve::CubicBezier(0.42, 0.0, 1.0, 1.0),
        TransitionTimingFnItem::EaseOut => TimingCurve::CubicBezier(0.0, 0.0, 0.58, 1.0),
        TransitionTimingFnItem::EaseInOut => TimingCurve::CubicBezier(0.42, 0.0, 0.58, 1.0),
        TransitionTimingFnItem::StepStart => TimingCurve::Steps {
            count: 1,
            jump_start: true,
        },
        TransitionTimingFnItem::StepEnd => TimingCurve::Steps {
            count: 1,
            jump_start: false,
        },
        TransitionTimingFnItem::Steps(count, pos) => TimingCurve::Steps {
            count: (*count).max(1),
            jump_start: matches!(pos, StepPosition::Start | StepPosition::JumpStart | StepPosition::JumpBoth),
        },
        TransitionTimingFnItem::CubicBezier(x1, y1, x2, y2) => {
            TimingCurve::CubicBezier(*x1, *y1, *x2, *y2)
        }
    }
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
                .map(timing_curve_from_css)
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
