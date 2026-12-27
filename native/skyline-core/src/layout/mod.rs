//! Layout subsystem built on `float-pigment-forest` (Layer 2).

pub(crate) mod forest_node;
pub mod forest_style;

pub(crate) use forest_node::ForestHandle;
pub use forest_style::{
    apply_layout_style, to_forest_aspect_ratio, to_forest_gap, to_forest_length,
};

use crate::ops::{TextMeasureRequest, TextMeasureResult};
use crate::render_op::NodeId;

/// Parent-relative computed box geometry returned from `calculate_layout_for_dart`.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct ComputedLayoutRect {
    pub node_id: NodeId,
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub height: f32,
}

/// Compute `(src_rect, dst_rect)` in `[x, y, width, height]` form for all 13 WeChat `<image mode="...">` modes.
pub fn compute_image_rects(
    mode: &str,
    box_w: f32,
    box_h: f32,
    nat_w: f32,
    nat_h: f32,
) -> ([f32; 4], [f32; 4]) {
    if box_w <= 0.0 || box_h <= 0.0 || nat_w <= 0.0 || nat_h <= 0.0 {
        return (
            [0.0, 0.0, nat_w.max(0.0), nat_h.max(0.0)],
            [0.0, 0.0, box_w.max(0.0), box_h.max(0.0)],
        );
    }
    let full_src = [0.0, 0.0, nat_w, nat_h];
    let full_dst = [0.0, 0.0, box_w, box_h];
    match mode {
        "scaleToFill" | "widthFix" | "heightFix" | "" => (full_src, full_dst),
        "aspectFit" => {
            let scale = (box_w / nat_w).min(box_h / nat_h);
            let dw = nat_w * scale;
            let dh = nat_h * scale;
            (full_src, [(box_w - dw) * 0.5, (box_h - dh) * 0.5, dw, dh])
        }
        "aspectFill" => {
            let scale = (box_w / nat_w).max(box_h / nat_h);
            let sw = box_w / scale;
            let sh = box_h / scale;
            ([(nat_w - sw) * 0.5, (nat_h - sh) * 0.5, sw, sh], full_dst)
        }
        _ => {
            let dx = if mode.contains("left") {
                0.0
            } else if mode.contains("right") {
                box_w - nat_w
            } else {
                (box_w - nat_w) * 0.5
            };
            let dy = if mode.contains("top") {
                0.0
            } else if mode.contains("bottom") {
                box_h - nat_h
            } else {
                (box_h - nat_h) * 0.5
            };
            (full_src, [dx, dy, nat_w, nat_h])
        }
    }
}

/// Built-in deterministic heuristic text measurer used when no host Canvas2D/CoreText
/// callback is supplied (e.g. headless Rust unit tests).
pub fn fallback_measure_text(req: &TextMeasureRequest) -> TextMeasureResult {
    if req.text.is_empty() {
        return TextMeasureResult {
            width: 0.0,
            height: 0.0,
        };
    }

    let font_size = req.font_size.max(1.0);
    let line_height = req.line_height.max(font_size);
    let max_width = if req.nowrap {
        None
    } else {
        req.max_width.filter(|w| w.is_finite() && *w > 0.0)
    };

    let char_width = |ch: char| -> f32 {
        if ch.is_ascii() {
            if ch == ' ' {
                font_size * 0.32
            } else if ch.is_ascii_uppercase() || ch == 'm' || ch == 'w' {
                font_size * 0.68
            } else {
                font_size * 0.56
            }
        } else {
            font_size
        }
    };

    let mut max_line_w: f32 = 0.0;
    let mut line_count: usize = 0;

    for raw_line in req.text.split('\n') {
        if let Some(limit) = max_width {
            let mut current_w = 0.0;
            let mut has_any = false;
            for ch in raw_line.chars() {
                let cw = char_width(ch);
                if has_any && current_w + cw > limit {
                    max_line_w = max_line_w.max(current_w);
                    line_count += 1;
                    current_w = cw;
                } else {
                    current_w += cw;
                    has_any = true;
                }
            }
            max_line_w = max_line_w.max(current_w);
            line_count += 1;
        } else {
            let w: f32 = raw_line.chars().map(char_width).sum();
            max_line_w = max_line_w.max(w);
            line_count += 1;
        }
    }

    TextMeasureResult {
        width: max_line_w.ceil(),
        height: (line_count.max(1) as f32 * line_height).ceil(),
    }
}
