//! Applying resolved `float-pigment-css` `NodeProperties` onto `float-pigment-forest::Node`.

use float_pigment_css::length_num::LengthNum;
use float_pigment_css::property::NodeProperties;
use float_pigment_css::typing::{BorderStyle, Display, Position};
use float_pigment_forest::{Len, Node, StyleSetter};
use float_pigment_layout::DefLength;

use crate::ops::{SkylineViewport, TextMeasureRequest, TextMeasureResult};
use crate::render_op::NodeId;
use crate::style::{
    resolve_length_px, resolve_number, to_forest_aspect_ratio, to_forest_gap, to_forest_length,
    StyleEngine,
};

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

/// Push all layout-affecting properties from `NodeProperties` into a `float-pigment-forest::Node`.
pub unsafe fn apply_layout_style(
    node: &Node,
    props: &NodeProperties,
    viewport: &SkylineViewport,
    is_text: bool,
) {
    let mq = StyleEngine::media_query_status(viewport);
    let font_size = resolve_length_px(props.font_size_ref(), &mq, mq.base_font_size)
        .unwrap_or(mq.base_font_size)
        .max(1.0);

    if is_text {
        // Measurable text leaf: participates as a block/flex item whose intrinsic size
        // comes from the registered text measure callback.
        node.set_display(Display::Block);
        node.set_box_sizing(float_pigment_css::typing::BoxSizing::BorderBox);
        node.set_width(DefLength::Auto);
        node.set_height(DefLength::Auto);
        node.set_flex_shrink(1.0);
        return;
    }

    node.set_display(props.display());
    node.set_box_sizing(props.box_sizing());
    node.set_direction(props.direction());
    node.set_writing_mode(props.writing_mode());

    // float-pigment-forest defaults position to Relative; map Static/Sticky cleanly.
    let fp_position = match props.position() {
        Position::Static => Position::Static,
        Position::Relative => Position::Relative,
        Position::Absolute => Position::Absolute,
        Position::Fixed => Position::Fixed,
        Position::Sticky => Position::Relative,
    };
    node.set_position(fp_position);

    node.set_left(to_forest_length(props.left_ref(), &mq, font_size));
    node.set_top(to_forest_length(props.top_ref(), &mq, font_size));
    node.set_right(to_forest_length(props.right_ref(), &mq, font_size));
    node.set_bottom(to_forest_length(props.bottom_ref(), &mq, font_size));

    node.set_overflow_x(props.overflow_x());
    node.set_overflow_y(props.overflow_y());

    node.set_width(to_forest_length(props.width_ref(), &mq, font_size));
    node.set_height(to_forest_length(props.height_ref(), &mq, font_size));
    node.set_min_width(to_forest_length(props.min_width_ref(), &mq, font_size));
    node.set_min_height(to_forest_length(props.min_height_ref(), &mq, font_size));
    node.set_max_width(to_forest_length(props.max_width_ref(), &mq, font_size));
    node.set_max_height(to_forest_length(props.max_height_ref(), &mq, font_size));

    node.set_margin_left(to_forest_length(props.margin_left_ref(), &mq, font_size));
    node.set_margin_top(to_forest_length(props.margin_top_ref(), &mq, font_size));
    node.set_margin_right(to_forest_length(props.margin_right_ref(), &mq, font_size));
    node.set_margin_bottom(to_forest_length(props.margin_bottom_ref(), &mq, font_size));

    node.set_padding_left(to_forest_length(props.padding_left_ref(), &mq, font_size));
    node.set_padding_top(to_forest_length(props.padding_top_ref(), &mq, font_size));
    node.set_padding_right(to_forest_length(props.padding_right_ref(), &mq, font_size));
    node.set_padding_bottom(to_forest_length(props.padding_bottom_ref(), &mq, font_size));

    let border_len = |len, style| {
        if matches!(style, BorderStyle::None | BorderStyle::Hidden) {
            DefLength::Points(Len::from_f32(0.0))
        } else {
            to_forest_length(len, &mq, font_size)
        }
    };
    node.set_border_left(border_len(props.border_left_width_ref(), props.border_left_style()));
    node.set_border_top(border_len(props.border_top_width_ref(), props.border_top_style()));
    node.set_border_right(border_len(props.border_right_width_ref(), props.border_right_style()));
    node.set_border_bottom(border_len(props.border_bottom_width_ref(), props.border_bottom_style()));

    node.set_flex_grow(resolve_number(props.flex_grow_ref(), &mq, font_size).max(0.0));
    node.set_flex_shrink(resolve_number(props.flex_shrink_ref(), &mq, font_size).max(0.0));
    node.set_flex_basis(to_forest_length(props.flex_basis_ref(), &mq, font_size));
    node.set_flex_direction(props.flex_direction());
    node.set_flex_wrap(props.flex_wrap());
    node.set_justify_content(props.justify_content());
    node.set_align_content(props.align_content());
    node.set_align_items(props.align_items());
    node.set_align_self(props.align_self());
    node.set_order(resolve_number(props.order_ref(), &mq, font_size).round() as i32);
    node.set_text_align(props.text_align());
    node.set_row_gap(to_forest_gap(props.row_gap_ref(), &mq, font_size));
    node.set_column_gap(to_forest_gap(props.column_gap_ref(), &mq, font_size));
    node.set_aspect_ratio(to_forest_aspect_ratio(props.aspect_ratio_ref(), &mq, font_size));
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
