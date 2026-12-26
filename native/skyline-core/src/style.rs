//! CSS style engine built on WeChat's `float-pigment-css`.

use std::collections::HashMap;
use std::num::NonZeroUsize;
use std::rc::Rc;

use float_pigment_css::length_num::LengthNum;
use float_pigment_css::parser::{parse_inline_style, StyleParsingDebugMode};
use float_pigment_css::property::NodeProperties;
use float_pigment_css::query::{
    EnvValues, MediaQueryStatus, StyleNode, StyleNodeAttributeCaseSensitivity, StyleNodeClass,
};
use float_pigment_css::sheet::{KeyFrames, PropertyMeta, PseudoElements, Theme};
use float_pigment_css::typing::{
    Angle, AspectRatio, BackgroundImage, BackgroundImageGradientItem, BackgroundImageItem,
    BorderRadius, BorderStyle, BoxShadow, BoxShadowItem, BoxSizing, CalcExpr, Color, Content,
    Display, FlexDirection, FontFamily, FontFamilyName, FontStyle, FontWeight, Gap,
    GradientColorItem, Length, LengthExpr, LineHeight, Number, Overflow, PointerEvents, Position,
    ShadowItemType, TextAlign, TextOverflow, Transform, TransformItem, TransformOrigin, Visibility,
    WhiteSpace, ZIndex,
};
use float_pigment_css::{StyleSheetGroup, StyleSheetResource};

use crate::animation::ResolvedAnimationSpec;
use crate::bincode_css::BincodeStyleSheetInput;
use crate::ops::{SkylineFeatureFlags, SkylineViewport, StyleSheetInput};

pub const UA_SHEET_PATH: &str = "__tiny_skyline_ua__";

/// One class entry carried by a `ShadowNode`, optionally scoped to a `glass-easel` scope id.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopedClass {
    pub name: String,
    pub scope: Option<NonZeroUsize>,
}

impl StyleNodeClass for ScopedClass {
    fn name(&self) -> &str {
        &self.name
    }

    fn scope(&self) -> Option<NonZeroUsize> {
        self.scope
    }
}

/// Snapshot of a node's selector-matching identity for `float-pigment-css` ancestor queries.
#[derive(Debug, Clone)]
pub struct NodeQueryData {
    pub tag_name: String,
    pub dom_id: String,
    pub classes: Vec<ScopedClass>,
    pub attributes: HashMap<String, String>,
    pub style_scope: Option<NonZeroUsize>,
    pub extra_style_scope: Option<NonZeroUsize>,
    pub host_style_scope: Option<NonZeroUsize>,
    pub pseudo_element: Option<PseudoElements>,
}

impl StyleNode for NodeQueryData {
    type Class = ScopedClass;
    type ClassIter<'a> = std::slice::Iter<'a, ScopedClass>;

    fn style_scope(&self) -> Option<NonZeroUsize> {
        self.style_scope
    }

    fn extra_style_scope(&self) -> Option<NonZeroUsize> {
        self.extra_style_scope
    }

    fn host_style_scope(&self) -> Option<NonZeroUsize> {
        self.host_style_scope
    }

    fn tag_name(&self) -> &str {
        &self.tag_name
    }

    fn id(&self) -> Option<&str> {
        if self.dom_id.is_empty() {
            None
        } else {
            Some(self.dom_id.as_str())
        }
    }

    fn classes(&self) -> Self::ClassIter<'_> {
        self.classes.iter()
    }

    fn attribute(&self, name: &str) -> Option<(&str, StyleNodeAttributeCaseSensitivity)> {
        self.attributes
            .get(name)
            .map(|value| (value.as_str(), StyleNodeAttributeCaseSensitivity::CaseSensitive))
    }

    fn pseudo_element(&self) -> Option<PseudoElements> {
        self.pseudo_element.clone()
    }
}

/// Linear gradient stop in `[0.0, 1.0]`.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GradientStop {
    pub color: [u8; 4],
    pub position: Option<f32>,
}

