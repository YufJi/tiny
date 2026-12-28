//! Imperative & scroll-driven `this.animate` / `this.clearAnimate` interpolation.

use crate::geometry::camel_to_kebab;

/// Scroll-driven timing specification forwarded from `this.animate(..., { scrollSource })`.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewAnimationScrollSpec {
    #[serde(default)]
    pub source_view_id: String,
    #[serde(default)]
    pub source_selector: String,
    #[serde(default)]
    pub start_offset: f32,
    #[serde(default)]
    pub end_offset: f32,
    pub time_range: Option<f32>,
}

/// `tree.animate` request payload forwarded from `@tiny-devkit/runtime`'s `this.animate`.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewAnimationRequest {
    #[serde(default)]
    pub view_ids: Vec<String>,
    #[serde(default)]
    pub keyframes: Vec<serde_json::Map<String, serde_json::Value>>,
    #[serde(default)]
    pub duration: f32,
    #[serde(default)]
    pub delay: f32,
    #[serde(default)]
    pub easing: String,
    pub iterations: Option<f32>,
    #[serde(default)]
    pub fill: String,
    #[serde(default)]
    pub selector: String,
    pub scroll: Option<ViewAnimationScrollSpec>,
}

/// `tree.clearAnimate` request payload forwarded from `@tiny-devkit/runtime`'s `this.clearAnimate`.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearViewAnimationRequest {
    #[serde(default)]
    pub view_ids: Vec<String>,
    #[serde(default)]
    pub properties: Vec<String>,
    #[serde(default)]
    pub selector: String,
}

#[derive(Debug, Clone)]
pub struct NormalizedViewKeyframe {
    pub offset: f32,
    /// Normalized kebab-case CSS property -> raw string value.
    pub props: Vec<(String, String)>,
}

fn json_value_to_css_string(v: &serde_json::Value) -> Option<String> {
    match v {
        serde_json::Value::String(s) => Some(s.trim().to_string()),
        serde_json::Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

/// Parse and sort normalized keyframes from `ViewAnimationRequest.keyframes`.
pub fn parse_view_keyframes(
    raw: &[serde_json::Map<String, serde_json::Value>],
) -> Vec<NormalizedViewKeyframe> {
    if raw.is_empty() {
        return Vec::new();
    }
    let count = raw.len();
    let mut frames: Vec<NormalizedViewKeyframe> = Vec::with_capacity(count);
    for (idx, map) in raw.iter().enumerate() {
        let explicit_offset = map
            .get("offset")
            .and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse::<f64>().ok())))
            .map(|v| (v as f32).clamp(0.0, 1.0));
        let offset = explicit_offset.unwrap_or_else(|| {
            if count <= 1 {
                1.0
            } else {
                (idx as f32) / ((count - 1) as f32)
            }
        });
        let mut props = Vec::new();
        for (k, v) in map {
            if k == "offset" || k == "easing" || k == "composite" {
                continue;
            }
            let Some(val_str) = json_value_to_css_string(v) else {
                continue;
            };
            let kebab = camel_to_kebab(k);
            // Normalize `background` solid color to `background-color` so float-pigment-css
            // always resolves it into `background_color`.
            let prop_name = if kebab == "background" && crate::style::parse_css_color(&val_str).is_some() {
                "background-color".to_string()
            } else {
                kebab
            };
            props.push((prop_name, val_str));
        }
        frames.push(NormalizedViewKeyframe { offset, props });
    }
    frames.sort_by(|a, b| a.offset.partial_cmp(&b.offset).unwrap_or(std::cmp::Ordering::Equal));
    frames
}

fn parse_number_and_unit(raw: &str) -> Option<(f32, &str)> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    let mut split_at = 0usize;
    for (i, ch) in s.char_indices() {
        if ch.is_ascii_digit() || ch == '.' || ch == '-' || ch == '+' || ch == 'e' || ch == 'E' {
            split_at = i + ch.len_utf8();
        } else {
            break;
        }
    }
    if split_at == 0 {
        return None;
    }
    let num: f32 = s[..split_at].parse().ok()?;
    let unit = s[split_at..].trim();
    Some((num, unit))
}

fn is_color_property(prop: &str) -> bool {
    matches!(
        prop,
        "color"
            | "background-color"
            | "background"
            | "border-color"
            | "border-top-color"
            | "border-right-color"
            | "border-bottom-color"
            | "border-left-color"
    )
}

