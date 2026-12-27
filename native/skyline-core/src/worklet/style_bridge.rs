//! Converting evaluated Worklet style maps into fast-path binary `RenderOp`s.

use serde_json::Value;

use crate::geometry::{compute_element_transform_matrix, LengthOrPercent};
use crate::ops::SkylineViewport;
use crate::render_op::{NodeId, RenderOp, RenderOpEncoder};
use crate::style::{parse_style_declarations, resolve_color, resolve_transforms, StyleEngine};

/// Pure-Rust fast-path binding evaluator when a mapper declares a declarative JSON
/// binding (`{"__tinyBinding": {"opacity": "x", "translateX": "tx", "scale": "s", "rotateDeg": "r"}}`)
/// without invoking a JS VM.
pub(crate) fn evaluate_builtin_binding(as_string: &str, hydrated_closure: &str) -> Option<String> {
    let binding_root: Value = serde_json::from_str(as_string).ok()?;
    let binding = binding_root.get("__tinyBinding")?.as_object()?;
    let closure: Value = serde_json::from_str(hydrated_closure).ok()?;
    let read_num = |key: &str| -> Option<f64> {
        let entry = closure.get(key)?;
        entry
            .get("value")
            .and_then(Value::as_f64)
            .or_else(|| entry.as_f64())
    };

    let mut style = serde_json::Map::new();
    if let Some(k) = binding.get("opacity").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            style.insert("opacity".to_owned(), Value::from(v));
        }
    }
    let mut transform_parts = Vec::new();
    if let Some(k) = binding.get("translateX").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            transform_parts.push(format!("translateX({v}px)"));
        }
    }
    if let Some(k) = binding.get("translateY").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            transform_parts.push(format!("translateY({v}px)"));
        }
    }
    if let Some(k) = binding.get("scale").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            transform_parts.push(format!("scale({v})"));
        }
    }
    if let Some(k) = binding.get("rotateDeg").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            transform_parts.push(format!("rotate({v}deg)"));
        }
    }
    if !transform_parts.is_empty() {
        style.insert("transform".to_owned(), Value::String(transform_parts.join(" ")));
    }
    if style.is_empty() {
        None
    } else {
        serde_json::to_string(&Value::Object(style)).ok()
    }
}

pub(crate) fn emit_style_map_render_ops(
    enc: &mut RenderOpEncoder,
    node_id: NodeId,
    style_map: &serde_json::Map<String, Value>,
    viewport: &SkylineViewport,
    box_w: f32,
    box_h: f32,
) {
    let mq = StyleEngine::media_query_status(viewport);
    if let Some(op_val) = style_map.get("opacity") {
        let opacity = op_val
            .as_f64()
            .map(|v| v as f32)
            .or_else(|| op_val.as_str().and_then(|s| s.parse::<f32>().ok()));
        if let Some(op) = opacity {
            enc.push(&RenderOp::SetOpacity {
                node_id,
                opacity: op.clamp(0.0, 1.0),
            });
        }
    }

    if let Some(transform_str) = style_map.get("transform").and_then(Value::as_str) {
        let css = format!("transform: {transform_str};");
        let decls = parse_style_declarations(&css);
        if !decls.is_empty() {
            let mut props = float_pigment_css::property::NodeProperties::new(None);
            for meta in &decls {
                match meta {
                    float_pigment_css::sheet::PropertyMeta::Normal { property }
                    | float_pigment_css::sheet::PropertyMeta::Important { property } => {
                        props.merge_property(property, None, mq.base_font_size);
                    }
                    _ => {}
                }
            }
            let ops = resolve_transforms(props.transform_ref(), &mq, mq.base_font_size);
            let mat = compute_element_transform_matrix(
                0.0,
                0.0,
                box_w,
                box_h,
                &ops,
                (LengthOrPercent::Percent(0.5), LengthOrPercent::Percent(0.5)),
            )
            .unwrap_or([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
            enc.push(&RenderOp::SetTransform {
                node_id,
                matrix: mat,
            });
        }
    }

    let bg_str = style_map
        .get("backgroundColor")
        .or_else(|| style_map.get("background-color"))
        .and_then(Value::as_str);
    if let Some(bg) = bg_str {
        let css = format!("background-color: {bg};");
        let decls = parse_style_declarations(&css);
        if !decls.is_empty() {
            let mut props = float_pigment_css::property::NodeProperties::new(None);
            for meta in &decls {
                match meta {
                    float_pigment_css::sheet::PropertyMeta::Normal { property }
                    | float_pigment_css::sheet::PropertyMeta::Important { property } => {
                        props.merge_property(property, None, mq.base_font_size);
                    }
                    _ => {}
                }
            }
            let color = resolve_color(props.background_color_ref(), [0, 0, 0, 255], [0, 0, 0, 0]);
            enc.push(&RenderOp::SetBackgroundColor { node_id, color });
        }
    }
}

