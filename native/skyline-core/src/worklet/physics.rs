//! Native UI-thread Worklet physics & timing animation state machines.

use serde::{Deserialize, Serialize};

use crate::geometry::TimingCurve;

/// Native Worklet animation specification executed at VSync on the Flutter UI thread.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum WorkletAnimationSpec {
    Timing {
        #[serde(rename = "toValue")]
        to_value: f64,
        #[serde(default = "default_duration_ms", rename = "duration")]
        duration_ms: f64,
        /// Optional cubic-bezier control points `[x1, y1, x2, y2]`; defaults to ease.
        #[serde(default)]
        bezier: Option<[f32; 4]>,
    },
    Spring {
        #[serde(rename = "toValue")]
        to_value: f64,
        #[serde(default = "default_damping")]
        damping: f64,
        #[serde(default = "default_mass")]
        mass: f64,
        #[serde(default = "default_stiffness")]
        stiffness: f64,
        #[serde(default)]
        velocity: f64,
        #[serde(default, rename = "overshootClamping")]
        overshoot_clamping: bool,
        #[serde(default = "default_rest_threshold", rename = "restDisplacementThreshold")]
        rest_displacement: f64,
        #[serde(default = "default_rest_threshold", rename = "restSpeedThreshold")]
        rest_speed: f64,
    },
    Decay {
        #[serde(default)]
        velocity: f64,
        #[serde(default = "default_deceleration")]
        deceleration: f64,
        #[serde(default)]
        clamp: Option<[f64; 2]>,
    },
    Delay {
        #[serde(rename = "delayMs")]
        delay_ms: f64,
        inner: Box<WorkletAnimationSpec>,
    },
    Repeat {
        inner: Box<WorkletAnimationSpec>,
        /// `< 0` means infinite repeats.
        #[serde(default = "default_repeat_count")]
        count: i32,
        #[serde(default)]
        reverse: bool,
    },
    Sequence {
        steps: Vec<WorkletAnimationSpec>,
    },
}

fn default_duration_ms() -> f64 {
    300.0
}
fn default_damping() -> f64 {
    10.0
}
fn default_mass() -> f64 {
    1.0
}
fn default_stiffness() -> f64 {
    100.0
}
fn default_rest_threshold() -> f64 {
    0.01
}
fn default_deceleration() -> f64 {
    0.998
}
fn default_repeat_count() -> i32 {
    2
}

#[derive(Debug, Clone)]
pub(crate) enum ActiveAnimation {
    Timing {
        start_val: f64,
        to_val: f64,
        duration_ms: f64,
        curve: TimingCurve,
        start_us: Option<u64>,
    },
    Spring {
        to_val: f64,
        damping: f64,
        mass: f64,
        stiffness: f64,
        velocity: f64,
        overshoot_clamping: bool,
        rest_displacement: f64,
        rest_speed: f64,
        last_us: Option<u64>,
    },
    Decay {
        velocity: f64,
        deceleration: f64,
        clamp: Option<[f64; 2]>,
        last_us: Option<u64>,
    },
    Delay {
        delay_ms: f64,
        start_us: Option<u64>,
        inner_spec: WorkletAnimationSpec,
        inner_active: Option<Box<ActiveAnimation>>,
    },
    Repeat {
        inner_spec: WorkletAnimationSpec,
        inner_active: Option<Box<ActiveAnimation>>,
        count: i32,
        reverse: bool,
        completed: i32,
        origin_val: Option<f64>,
    },
    Sequence {
        steps: Vec<WorkletAnimationSpec>,
        index: usize,
        current_active: Option<Box<ActiveAnimation>>,
    },
}

impl ActiveAnimation {
    pub(crate) fn from_spec(spec: &WorkletAnimationSpec) -> Self {
        match spec {
            WorkletAnimationSpec::Timing {
                to_value,
                duration_ms,
                bezier,
            } => Self::Timing {
                start_val: 0.0,
                to_val: *to_value,
                duration_ms: duration_ms.max(0.0),
                curve: match bezier {
                    Some([x1, y1, x2, y2]) => TimingCurve::CubicBezier(*x1, *y1, *x2, *y2),
                    None => TimingCurve::CubicBezier(0.42, 0.0, 1.0, 1.0),
                },
                start_us: None,
            },
            WorkletAnimationSpec::Spring {
                to_value,
                damping,
                mass,
                stiffness,
                velocity,
                overshoot_clamping,
                rest_displacement,
                rest_speed,
            } => Self::Spring {
                to_val: *to_value,
                damping: *damping,
                mass: mass.max(0.01),
                stiffness: *stiffness,
                velocity: *velocity,
                overshoot_clamping: *overshoot_clamping,
                rest_displacement: *rest_displacement,
                rest_speed: *rest_speed,
                last_us: None,
            },
            WorkletAnimationSpec::Decay {
                velocity,
                deceleration,
                clamp,
            } => Self::Decay {
                velocity: *velocity,
                deceleration: deceleration.clamp(0.5, 0.9999),
                clamp: *clamp,
                last_us: None,
            },
            WorkletAnimationSpec::Delay { delay_ms, inner } => Self::Delay {
                delay_ms: delay_ms.max(0.0),
                start_us: None,
                inner_spec: (**inner).clone(),
                inner_active: None,
            },
            WorkletAnimationSpec::Repeat {
                inner,
                count,
                reverse,
            } => Self::Repeat {
                inner_spec: (**inner).clone(),
                inner_active: None,
                count: *count,
                reverse: *reverse,
                completed: 0,
                origin_val: None,
            },
            WorkletAnimationSpec::Sequence { steps } => Self::Sequence {
                steps: steps.clone(),
                index: 0,
                current_active: None,
            },
        }
    }

