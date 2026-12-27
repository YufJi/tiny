//! Formatting resolved visual styles for `getComputedStyle` / SelectorQuery.

use std::collections::HashMap;

use float_pigment_css::property::NodeProperties;
use float_pigment_css::typing::{BoxSizing, Display, FlexDirection, Position, Visibility};

use super::ResolvedVisualStyle;

pub fn format_rgba(c: [u8; 4]) -> String {
    if c[3] == 255 {
        format!("rgb({}, {}, {})", c[0], c[1], c[2])
    } else {
        format!(
            "rgba({}, {}, {}, {:.3})",
            c[0],
            c[1],
            c[2],
            (c[3] as f32) / 255.0
        )
    }
}

pub fn display_name(display: &Display) -> &'static str {
    match display {
        Display::None => "none",
        Display::Block => "block",
        Display::Flex => "flex",
        Display::Inline => "inline",
        Display::InlineBlock => "inline-block",
        Display::Grid => "grid",
        Display::FlowRoot => "flow-root",
        Display::InlineFlex => "inline-flex",
        Display::InlineGrid => "inline-grid",
    }
}

/// Produce CSS strings for `SelectorQuery.fields({ computedStyle: [...] })`.
pub fn format_computed_style(
    props: &NodeProperties,
    visual: &ResolvedVisualStyle,
    rect_width: f32,
    rect_height: f32,
    requested: &[String],
) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for raw_name in requested {
        let key = raw_name.trim();
        let value = match key {
            "display" => display_name(&visual.display).to_string(),
            "position" => match visual.position {
                Position::Static => "static",
                Position::Relative => "relative",
                Position::Absolute => "absolute",
                Position::Fixed => "fixed",
                Position::Sticky => "sticky",
            }
            .to_string(),
            "box-sizing" | "boxSizing" => match props.box_sizing() {
                BoxSizing::BorderBox => "border-box",
                BoxSizing::PaddingBox => "padding-box",
                BoxSizing::ContentBox => "content-box",
            }
            .to_string(),
            "flex-direction" | "flexDirection" => match props.flex_direction() {
                FlexDirection::Row => "row",
                FlexDirection::RowReverse => "row-reverse",
                FlexDirection::Column => "column",
                FlexDirection::ColumnReverse => "column-reverse",
            }
            .to_string(),
            "justify-content" | "justifyContent" => format!("{:?}", props.justify_content()).to_lowercase(),
            "align-items" | "alignItems" => format!("{:?}", props.align_items()).to_lowercase(),
            "width" => format!("{rect_width}px"),
            "height" => format!("{rect_height}px"),
            "color" => format_rgba(visual.color),
            "background-color" | "backgroundColor" => format_rgba(visual.background_color),
            "opacity" => format!("{}", visual.opacity),
            "visibility" => match visual.visibility {
                Visibility::Visible => "visible",
                Visibility::Hidden => "hidden",
                Visibility::Collapse => "collapse",
            }
            .to_string(),
            "font-size" | "fontSize" => format!("{}px", visual.font_size),
            "font-weight" | "fontWeight" => visual.font_weight.clone(),
            "line-height" | "lineHeight" => format!("{}px", visual.line_height),
            "text-align" | "textAlign" => visual.text_align.clone(),
            "z-index" | "zIndex" => {
                if visual.has_z_index {
                    visual.z_index.to_string()
                } else {
                    "auto".to_string()
                }
            }
            "overflow" => format!("{:?}", visual.overflow_x).to_lowercase(),
            _ => continue,
        };
        out.insert(key.to_string(), value);
    }
    out
}