/// Background fill resolved for painting.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PaintFill {
    Solid {
        color: [u8; 4],
    },
    LinearGradient {
        angle_deg: f32,
        stops: Vec<GradientStop>,
    },
}

/// One border edge resolved for painting.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaintBorderSide {
    pub width: f32,
    pub style: String,
    pub color: [u8; 4],
}

/// Four border edges resolved for painting.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaintBorders {
    pub top: PaintBorderSide,
    pub right: PaintBorderSide,
    pub bottom: PaintBorderSide,
    pub left: PaintBorderSide,
}

/// One resolved CSS `box-shadow`.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedBoxShadow {
    pub inset: bool,
    pub offset_x: f32,
    pub offset_y: f32,
    pub blur: f32,
    pub spread: f32,
    pub color: [u8; 4],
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

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum LengthOrPercent {
    Px(f32),
    Percent(f32),
}

impl LengthOrPercent {
    pub fn resolve(self, reference: f32) -> f32 {
        match self {
            LengthOrPercent::Px(v) => v,
            LengthOrPercent::Percent(p) => reference * p,
        }
    }
}

/// Resolved visual, text, and transform properties ready for painting & hit-testing.
#[derive(Debug, Clone)]
pub struct ResolvedVisualStyle {
    pub display: Display,
    pub position: Position,
    pub visibility: Visibility,
    pub pointer_events: PointerEvents,
    pub overflow_x: Overflow,
    pub overflow_y: Overflow,
    pub opacity: f32,
    pub z_index: i32,
    pub has_z_index: bool,
    pub color: [u8; 4],
    pub background_color: [u8; 4],
    pub background_gradient: Option<(f32, Vec<GradientStop>)>,
    pub background_image_url: Option<String>,
    pub content_text: Option<String>,
    pub animation: Option<ResolvedAnimationSpec>,
    pub borders: PaintBorders,
    pub border_radius: [LengthOrPercent; 4],
    pub box_shadows: Vec<ResolvedBoxShadow>,
    pub transforms: Vec<ResolvedTransformOp>,
    pub transform_origin: (LengthOrPercent, LengthOrPercent),
    pub font_size: f32,
    pub font_weight: String,
    pub font_style: String,
    pub font_family: String,
    pub line_height: f32,
    pub text_align: String,
    pub ellipsis: bool,
    pub nowrap: bool,
}

impl Default for ResolvedVisualStyle {
    fn default() -> Self {
        Self {
            display: Display::Flex,
            position: Position::Static,
            visibility: Visibility::Visible,
            pointer_events: PointerEvents::Auto,
            overflow_x: Overflow::Visible,
            overflow_y: Overflow::Visible,
            opacity: 1.0,
            z_index: 0,
            has_z_index: false,
            color: [0, 0, 0, 255],
            background_color: [0, 0, 0, 0],
            background_gradient: None,
            background_image_url: None,
            content_text: None,
            animation: None,
            borders: PaintBorders {
                top: PaintBorderSide { width: 0.0, style: "none".into(), color: [0, 0, 0, 255] },
                right: PaintBorderSide { width: 0.0, style: "none".into(), color: [0, 0, 0, 255] },
                bottom: PaintBorderSide { width: 0.0, style: "none".into(), color: [0, 0, 0, 255] },
                left: PaintBorderSide { width: 0.0, style: "none".into(), color: [0, 0, 0, 255] },
            },
            border_radius: [LengthOrPercent::Px(0.0); 4],
            box_shadows: Vec::new(),
            transforms: Vec::new(),
            transform_origin: (LengthOrPercent::Percent(0.5), LengthOrPercent::Percent(0.5)),
            font_size: 16.0,
            font_weight: "400".into(),
            font_style: "normal".into(),
            font_family: "sans-serif".into(),
            line_height: 20.0,
            text_align: "left".into(),
            ellipsis: false,
            nowrap: false,
        }
    }
}

enum StyleSheetEntry {
    Source(StyleSheetInput),
    Bincode(BincodeStyleSheetInput),
}

