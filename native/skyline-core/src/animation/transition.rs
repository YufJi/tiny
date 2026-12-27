//! Implicit CSS `transition` interpolation (`opacity`, `background-color`).

use crate::geometry::TimingCurve;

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
