//! CSS value & visual style resolution (`Length`, `calc()`, colors, borders, shadows, transforms, backdrop-filter).

use float_pigment_css::parser::{parse_inline_style, StyleParsingDebugMode};
use float_pigment_css::property::NodeProperties;
use float_pigment_css::query::MediaQueryStatus;
use float_pigment_css::sheet::PropertyMeta;
use float_pigment_css::typing::{
    Angle, BackgroundImage, BackgroundImageGradientItem, BackgroundImageItem, BorderRadius,
    BorderStyle, BoxShadow, BoxShadowItem, CalcExpr, Color, Content, FontFamily, FontFamilyName,
    FontStyle, FontWeight, GradientColorItem, Length, LengthExpr, LineHeight, Number,
    ShadowItemType, TextAlign, TextDecorationLine, TextDecorationLineItem, TextOverflow, Transform,
    TransformItem, TransformOrigin, WhiteSpace, ZIndex,
};
use float_pigment_css::StyleSheetGroup;

use crate::geometry::{LengthOrPercent, ResolvedTransformOp};
use crate::ops::SkylineViewport;
use super::{
    GradientStop, NodeQueryData, PaintBorderSide, PaintBorders, ResolvedAnimationSpec,
    ResolvedBoxShadow, ResolvedVisualStyle, StyleEngine,
};

/// Parse inline CSS declarations into `float-pigment-css` `PropertyMeta` list.
pub fn parse_style_declarations(css_text: &str) -> Vec<PropertyMeta> {
    if css_text.trim().is_empty() {
        return Vec::new();
    }
    let normalized = super::bincode::normalize_skyline_css(css_text);
    let (props, _warnings) = parse_inline_style(normalized.as_ref(), StyleParsingDebugMode::None);
    props
}

/// Resolve a `float-pigment-css` `Length` into pixels when independent of container size.
pub fn resolve_length_px(
    length: &Length,
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
) -> Option<f32> {
    match length {
        Length::Undefined | Length::Auto => None,
        Length::Px(x) => Some(*x),
        Length::Vw(x) => Some(mq.width / 100.0 * *x),
        Length::Vh(x) => Some(mq.height / 100.0 * *x),
        Length::Vmin(x) => Some(mq.width.min(mq.height) / 100.0 * *x),
        Length::Vmax(x) => Some(mq.width.max(mq.height) / 100.0 * *x),
        Length::Rem(x) => Some(mq.base_font_size * *x),
        Length::Rpx(x) => Some(mq.width / 750.0 * *x),
        Length::Em(x) => Some(font_size * *x),
        Length::Ratio(_) => None,
        Length::Expr(expr) => resolve_length_expr(expr, mq, font_size, None),
    }
}

/// Resolve a `Length` to either fixed `Px` or `Percent` (`0.0..=1.0`).
pub fn resolve_length_or_percent(
    length: &Length,
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
) -> LengthOrPercent {
    match length {
        Length::Ratio(ratio) => LengthOrPercent::Percent(*ratio),
        other => LengthOrPercent::Px(resolve_length_px(other, mq, font_size).unwrap_or(0.0)),
    }
}

/// Evaluate `calc(...)` / `env(...)` expressions.
pub fn resolve_length_expr(
    expr: &LengthExpr,
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
    reference: Option<f32>,
) -> Option<f32> {
    match expr {
        LengthExpr::Invalid => None,
        LengthExpr::Env(name, fallback) => {
            let env_val = match name.as_str() {
                "safe-area-inset-top" => Some(mq.env.safe_area_inset_top),
                "safe-area-inset-bottom" => Some(mq.env.safe_area_inset_bottom),
                "safe-area-inset-left" => Some(mq.env.safe_area_inset_left),
                "safe-area-inset-right" => Some(mq.env.safe_area_inset_right),
                _ => None,
            };
            env_val.or_else(|| resolve_length_px(fallback, mq, font_size))
        }
        LengthExpr::Calc(calc) => eval_calc_expr(calc, mq, font_size, reference),
    }
}