/// Manages `float-pigment-css` stylesheets and resolves styles for `ShadowTree`.
pub struct StyleEngine {
    resource: StyleSheetResource,
    group: StyleSheetGroup,
    sheets: Vec<StyleSheetEntry>,
    feature_flags: SkylineFeatureFlags,
}

impl StyleEngine {
    pub fn new(feature_flags: SkylineFeatureFlags) -> Self {
        let mut engine = Self {
            resource: StyleSheetResource::new(),
            group: StyleSheetGroup::new(),
            sheets: Vec::new(),
            feature_flags,
        };
        engine.rebuild_group();
        engine
    }

    pub fn set_feature_flags(&mut self, flags: SkylineFeatureFlags) {
        if self.feature_flags != flags {
            self.feature_flags = flags;
            self.rebuild_group();
        }
    }

    pub fn feature_flags(&self) -> &SkylineFeatureFlags {
        &self.feature_flags
    }

    pub fn append_style_sheet(&mut self, sheet: StyleSheetInput) {
        self.sheets.push(StyleSheetEntry::Source(sheet));
        self.rebuild_group();
    }

    pub fn append_style_sheet_bincode(&mut self, sheet: BincodeStyleSheetInput) {
        self.sheets.push(StyleSheetEntry::Bincode(sheet));
        self.rebuild_group();
    }

    pub fn clear_style_sheets(&mut self) {
        self.sheets.clear();
        self.rebuild_group();
    }

    fn ua_stylesheet(&self) -> String {
        let default_display = if self.feature_flags.default_display_block {
            "display: block;"
        } else {
            "display: flex; flex-direction: column;"
        };
        let default_box_sizing = if self.feature_flags.default_content_box {
            "box-sizing: content-box;"
        } else {
            "box-sizing: border-box;"
        };
        format!(
            "page {{ {default_display} {default_box_sizing} width: 100%; min-height: 100%; }}\n\
             view {{ {default_display} {default_box_sizing} }}\n\
             scroll-view {{ {default_display} {default_box_sizing} overflow: hidden; }}\n\
             text {{ {default_box_sizing} }}\n\
             span {{ display: inline; }}\n\
             image {{ {default_box_sizing} display: block; overflow: hidden; }}\n\
             input {{ height: 32px; display: flex; flex-direction: row; align-items: center; overflow: hidden; {default_box_sizing} }}\n\
             textarea {{ width: 300px; height: 150px; display: block; overflow: hidden; {default_box_sizing} }}\n\
             list-view, grid-view, sticky-section, sticky-header {{ {default_display} {default_box_sizing} }}\n\
             canvas, video, map, web-view {{ width: 300px; height: 150px; display: block; overflow: hidden; {default_box_sizing} }}\n\
             tap-gesture-handler, double-tap-gesture-handler, long-press-gesture-handler, \
             pan-gesture-handler, horizontal-drag-gesture-handler, vertical-drag-gesture-handler, \
             scale-gesture-handler, force-press-gesture-handler {{ {default_display} {default_box_sizing} }}\n\
             .__wx_builtin_component_hidden__ {{ display: none !important; }}\n\
             .__wx_display_block__ {{ display: block; }}\n"
        )
    }