    /// Advance animation at VSync `now_us`. Returns `(next_value, finished)`.
    pub(crate) fn step(&mut self, current: f64, now_us: u64) -> (f64, bool) {
        match self {
            Self::Timing {
                start_val,
                to_val,
                duration_ms,
                curve,
                start_us,
            } => {
                let t0 = match *start_us {
                    Some(v) => v,
                    None => {
                        *start_val = current;
                        *start_us = Some(now_us);
                        now_us
                    }
                };
                if *duration_ms <= 0.0 {
                    return (*to_val, true);
                }
                let elapsed_ms = now_us.saturating_sub(t0) as f64 / 1000.0;
                let progress = (elapsed_ms / *duration_ms).clamp(0.0, 1.0);
                let eased = curve.sample(progress as f32) as f64;
                let next = *start_val + (*to_val - *start_val) * eased;
                if progress >= 1.0 {
                    (*to_val, true)
                } else {
                    (next, false)
                }
            }
            Self::Spring {
                to_val,
                damping,
                mass,
                stiffness,
                velocity,
                overshoot_clamping,
                rest_displacement,
                rest_speed,
                last_us,
            } => {
                let prev_us = *last_us.get_or_insert(now_us);
                let dt = (now_us.saturating_sub(prev_us) as f64 / 1_000_000.0).clamp(0.001, 0.064);
                *last_us = Some(now_us);

                let disp = current - *to_val;
                let force = -(*stiffness) * disp - (*damping) * (*velocity);
                let accel = force / *mass;
                *velocity += accel * dt;
                let mut next = current + *velocity * dt;

                if *overshoot_clamping && (next - *to_val).signum() != disp.signum() && disp != 0.0
                {
                    return (*to_val, true);
                }
                if (next - *to_val).abs() <= *rest_displacement && velocity.abs() <= *rest_speed {
                    next = *to_val;
                    *velocity = 0.0;
                    return (next, true);
                }
                (next, false)
            }
            Self::Decay {
                velocity,
                deceleration,
                clamp,
                last_us,
            } => {
                let prev_us = *last_us.get_or_insert(now_us);
                let dt_ms = (now_us.saturating_sub(prev_us) as f64 / 1000.0).clamp(1.0, 64.0);
                *last_us = Some(now_us);

                let next = current + *velocity * (dt_ms / 1000.0);
                *velocity *= deceleration.powf(dt_ms);

                if let Some([lo, hi]) = *clamp {
                    if next <= lo {
                        return (lo, true);
                    }
                    if next >= hi {
                        return (hi, true);
                    }
                }
                if velocity.abs() < 0.5 {
                    return (next, true);
                }
                (next, false)
            }
            Self::Delay {
                delay_ms,
                start_us,
                inner_spec,
                inner_active,
            } => {
                let t0 = *start_us.get_or_insert(now_us);
                let elapsed_ms = now_us.saturating_sub(t0) as f64 / 1000.0;
                if elapsed_ms < *delay_ms {
                    return (current, false);
                }
                let inner = inner_active
                    .get_or_insert_with(|| Box::new(ActiveAnimation::from_spec(inner_spec)));
                inner.step(current, now_us)
            }
            Self::Repeat {
                inner_spec,
                inner_active,
                count,
                reverse,
                completed,
                origin_val,
            } => {
                if *count == 0 {
                    return (current, true);
                }
                let origin = *origin_val.get_or_insert(current);
                let inner = inner_active
                    .get_or_insert_with(|| Box::new(ActiveAnimation::from_spec(inner_spec)));
                let (next, done) = inner.step(current, now_us);
                if !done {
                    return (next, false);
                }
                *completed += 1;
                if *count > 0 && *completed >= *count {
                    return (next, true);
                }
                if *reverse {
                    let mut reversed = ActiveAnimation::from_spec(inner_spec);
                    if let ActiveAnimation::Timing { to_val, .. } = &mut reversed {
                        if (*completed % 2) == 1 {
                            *to_val = origin;
                        }
                    }
                    *inner_active = Some(Box::new(reversed));
                } else {
                    *inner_active = Some(Box::new(ActiveAnimation::from_spec(inner_spec)));
                }
                (next, false)
            }
            Self::Sequence {
                steps,
                index,
                current_active,
            } => {
                if *index >= steps.len() {
                    return (current, true);
                }
                let active = current_active
                    .get_or_insert_with(|| Box::new(ActiveAnimation::from_spec(&steps[*index])));
                let (next, done) = active.step(current, now_us);
                if !done {
                    return (next, false);
                }
                *index += 1;
                *current_active = None;
                (next, *index >= steps.len())
            }
        }
    }
}