pub fn eval_calc_expr(
    calc: &CalcExpr,
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
    reference: Option<f32>,
) -> Option<f32> {
    match calc {
        CalcExpr::Length(len) => match len {
            Length::Ratio(r) => reference.map(|base| base * *r),
            other => resolve_length_px(other, mq, font_size),
        },
        CalcExpr::Number(num) => Some(resolve_number(num, mq, font_size)),
        CalcExpr::Angle(angle) => Some(resolve_angle_deg(angle, mq, font_size)),
        CalcExpr::Plus(a, b) => {
            Some(eval_calc_expr(a, mq, font_size, reference)? + eval_calc_expr(b, mq, font_size, reference)?)
        }
        CalcExpr::Sub(a, b) => {
            Some(eval_calc_expr(a, mq, font_size, reference)? - eval_calc_expr(b, mq, font_size, reference)?)
        }
        CalcExpr::Mul(a, b) => {
            Some(eval_calc_expr(a, mq, font_size, reference)? * eval_calc_expr(b, mq, font_size, reference)?)
        }
        CalcExpr::Div(a, b) => {
            let denom = eval_calc_expr(b, mq, font_size, reference)?;
            if denom == 0.0 {
                Some(0.0)
            } else {
                Some(eval_calc_expr(a, mq, font_size, reference)? / denom)
            }
        }
        CalcExpr::Min(items) => {
            let mut acc: Option<f32> = None;
            for item in items.iter() {
                let v = eval_calc_expr(item, mq, font_size, reference)?;
                acc = Some(acc.map_or(v, |cur| cur.min(v)));
            }
            acc
        }
        CalcExpr::Max(items) => {
            let mut acc: Option<f32> = None;
            for item in items.iter() {
                let v = eval_calc_expr(item, mq, font_size, reference)?;
                acc = Some(acc.map_or(v, |cur| cur.max(v)));
            }
            acc
        }
        CalcExpr::Clamp(min_e, val_e, max_e) => {
            let lo = eval_calc_expr(min_e, mq, font_size, reference)?;
            let v = eval_calc_expr(val_e, mq, font_size, reference)?;
            let hi = eval_calc_expr(max_e, mq, font_size, reference)?;
            Some(v.max(lo).min(hi))
        }
    }
}

pub fn resolve_number(num: &Number, mq: &MediaQueryStatus<f32>, font_size: f32) -> f32 {
    match num {
        Number::F32(v) => *v,
        Number::I32(v) => *v as f32,
        Number::Calc(c) => eval_calc_expr(c, mq, font_size, None).unwrap_or(0.0),
    }
}

pub fn resolve_angle_deg(angle: &Angle, mq: &MediaQueryStatus<f32>, font_size: f32) -> f32 {
    match angle {
        Angle::Deg(d) => *d,
        Angle::Grad(g) => *g * 0.9,
        Angle::Rad(r) => r.to_degrees(),
        Angle::Turn(t) => *t * 360.0,
        Angle::Calc(c) => eval_calc_expr(c, mq, font_size, None).unwrap_or(0.0),
    }
}

pub fn resolve_color(color: &Color, current_color: [u8; 4], default: [u8; 4]) -> [u8; 4] {
    match color {
        Color::Specified(r, g, b, a) => [*r, *g, *b, *a],
        Color::CurrentColor => current_color,
        Color::Undefined => default,
    }
}

/// Parse a standalone CSS color string (e.g. `"lightgreen"`, `"#ECBDF0"`, `"rgba(0,0,0,0.5)"`)
/// using `float-pigment-css`. Returns `None` if empty or invalid.
pub fn parse_css_color(raw: &str) -> Option<[u8; 4]> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let decl = format!("background-color: {trimmed};");
    let (metas, _) = parse_inline_style(&decl, StyleParsingDebugMode::None);
    if metas.is_empty() {
        return None;
    }
    let group = StyleSheetGroup::new();
    let mq = StyleEngine::media_query_status(&SkylineViewport::default());
    let rules = group.query_matched_rules::<f32, NodeQueryData>(&[], &mq);
    let mut props = NodeProperties::new(None);
    rules.merge_node_properties(&mut props, None, mq.base_font_size, &metas);
    match props.background_color() {
        Color::Specified(r, g, b, a) => Some([r, g, b, a]),
        _ => None,
    }
}

fn border_style_str(style: &BorderStyle) -> &'static str {
    match style {
        BorderStyle::None => "none",
        BorderStyle::Solid => "solid",
        BorderStyle::Dotted => "dotted",
        BorderStyle::Dashed => "dashed",
        BorderStyle::Hidden => "hidden",
        BorderStyle::Double => "double",
        BorderStyle::Groove => "groove",
        BorderStyle::Ridge => "ridge",
        BorderStyle::Inset => "inset",
        BorderStyle::Outset => "outset",
    }
}

fn resolve_border_side(
    width: &Length,
    style: BorderStyle,
    color: &Color,
    current_color: [u8; 4],
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
) -> PaintBorderSide {
    let style_name = border_style_str(&style);
    let w = if matches!(style, BorderStyle::None | BorderStyle::Hidden) {
        0.0
    } else {
        resolve_length_px(width, mq, font_size).unwrap_or(0.0).max(0.0)
    };
    PaintBorderSide {
        width: w,
        style: style_name.to_string(),
        color: resolve_color(color, current_color, current_color),
    }
}