    fn rebuild_group(&mut self) {
        let mut resource = StyleSheetResource::new();
        let mut group = StyleSheetGroup::new();

        // WeUI and Skyline apps declare design tokens on `page` (`--weui-*`) and read
        // them with `var(...)`. float-pigment-css has no per-node custom-property
        // lookup in its Rust group API, so resolve page-level tokens up front.
        let mut css_vars: HashMap<String, String> = HashMap::new();
        for sheet in &self.sheets {
            if let StyleSheetEntry::Source(source_sheet) = sheet {
                crate::css_vars::collect_page_custom_properties(&source_sheet.content, &mut css_vars);
            }
        }

        // Always load Skyline UA defaults at index 0 in the global scope.
        resource.add_source(UA_SHEET_PATH, &self.ua_stylesheet());
        group.append_from_resource(&resource, UA_SHEET_PATH, None);

        for (index, sheet) in self.sheets.iter().enumerate() {
            match sheet {
                StyleSheetEntry::Source(sheet) => {
                    // Make each appended sheet path unique inside the resource so two sheets
                    // with identical source path in different scopes do not collide.
                    let key = if sheet.path.is_empty() {
                        format!("__sheet_{index}__")
                    } else {
                        format!("{index}:{}", sheet.path)
                    };
                    let scope = sheet.scope_id.and_then(NonZeroUsize::new);
                    let resolved_content = crate::css_vars::substitute_css_variables(&sheet.content, &css_vars);
                    // `float-pigment-css 0.10.5` treats `:host` in a `scope = None` (global) sheet
                    // as matching every node in the tree (e.g. WeUI's `:host { width: 100% }` in
                    // `app.wxss` stretches every inner element). Keep `:host` scoped to components only.
                    if scope.is_none() && resolved_content.contains(":host") {
                        let sanitized = resolved_content.replace(":host", ".__tiny_non_matching_global_host__");
                        resource.add_source(&key, &sanitized);
                    } else {
                        resource.add_source(&key, &resolved_content);
                    }
                    group.append_from_resource(&resource, &key, scope);
                }
                StyleSheetEntry::Bincode(sheet) => {
                    let key = if sheet.path.is_empty() {
                        format!("__bincode_sheet_{index}__")
                    } else {
                        format!("{index}:{}", sheet.path)
                    };
                    let scope = sheet.scope_id.and_then(NonZeroUsize::new);
                    resource.add_bincode(&key, sheet.bincode.clone());
                    group.append_from_resource(&resource, &key, scope);
                }
            }
        }

        self.resource = resource;
        self.group = group;
    }

    pub fn media_query_status(viewport: &SkylineViewport) -> MediaQueryStatus<f32> {
        MediaQueryStatus {
            is_screen: true,
            width: viewport.width.max(1.0),
            height: viewport.height.max(1.0),
            pixel_ratio: viewport.pixel_ratio.max(1.0),
            base_font_size: viewport.base_font_size.max(1.0),
            theme: if viewport.dark_mode {
                Theme::Dark
            } else {
                Theme::Light
            },
            env: EnvValues {
                safe_area_inset_left: viewport.safe_area_left,
                safe_area_inset_top: viewport.safe_area_top,
                safe_area_inset_right: viewport.safe_area_right,
                safe_area_inset_bottom: viewport.safe_area_bottom,
            },
        }
    }

    /// Resolve a node's `NodeProperties` given its ancestor query path, parent properties,
    /// inline styles, and Worklet animated styles.
    pub fn compute_node_properties(
        &self,
        ancestor_path: &[NodeQueryData],
        parent_properties: Option<&NodeProperties>,
        inline_styles: &[PropertyMeta],
        animated_styles: &[PropertyMeta],
        viewport: &SkylineViewport,
    ) -> NodeProperties {
        let mq = Self::media_query_status(viewport);
        let default_font_size = mq.base_font_size;
        let parent_font_size = match parent_properties {
            None => default_font_size,
            Some(parent) => parent
                .font_size_ref()
                .resolve_to_f32(&mq, default_font_size, true)
                .unwrap_or(default_font_size),
        };

        let mut extra = Vec::with_capacity(inline_styles.len() + animated_styles.len());
        extra.extend_from_slice(inline_styles);
        extra.extend_from_slice(animated_styles);

        let rules = self.group.query_matched_rules(ancestor_path, &mq);
        let current_font_size = rules.get_current_font_size(
            parent_font_size,
            parent_properties,
            &extra,
            &mq,
        );

        let mut props = NodeProperties::new(parent_properties);
        rules.merge_node_properties(&mut props, parent_properties, current_font_size, &extra);
        props
    }