fn interpolate_css_value(prop: &str, a: &str, b: &str, t: f32) -> String {
    let t = t.clamp(0.0, 1.0);
    if is_color_property(prop) {
        if let (Some(ca), Some(cb)) = (
            crate::style::parse_css_color(a),
            crate::style::parse_css_color(b),
        ) {
            let lerp_u8 = |x: u8, y: u8| -> u8 {
                ((x as f32) + ((y as f32) - (x as f32)) * t)
                    .round()
                    .clamp(0.0, 255.0) as u8
            };
            let r = lerp_u8(ca[0], cb[0]);
            let g = lerp_u8(ca[1], cb[1]);
            let bl = lerp_u8(ca[2], cb[2]);
            let al = ((ca[3] as f32) + ((cb[3] as f32) - (ca[3] as f32)) * t) / 255.0;
            return format!("rgba({r}, {g}, {bl}, {:.4})", al.clamp(0.0, 1.0));
        }
    }
    if let (Some((va, ua)), Some((vb, ub))) = (parse_number_and_unit(a), parse_number_and_unit(b)) {
        // Unitless `0` inherits the non-empty unit from its peer (e.g. `0` -> `25%`).
        let unit = if ua == ub {
            Some(ua)
        } else if ua.is_empty() && va.abs() < 1e-6 {
            Some(ub)
        } else if ub.is_empty() && vb.abs() < 1e-6 {
            Some(ua)
        } else {
            None
        };
        if let Some(u) = unit {
            let val = va + (vb - va) * t;
            if u.is_empty() {
                return format!("{val:.4}");
            }
            return format!("{val:.3}{u}");
        }
    }
    if prop == "transform" {
        if let Some(interpolated) = interpolate_transform_strings(a, b, t) {
            return interpolated;
        }
    }
    if t < 0.5 {
        a.to_string()
    } else {
        b.to_string()
    }
}

fn parse_transform_calls(raw: &str) -> Option<Vec<(String, Vec<(f32, String)>)>> {
    let mut out = Vec::new();
    let mut rest = raw.trim();
    while !rest.is_empty() {
        let open = rest.find('(')?;
        let close = rest[open + 1..].find(')')? + open + 1;
        let name = rest[..open].trim().to_ascii_lowercase();
        let args_str = &rest[open + 1..close];
        let mut args = Vec::new();
        for part in args_str.split(',') {
            let (v, u) = parse_number_and_unit(part)?;
            args.push((v, u.to_string()));
        }
        out.push((name, args));
        rest = rest[close + 1..].trim();
    }
    (!out.is_empty()).then_some(out)
}

fn interpolate_transform_strings(a: &str, b: &str, t: f32) -> Option<String> {
    let ca = parse_transform_calls(a)?;
    let cb = parse_transform_calls(b)?;
    if ca.len() != cb.len() {
        return None;
    }
    let mut parts = Vec::with_capacity(ca.len());
    for ((na, aa), (nb, ab)) in ca.iter().zip(cb.iter()) {
        if na != nb || aa.len() != ab.len() {
            return None;
        }
        let mut arg_strs = Vec::with_capacity(aa.len());
        for ((va, ua), (vb, ub)) in aa.iter().zip(ab.iter()) {
            let u = if ua == ub {
                ua.as_str()
            } else if ua.is_empty() && va.abs() < 1e-6 {
                ub.as_str()
            } else if ub.is_empty() && vb.abs() < 1e-6 {
                ua.as_str()
            } else {
                return None;
            };
            let v = va + (vb - va) * t;
            if u.is_empty() {
                arg_strs.push(format!("{v:.4}"));
            } else {
                arg_strs.push(format!("{v:.3}{u}"));
            }
        }
        parts.push(format!("{na}({})", arg_strs.join(", ")));
    }
    Some(parts.join(" "))
}

/// Evaluate normalized keyframes at normalized `progress` in `[0.0, 1.0]` and return
/// a semicolon-delimited CSS declaration string ready for `node.animated_styles`.
pub fn sample_view_animation_css(frames: &[NormalizedViewKeyframe], progress: f32) -> String {
    if frames.is_empty() {
        return String::new();
    }
    let p = progress.clamp(0.0, 1.0);
    let mut prop_names: Vec<&str> = Vec::new();
    for frame in frames {
        for (name, _) in &frame.props {
            if !prop_names.contains(&name.as_str()) {
                prop_names.push(name.as_str());
            }
        }
    }
    let mut css = String::new();
    for prop in prop_names {
        let mut stops: Vec<(f32, &str)> = Vec::new();
        for frame in frames {
            if let Some((_, val)) = frame.props.iter().find(|(k, _)| k == prop) {
                stops.push((frame.offset, val.as_str()));
            }
        }
        if stops.is_empty() {
            continue;
        }
        let sampled = if p <= stops[0].0 || stops.len() == 1 {
            stops[0].1.to_string()
        } else if p >= stops[stops.len() - 1].0 {
            stops[stops.len() - 1].1.to_string()
        } else {
            let mut prev = stops[0];
            let mut next = stops[stops.len() - 1];
            for w in stops.windows(2) {
                if p >= w[0].0 && p <= w[1].0 {
                    prev = w[0];
                    next = w[1];
                    break;
                }
            }
            let span = next.0 - prev.0;
            let local_t = if span > 1e-6 {
                ((p - prev.0) / span).clamp(0.0, 1.0)
            } else {
                1.0
            };
            interpolate_css_value(prop, prev.1, next.1, local_t)
        };
        css.push_str(prop);
        css.push_str(": ");
        css.push_str(&sampled);
        css.push_str("; ");
    }
    css
}
