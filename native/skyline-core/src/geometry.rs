//! Layer 0 pure 2D geometry, transform matrix math, timing curves, and shared string helpers.
//!
//! Zero dependencies on `float-pigment-*`, CSS resolution, layout, or animations.
//! Extracting this module breaks the `style <-> animation` cycle and the
//! `hit_test -> animation` inversion.

/// Length in CSS pixels or a ratio of the element's reference dimension (`0.0..=1.0`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LengthOrPercent {
    Px(f32),
    Percent(f32),
}

impl LengthOrPercent {
    pub fn resolve(self, reference: f32) -> f32 {
        match self {
            Self::Px(v) => v,
            Self::Percent(p) => reference * p,
        }
    }
}

/// Resolved 2D transform operation evaluated with element box size during paint/hit-test.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ResolvedTransformOp {
    Matrix([f32; 6]),
    Translate(LengthOrPercent, LengthOrPercent),
    Scale(f32, f32),
    RotateRad(f32),
    SkewRad(f32, f32),
}

/// CSS easing curve shared by `@keyframes`, `transition`, and `this.animate`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum TimingCurve {
    Linear,
    CubicBezier(f32, f32, f32, f32),
    Steps { count: i32, jump_start: bool },
}

impl TimingCurve {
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
    let sample_x =
        |u: f32| (((1.0 - 3.0 * x2 + 3.0 * x1) * u + (3.0 * x2 - 6.0 * x1)) * u + 3.0 * x1) * u;
    let sample_y =
        |u: f32| (((1.0 - 3.0 * y2 + 3.0 * y1) * u + (3.0 * y2 - 6.0 * y1)) * u + 3.0 * y1) * u;
    let slope_x = |u: f32| {
        (3.0 * (1.0 - 3.0 * x2 + 3.0 * x1) * u + 2.0 * (3.0 * x2 - 6.0 * x1)) * u + 3.0 * x1
    };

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

/// Convert a camelCase identifier into kebab-case CSS/attribute naming.
pub fn camel_to_kebab(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 4);
    for ch in input.chars() {
        if ch.is_ascii_uppercase() {
            if !out.is_empty() {
                out.push('-');
            }
            out.push(ch.to_ascii_lowercase());
        } else {
            out.push(ch);
        }
    }
    out
}
