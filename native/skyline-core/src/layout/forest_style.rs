//! Pushing resolved `float-pigment-css` properties onto `float-pigment-forest::Node`.

use float_pigment_css::length_num::LengthNum;
use float_pigment_css::property::NodeProperties;
use float_pigment_css::query::MediaQueryStatus;
use float_pigment_css::typing::{AspectRatio, BorderStyle, Display, Gap, Length, Position};
use float_pigment_forest::{Len, Node, StyleSetter};
use float_pigment_layout::DefLength;

use crate::ops::SkylineViewport;
use crate::style::{resolve_length_px, resolve_number, StyleEngine};

/// Convert `float-pigment-css` `Length` into `float-pigment-layout::DefLength<Len>`.
pub fn to_forest_length(
    length: &Length,
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
) -> float_pigment_forest::Length {
    use float_pigment_forest::Len;
    use float_pigment_layout::DefLength;

    match length {
        Length::Undefined => DefLength::Undefined,
        Length::Auto => DefLength::Auto,
        Length::Ratio(ratio) => DefLength::Percent(*ratio),
        other => match resolve_length_px(other, mq, font_size) {
            Some(px) if px.is_finite() => DefLength::Points(Len::from_f32(px)),
            _ => DefLength::Auto,
        },
    }
}

/// Convert `float-pigment-css` `Gap` into `float-pigment-forest::Length`.
pub fn to_forest_gap(
    gap: &Gap,
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
) -> float_pigment_forest::Length {
    match gap {
        Gap::Normal => float_pigment_layout::DefLength::Undefined,
        Gap::Length(len) => to_forest_length(len, mq, font_size),
    }
}

/// Convert `float-pigment-css` `AspectRatio` into `Option<f32>`.
pub fn to_forest_aspect_ratio(
    ratio: &AspectRatio,
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
) -> Option<f32> {
    match ratio {
        AspectRatio::Auto => None,
        AspectRatio::Ratio(w, h) => {
            let wn = resolve_number(w, mq, font_size);
            let hn = resolve_number(h, mq, font_size);
            if wn > 0.0 && hn > 0.0 {
                Some(wn / hn)
            } else {
                None
            }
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
