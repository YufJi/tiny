//! CSS style engine built on WeChat's `float-pigment-css` (Layer 1).
//!
//! Depends only on Layer 0 (`geometry`, `ops`) and `float-pigment-css`.

pub mod animation_spec;
pub mod bincode;
pub mod computed;
pub mod css_vars;
pub mod resolve;

use std::collections::{HashMap, HashSet};
use std::num::NonZeroUsize;
use std::rc::Rc;

use float_pigment_css::property::NodeProperties;
use float_pigment_css::query::{
    EnvValues, MediaQueryStatus, StyleNode, StyleNodeAttributeCaseSensitivity, StyleNodeClass,
};
use float_pigment_css::sheet::{KeyFrames, PropertyMeta, PseudoElements, Theme};
use float_pigment_css::typing::{
    Content, Display, Overflow, PointerEvents, Position, Visibility,
};
use float_pigment_css::{StyleSheetGroup, StyleSheetResource};

pub use animation_spec::{timing_curve_from_css, ResolvedAnimationSpec};
pub use bincode::{
    compile_stylesheet_bincode, validate_stylesheet_bincode, BincodeStyleSheetInput,
    CompiledBincodeStyleSheet,
};
pub use computed::{display_name, format_computed_style, format_rgba};
pub use crate::geometry::{LengthOrPercent, ResolvedTransformOp};
pub use resolve::{
    eval_calc_expr, parse_backdrop_blur_sigma, parse_css_color, parse_style_declarations,
    resolve_angle_deg, resolve_color, resolve_length_expr, resolve_length_or_percent,
    resolve_length_px, resolve_number, resolve_transforms, resolve_visual_style,
};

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
    pub line_clamp: u32,
    pub text_decoration: u8,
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
            line_clamp: 0,
            text_decoration: 0,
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
    attr_selector_names: HashSet<String>,
    has_bincode_sheets: bool,
}

impl StyleEngine {
    pub fn new(feature_flags: SkylineFeatureFlags) -> Self {
        let mut engine = Self {
            resource: StyleSheetResource::new(),
            group: StyleSheetGroup::new(),
            sheets: Vec::new(),
            feature_flags,
            attr_selector_names: HashSet::new(),
            has_bincode_sheets: false,
        };
        engine.rebuild_group();
        engine
    }

    /// Returns `true` if any loaded stylesheet may contain a CSS attribute selector
    /// referencing `name` (e.g. `[disabled]` or `[data-active="1"]`).
    pub fn has_attribute_selector(&self, name: &str) -> bool {
        if self.attr_selector_names.contains(name) {
            return true;
        }
        if name.bytes().any(|b| b.is_ascii_uppercase())
            && self.attr_selector_names.contains(&name.to_ascii_lowercase())
        {
            return true;
        }
        if self.has_bincode_sheets && !name.is_empty() {
            let needle = name.as_bytes();
            for sheet in &self.sheets {
                if let StyleSheetEntry::Bincode(bin) = sheet {
                    if bin.bincode.windows(needle.len()).any(|w| w == needle) {
                        return true;
                    }
                }
            }
        }
        false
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
                css_vars::collect_page_custom_properties(&source_sheet.content, &mut css_vars);
            }
        }

        // Always load Skyline UA defaults at index 0 in the global scope.
        resource.add_source(UA_SHEET_PATH, &self.ua_stylesheet());
        group.append_from_resource(&resource, UA_SHEET_PATH, None);

        let mut attr_selector_names = HashSet::new();
        let mut has_bincode_sheets = false;

        for (index, sheet) in self.sheets.iter().enumerate() {
            match sheet {
                StyleSheetEntry::Source(sheet) => {
                    extract_css_attribute_selectors(&sheet.content, &mut attr_selector_names);
                    // Make each appended sheet path unique inside the resource so two sheets
                    // with identical source path in different scopes do not collide.
                    let key = if sheet.path.is_empty() {
                        format!("__sheet_{index}__")
                    } else {
                        format!("{index}:{}", sheet.path)
                    };
                    let scope = sheet.scope_id.and_then(NonZeroUsize::new);
                    let resolved_content = css_vars::substitute_css_variables(&sheet.content, &css_vars);
                    let normalized = bincode::normalize_skyline_css(&resolved_content);
                    // `float-pigment-css 0.10.5` treats `:host` in a `scope = None` (global) sheet
                    // as matching every node in the tree (e.g. WeUI's `:host { width: 100% }` in
                    // `app.wxss` stretches every inner element). Keep `:host` scoped to components only.
                    if scope.is_none() {
                        let sanitized = bincode::sanitize_global_host_selector(normalized.as_ref());
                        resource.add_source(&key, sanitized.as_ref());
                    } else {
                        resource.add_source(&key, normalized.as_ref());
                    }
                    group.append_from_resource(&resource, &key, scope);
                }
                StyleSheetEntry::Bincode(sheet) => {
                    has_bincode_sheets = true;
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
        self.attr_selector_names = attr_selector_names;
        self.has_bincode_sheets = has_bincode_sheets;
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
        self.compute_node_properties_with_animation_scope(
            ancestor_path,
            parent_properties,
            inline_styles,
            animated_styles,
            viewport,
        )
        .0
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

/// Extract attribute names referenced by CSS attribute selectors (e.g. `[disabled]`,
/// `[data-state="active"]`) while skipping comments and quoted strings.
fn extract_css_attribute_selectors(source: &str, out: &mut HashSet<String>) {
    let bytes = source.as_bytes();
    let len = bytes.len();
    let mut i = 0;
    while i < len {
        match bytes[i] {
            b'/' if i + 1 < len && bytes[i + 1] == b'*' => {
                i += 2;
                while i + 1 < len && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                    i += 1;
                }
                i = (i + 2).min(len);
            }
            b'"' | b'\'' => {
                let quote = bytes[i];
                i += 1;
                while i < len {
                    if bytes[i] == b'\\' {
                        i = (i + 2).min(len);
                    } else if bytes[i] == quote {
                        i += 1;
                        break;
                    } else {
                        i += 1;
                    }
                }
            }
            b'[' => {
                i += 1;
                while i < len && bytes[i].is_ascii_whitespace() {
                    i += 1;
                }
                let start = i;
                while i < len
                    && (bytes[i].is_ascii_alphanumeric() || matches!(bytes[i], b'-' | b'_'))
                {
                    i += 1;
                }
                if i > start {
                    if let Ok(ident) = std::str::from_utf8(&bytes[start..i]) {
                        out.insert(ident.to_owned());
                        if ident.bytes().any(|b| b.is_ascii_uppercase()) {
                            out.insert(ident.to_ascii_lowercase());
                        }
                    }
                }
            }
            _ => i += 1,
        }
    }
}

