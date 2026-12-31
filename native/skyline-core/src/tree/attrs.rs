//! Pure attribute, WXML text, and typography parsing helpers for `ShadowNode` / `SkylinePage`.

use std::collections::HashMap;

use serde_json::Value;

use crate::render_op::TextFontStyle;

pub(super) trait SaturatingSubF32 {
    fn saturating_sub_f32(self, rhs: f32) -> f32;
}

impl SaturatingSubF32 for f32 {
    fn saturating_sub_f32(self, rhs: f32) -> f32 {
        (self - rhs).max(0.0)
    }
}

pub(super) fn is_truthy_attr(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|v| v != 0.0).unwrap_or(false),
        Value::String(s) => !s.is_empty() && s != "false",
        _ => true,
    }
}

pub(super) fn attr_u64(attrs: &HashMap<String, Value>, keys: &[&str], default: u64) -> u64 {
    for key in keys {
        if let Some(val) = attrs.get(*key) {
            if let Some(n) = val.as_u64() {
                return n;
            }
            if let Some(n) = val.as_f64() {
                if n.is_finite() && n >= 0.0 {
                    return n as u64;
                }
            }
            if let Some(s) = val.as_str() {
                if let Ok(n) = s.trim().parse::<u64>() {
                    return n;
                }
            }
        }
    }
    default
}


pub(super) fn collapse_text_for_whitespace(
    raw: &str,
    white_space: float_pigment_css::typing::WhiteSpace,
) -> String {
    use float_pigment_css::typing::WhiteSpace;
    match white_space {
        WhiteSpace::Pre | WhiteSpace::PreWrap | WhiteSpace::WxPreEdit => raw.to_string(),
        WhiteSpace::PreLine => {
            raw.split('\n')
                .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
                .collect::<Vec<_>>()
                .join("\n")
        }
        WhiteSpace::Normal | WhiteSpace::NoWrap => {
            raw.split_whitespace().collect::<Vec<_>>().join(" ")
        }
    }
}

/// Collapse internal whitespace runs for inline spans while keeping boundary spaces between runs.
/// Inside WeChat `<text>`, explicit `\n` line breaks are preserved unless `white-space: nowrap`.
pub(super) fn collapse_inline_whitespace(
    raw: &str,
    white_space: float_pigment_css::typing::WhiteSpace,
) -> String {
    use float_pigment_css::typing::WhiteSpace;
    match white_space {
        WhiteSpace::Pre | WhiteSpace::PreWrap | WhiteSpace::WxPreEdit => raw.to_string(),
        WhiteSpace::NoWrap => {
            let mut out = String::with_capacity(raw.len());
            let mut prev_ws = false;
            for ch in raw.chars() {
                if ch.is_whitespace() && ch != '\u{00A0}' && ch != '\u{2002}' && ch != '\u{2003}' {
                    if !prev_ws {
                        out.push(' ');
                        prev_ws = true;
                    }
                } else {
                    out.push(ch);
                    prev_ws = false;
                }
            }
            out
        }
        WhiteSpace::Normal | WhiteSpace::PreLine => {
            let mut out = String::with_capacity(raw.len());
            let mut prev_ws = false;
            for ch in raw.chars() {
                if ch == '\r' {
                    continue;
                }
                if ch == '\n' {
                    out.push('\n');
                    prev_ws = false;
                } else if ch.is_whitespace()
                    && ch != '\u{00A0}'
                    && ch != '\u{2002}'
                    && ch != '\u{2003}'
                {
                    if !prev_ws {
                        out.push(' ');
                        prev_ws = true;
                    }
                } else {
                    out.push(ch);
                    prev_ws = false;
                }
            }
            out
        }
    }
}

pub(super) fn attr_string(attrs: &HashMap<String, Value>, keys: &[&str]) -> Option<String> {
    for key in keys {
        if let Some(val) = attrs.get(*key) {
            match val {
                Value::String(s) => return Some(s.clone()),
                Value::Number(n) => return Some(n.to_string()),
                _ => {}
            }
        }
    }
    None
}

pub(super) fn attr_f32(attrs: &HashMap<String, Value>, keys: &[&str]) -> Option<f32> {
    for key in keys {
        if let Some(val) = attrs.get(*key) {
            match val {
                Value::Number(n) => {
                    if let Some(v) = n.as_f64() {
                        return Some(v as f32);
                    }
                }
                Value::String(s) => {
                    if let Ok(v) = s.trim().trim_end_matches("px").parse::<f32>() {
                        return Some(v);
                    }
                }
                _ => {}
            }
        }
    }
    None
}

pub(super) fn attr_string_list(attrs: &HashMap<String, Value>, keys: &[&str]) -> Vec<String> {
    for key in keys {
        if let Some(val) = attrs.get(*key) {
            match val {
                Value::Array(items) => {
                    return items
                        .iter()
                        .filter_map(|v| v.as_str().map(|s| s.to_string()))
                        .collect();
                }
                Value::String(s) => {
                    return s
                        .split(|c: char| c == ',' || c.is_whitespace())
                        .map(|p| p.trim())
                        .filter(|p| !p.is_empty())
                        .map(|p| p.to_string())
                        .collect();
                }
                _ => {}
            }
        }
    }
    Vec::new()
}

pub(super) fn parse_scroll_attr_px(value: &Value, viewport_width: f32) -> Option<f32> {
    match value {
        Value::Number(n) => n.as_f64().map(|v| v as f32),
        Value::String(s) => {
            let trimmed = s.trim();
            if let Some(rpx) = trimmed.strip_suffix("rpx") {
                rpx.trim().parse::<f32>().ok().map(|v| v * (viewport_width / 750.0))
            } else {
                trimmed.trim_end_matches("px").trim().parse::<f32>().ok()
            }
        }
        _ => None,
    }
}

pub(super) fn gesture_kind_for_tag(tag: &str) -> Option<&'static str> {
    match tag {
        "tap-gesture-handler" => Some("tap"),
        "double-tap-gesture-handler" => Some("double-tap"),
        "long-press-gesture-handler" => Some("long-press"),
        "pan-gesture-handler" => Some("pan"),
        "horizontal-drag-gesture-handler" => Some("horizontal-drag"),
        "vertical-drag-gesture-handler" => Some("vertical-drag"),
        "scale-gesture-handler" => Some("scale"),
        "force-press-gesture-handler" => Some("force-press"),
        _ => None,
    }
}

pub(super) fn decode_wxml_entities(input: &str) -> String {
    input
        .replace("&nbsp;", "\u{00A0}")
        .replace("&ensp;", "\u{2002}")
        .replace("&emsp;", "\u{2003}")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&")
}

pub(super) fn apply_wxml_space(input: &str, mode: &str) -> String {
    match mode {
        "ensp" => input.replace(' ', "\u{2002}"),
        "emsp" => input.replace(' ', "\u{2003}"),
        "nbsp" => input.replace(' ', "\u{00A0}"),
        _ => input.to_string(),
    }
}

pub(super) fn parse_font_weight_u16(raw: &str) -> u16 {
    match raw.trim() {
        "bold" | "bolder" => 700,
        "lighter" => 300,
        "normal" | "" => 400,
        other => other.parse::<u16>().unwrap_or(400),
    }
}

pub(super) fn parse_font_style_enum(raw: &str) -> TextFontStyle {
    match raw.trim() {
        "italic" | "oblique" => TextFontStyle::Italic,
        _ => TextFontStyle::Normal,
    }
}