fn resolve_border_radius(
    radius: &BorderRadius,
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
) -> LengthOrPercent {
    match radius {
        BorderRadius::Pos(rx, _ry) => resolve_length_or_percent(rx, mq, font_size),
    }
}

/// Convert `float-pigment-css` `NodeProperties` into a ready-to-paint `ResolvedVisualStyle`.
pub fn resolve_visual_style(
    props: &NodeProperties,
    viewport: &SkylineViewport,
) -> ResolvedVisualStyle {
    let mq = StyleEngine::media_query_status(viewport);
    let font_size = resolve_length_px(props.font_size_ref(), &mq, mq.base_font_size)
        .unwrap_or(mq.base_font_size)
        .max(1.0);
    let color = resolve_color(props.color_ref(), [0, 0, 0, 255], [0, 0, 0, 255]);
    let background_color = resolve_color(props.background_color_ref(), color, [0, 0, 0, 0]);

    let background_gradient = match props.background_image_ref() {
        BackgroundImage::List(items) => items.iter().find_map(|item| match item {
            BackgroundImageItem::Gradient(BackgroundImageGradientItem::LinearGradient(
                angle,
                stops,
            )) => {
                let angle_deg = resolve_angle_deg(angle, &mq, font_size);
                let mut resolved_stops = Vec::with_capacity(stops.len());
                for stop in stops.iter() {
                    match stop {
                        GradientColorItem::SimpleColorHint(c) => {
                            resolved_stops.push(GradientStop {
                                color: resolve_color(c, color, [0, 0, 0, 0]),
                                position: None,
                            });
                        }
                        GradientColorItem::ColorHint(c, len) => {
                            let pos = match len {
                                Length::Ratio(r) => Some(r.clamp(0.0, 1.0)),
                                _ => None,
                            };
                            resolved_stops.push(GradientStop {
                                color: resolve_color(c, color, [0, 0, 0, 0]),
                                position: pos,
                            });
                        }
                        GradientColorItem::AngleOrPercentageColorHint(c, ap) => {
                            let pos = match ap {
                                float_pigment_css::typing::AngleOrPercentage::Percentage(p) => {
                                    Some(p.clamp(0.0, 1.0))
                                }
                                _ => None,
                            };
                            resolved_stops.push(GradientStop {
                                color: resolve_color(c, color, [0, 0, 0, 0]),
                                position: pos,
                            });
                        }
                    }
                }
                if resolved_stops.len() >= 2 {
                    Some((angle_deg, resolved_stops))
                } else {
                    None
                }
            }
            _ => None,
        }),
    };

    let background_image_url = match props.background_image_ref() {
        BackgroundImage::List(items) => items.iter().find_map(|item| match item {
            BackgroundImageItem::Url(u) if !u.as_str().is_empty() => Some(u.as_str().to_owned()),
            _ => None,
        }),
    };

    let content_text = match props.content_ref() {
        Content::Str(s) => Some(s.as_str().to_owned()),
        Content::Url(u) => Some(u.as_str().to_owned()),
        Content::None | Content::Normal => None,
    };

    let animation = ResolvedAnimationSpec::from_properties(props, None);

    let borders = PaintBorders {
        top: resolve_border_side(
            props.border_top_width_ref(),
            props.border_top_style(),
            props.border_top_color_ref(),
            color,
            &mq,
            font_size,
        ),
        right: resolve_border_side(
            props.border_right_width_ref(),
            props.border_right_style(),
            props.border_right_color_ref(),
            color,
            &mq,
            font_size,
        ),
        bottom: resolve_border_side(
            props.border_bottom_width_ref(),
            props.border_bottom_style(),
            props.border_bottom_color_ref(),
            color,
            &mq,
            font_size,
        ),
        left: resolve_border_side(
            props.border_left_width_ref(),
            props.border_left_style(),
            props.border_left_color_ref(),
            color,
            &mq,
            font_size,
        ),
    };

    let border_radius = [
        resolve_border_radius(props.border_top_left_radius_ref(), &mq, font_size),
        resolve_border_radius(props.border_top_right_radius_ref(), &mq, font_size),
        resolve_border_radius(props.border_bottom_right_radius_ref(), &mq, font_size),
        resolve_border_radius(props.border_bottom_left_radius_ref(), &mq, font_size),
    ];

    let mut box_shadows = Vec::new();
    if let BoxShadow::List(items) = props.box_shadow_ref() {
        for item in items.iter() {
            let BoxShadowItem::List(parts) = item;
            let mut inset = false;
            let mut offset_x = 0.0;
            let mut offset_y = 0.0;
            let mut blur = 0.0;
            let mut spread = 0.0;
            let mut shadow_color = color;
            for part in parts.iter() {
                match part {
                    ShadowItemType::Inset => inset = true,
                    ShadowItemType::OffsetX(l) => {
                        offset_x = resolve_length_px(l, &mq, font_size).unwrap_or(0.0);
                    }
                    ShadowItemType::OffsetY(l) => {
                        offset_y = resolve_length_px(l, &mq, font_size).unwrap_or(0.0);
                    }
                    ShadowItemType::BlurRadius(l) => {
                        blur = resolve_length_px(l, &mq, font_size).unwrap_or(0.0).max(0.0);
                    }
                    ShadowItemType::SpreadRadius(l) => {
                        spread = resolve_length_px(l, &mq, font_size).unwrap_or(0.0);
                    }
                    ShadowItemType::Color(c) => {
                        shadow_color = resolve_color(c, color, color);
                    }
                }
            }
            box_shadows.push(ResolvedBoxShadow {
                inset,
                offset_x,
                offset_y,
                blur,
                spread,
                color: shadow_color,
            });
        }
    }

    let transforms = resolve_transforms(props.transform_ref(), &mq, font_size);

    let transform_origin = match props.transform_origin_ref() {
        TransformOrigin::LengthTuple(x, y, _) => (
            resolve_length_or_percent(x, &mq, font_size),
            resolve_length_or_percent(y, &mq, font_size),
        ),
        TransformOrigin::Left => (LengthOrPercent::Percent(0.0), LengthOrPercent::Percent(0.5)),
        TransformOrigin::Right => (LengthOrPercent::Percent(1.0), LengthOrPercent::Percent(0.5)),
        TransformOrigin::Top => (LengthOrPercent::Percent(0.5), LengthOrPercent::Percent(0.0)),
        TransformOrigin::Bottom => (LengthOrPercent::Percent(0.5), LengthOrPercent::Percent(1.0)),
        TransformOrigin::Center => (LengthOrPercent::Percent(0.5), LengthOrPercent::Percent(0.5)),
        TransformOrigin::Length(x) => (
            resolve_length_or_percent(x, &mq, font_size),
            LengthOrPercent::Percent(0.5),
        ),
    };

    let opacity = resolve_number(props.opacity_ref(), &mq, font_size).clamp(0.0, 1.0);
    let (has_z_index, z_index) = match props.z_index_ref() {
        ZIndex::Auto => (false, 0),
        ZIndex::Num(n) => (true, resolve_number(n, &mq, font_size).round() as i32),
    };

    let font_weight = match props.font_weight_ref() {
        FontWeight::Normal => "400".to_string(),
        FontWeight::Bold => "700".to_string(),
        FontWeight::Bolder => "700".to_string(),
        FontWeight::Lighter => "300".to_string(),
        FontWeight::Num(n) => format!("{}", resolve_number(n, &mq, font_size).round() as i32),
    };

    let font_style = match props.font_style_ref() {
        FontStyle::Normal => "normal".to_string(),
        FontStyle::Italic => "italic".to_string(),
        FontStyle::Oblique(_) => "oblique".to_string(),
    };

    let font_family = match props.font_family_ref() {
        FontFamily::Names(names) if !names.is_empty() => names
            .iter()
            .map(|n| match n {
                FontFamilyName::Serif => "serif".to_string(),
                FontFamilyName::SansSerif => "sans-serif".to_string(),
                FontFamilyName::Monospace => "monospace".to_string(),
                FontFamilyName::Cursive => "cursive".to_string(),
                FontFamilyName::Fantasy => "fantasy".to_string(),
                FontFamilyName::SystemUi => "-apple-system, BlinkMacSystemFont, sans-serif".to_string(),
                FontFamilyName::Title(s) => format!("\"{}\"", s.as_str()),
            })
            .collect::<Vec<_>>()
            .join(", "),
        _ => "-apple-system, BlinkMacSystemFont, \"PingFang SC\", sans-serif".to_string(),
    };

    let line_height = match props.line_height_ref() {
        LineHeight::Normal => font_size * 1.35,
        LineHeight::Num(n) => (font_size * resolve_number(n, &mq, font_size)).max(font_size),
        LineHeight::Length(len) => match len {
            Length::Ratio(r) => (font_size * *r).max(font_size),
            other => resolve_length_px(other, &mq, font_size).unwrap_or(font_size * 1.35),
        },
    };

    let text_align = match props.text_align() {
        TextAlign::Center => "center",
        TextAlign::Right | TextAlign::End => "right",
        _ => "left",
    }
    .to_string();

    let ellipsis = matches!(props.text_overflow(), TextOverflow::Ellipsis);
    let nowrap = matches!(props.white_space(), WhiteSpace::NoWrap | WhiteSpace::Pre);
    let line_clamp = resolve_number(props.wx_line_clamp_ref(), &mq, font_size)
        .round()
        .max(0.0) as u32;
    let text_decoration = match props.text_decoration_line_ref() {
        TextDecorationLine::List(items) => items.iter().fold(0u8, |acc, item| match item {
            TextDecorationLineItem::Underline => acc | 1,
            TextDecorationLineItem::LineThrough => acc | 2,
            TextDecorationLineItem::Overline => acc | 4,
            _ => acc,
        }),
        _ => 0,
    };

    ResolvedVisualStyle {
        display: props.display(),
        position: props.position(),
        visibility: props.visibility(),
        pointer_events: props.pointer_events(),
        overflow_x: props.overflow_x(),
        overflow_y: props.overflow_y(),
        opacity,
        z_index,
        has_z_index,
        color,
        background_color,
        background_gradient,
        background_image_url,
        content_text,
        animation,
        borders,
        border_radius,
        box_shadows,
        transforms,
        transform_origin,
        font_size,
        font_weight,
        font_style,
        font_family,
        line_height,
        text_align,
        ellipsis,
        nowrap,
        line_clamp,
        text_decoration,
    }
}