    /// Same as `compute_node_properties`, also returning the matched style scope of
    /// `animation-name` for scoped `@keyframes` lookup.
    pub fn compute_node_properties_with_animation_scope(
        &self,
        ancestor_path: &[NodeQueryData],
        parent_properties: Option<&NodeProperties>,
        inline_styles: &[PropertyMeta],
        animated_styles: &[PropertyMeta],
        viewport: &SkylineViewport,
    ) -> (NodeProperties, Option<NonZeroUsize>) {
        let mq = Self::media_query_status(viewport);
        let default_font_size = mq.base_font_size;
        let parent_font_size = match parent_properties {
            None => default_font_size,
            Some(parent) => parent
                .font_size_ref()
                .resolve_to_f32(&mq, default_font_size, true)
                .unwrap_or(default_font_size),
        };

        let mut extra = Vec::with_capacity(inline_styles.len() + animated_styles.len());
        extra.extend_from_slice(inline_styles);
        extra.extend_from_slice(animated_styles);

        let rules = self.group.query_matched_rules(ancestor_path, &mq);
        let anim_scope = rules.animation_name_style_scope();
        let current_font_size = rules.get_current_font_size(
            parent_font_size,
            parent_properties,
            &extra,
            &mq,
        );

        let mut props = NodeProperties::new(parent_properties);
        rules.merge_node_properties(&mut props, parent_properties, current_font_size, &extra);
        (props, anim_scope)
    }

    /// Resolve `::before` or `::after` properties for a host element.
    /// Returns `None` when no rule with an explicit `content` value matches.
    pub fn compute_pseudo_element_properties(
        &self,
        host_ancestor_path: &[NodeQueryData],
        pseudo: PseudoElements,
        host_properties: &NodeProperties,
        viewport: &SkylineViewport,
    ) -> Option<(NodeProperties, Option<NonZeroUsize>)> {
        let last = host_ancestor_path.last()?;
        let mut pseudo_path = host_ancestor_path.to_vec();
        let mut leaf = last.clone();
        leaf.pseudo_element = Some(pseudo);
        *pseudo_path.last_mut().unwrap() = leaf;

        let mq = Self::media_query_status(viewport);
        let rules = self.group.query_matched_rules(&pseudo_path, &mq);
        let anim_scope = rules.animation_name_style_scope();
        let host_font_size = host_properties
            .font_size_ref()
            .resolve_to_f32(&mq, mq.base_font_size, true)
            .unwrap_or(mq.base_font_size);
        let current_font_size =
            rules.get_current_font_size(host_font_size, Some(host_properties), &[], &mq);

        let mut props = NodeProperties::new(Some(host_properties));
        rules.merge_node_properties(&mut props, Some(host_properties), current_font_size, &[]);
        match props.content_ref() {
            Content::Str(_) | Content::Url(_) => Some((props, anim_scope)),
            Content::None | Content::Normal => None,
        }
    }

    /// Look up a `@keyframes` definition by name and optional style scope.
    pub fn search_keyframes(
        &self,
        style_scope: Option<NonZeroUsize>,
        name: &str,
        viewport: &SkylineViewport,
    ) -> Option<Rc<KeyFrames>> {
        let mq = Self::media_query_status(viewport);
        self.group
            .search_keyframes(style_scope, name, &mq)
            .or_else(|| self.group.search_keyframes(None, name, &mq))
    }
}

/// Parse inline CSS declarations into `float-pigment-css` `PropertyMeta` list.
pub fn parse_style_declarations(css_text: &str) -> Vec<PropertyMeta> {
    if css_text.trim().is_empty() {
        return Vec::new();
    }
    let (props, _warnings) = parse_inline_style(css_text, StyleParsingDebugMode::None);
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

#[allow(unused_imports)]
pub use float_pigment_css::typing::{
    AlignContent as FpAlignContent, AlignItems as FpAlignItems, AlignSelf as FpAlignSelf,
    BoxSizing as FpBoxSizing, Direction as FpDirection, Display as FpDisplay,
    FlexDirection as FpFlexDirection, FlexWrap as FpFlexWrap, JustifyContent as FpJustifyContent,
    Overflow as FpOverflow, Position as FpPosition, TextAlign as FpTextAlign,
    WritingMode as FpWritingMode,
};