/// Resolve `float-pigment-css` `Transform` items into 2D `ResolvedTransformOp` steps.
pub fn resolve_transforms(
    transform: &Transform,
    mq: &MediaQueryStatus<f32>,
    font_size: f32,
) -> Vec<ResolvedTransformOp> {
    let mut transforms = Vec::new();
    let Transform::Series(series) = transform;
    for item in series.iter() {
        match item {
            TransformItem::None => {}
            TransformItem::Matrix(m) => transforms.push(ResolvedTransformOp::Matrix(*m)),
            TransformItem::Matrix3D(m) => {
                transforms.push(ResolvedTransformOp::Matrix([
                    m[0], m[1], m[4], m[5], m[12], m[13],
                ]));
            }
            TransformItem::Translate2D(x, y) | TransformItem::Translate3D(x, y, _) => {
                transforms.push(ResolvedTransformOp::Translate(
                    resolve_length_or_percent(x, mq, font_size),
                    resolve_length_or_percent(y, mq, font_size),
                ));
            }
            TransformItem::Scale2D(sx, sy) | TransformItem::Scale3D(sx, sy, _) => {
                transforms.push(ResolvedTransformOp::Scale(*sx, *sy));
            }
            TransformItem::Rotate2D(angle) => {
                let rad = resolve_angle_deg(angle, mq, font_size).to_radians();
                transforms.push(ResolvedTransformOp::RotateRad(rad));
            }
            TransformItem::Rotate3D(_x, _y, z, angle) => {
                if *z != 0.0 {
                    let sign = if *z < 0.0 { -1.0 } else { 1.0 };
                    let rad = (resolve_angle_deg(angle, mq, font_size) * sign).to_radians();
                    transforms.push(ResolvedTransformOp::RotateRad(rad));
                }
            }
            TransformItem::Skew(ax, ay) => {
                transforms.push(ResolvedTransformOp::SkewRad(
                    resolve_angle_deg(ax, mq, font_size).to_radians(),
                    resolve_angle_deg(ay, mq, font_size).to_radians(),
                ));
            }
            TransformItem::Perspective(_) => {}
        }
    }
    transforms
}


/// Parse `backdrop-filter: blur(12px)` from inline CSS declarations.
pub fn parse_backdrop_blur_sigma(css_inline: &str) -> f32 {
    for decl in css_inline.split(';') {
        let Some((k, v)) = decl.split_once(':') else {
            continue;
        };
        let key = k.trim().to_ascii_lowercase();
        if key == "backdrop-filter" || key == "-webkit-backdrop-filter" {
            let lower = v.to_ascii_lowercase();
            if let Some(start) = lower.find("blur(") {
                let rest = &lower[start + 5..];
                if let Some(end) = rest.find(')') {
                    let raw = rest[..end].trim().trim_end_matches("px").trim();
                    if let Ok(val) = raw.parse::<f32>() {
                        return val.max(0.0);
                    }
                }
            }
        }
    }
    0.0
}
