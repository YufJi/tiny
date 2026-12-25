//! Shared Rust Skyline rendering core for Tiny.
//!
//! Powered by WeChat's `float-pigment-css` + `float-pigment-layout` + `float-pigment-forest`,
//! implementing the composed `ShadowTree` -> `StyleEngine` (`.fpcssb` bincode + source) ->
//! `Layout` -> binary `RenderOp` v1 / `HitTest` pipeline shared across mobile and desktop hosts.

pub mod animation;
pub mod bincode_css;
pub mod css_vars;
pub mod hit_test;
pub mod layout;
pub mod ops;
pub mod render_commit;
pub mod render_op;
pub mod style;
pub mod tree;
pub mod worklet;

pub use animation::{
    apply_matrix, compute_element_transform_matrix, invert_matrix, mul_matrix, resolve_radii,
    sample_keyframe_animation, AnimatedFrameSample, ResolvedAnimationSpec, TimingCurve,
};
pub use bincode_css::{
    compile_stylesheet_bincode, validate_stylesheet_bincode, BincodeStyleSheetInput,
    CompiledBincodeStyleSheet,
};
pub use layout::{compute_image_rects, ComputedLayoutRect};
pub use render_op::{
    BorderEdgeOp, BorderLineStyle, BoxShadowOp, GradientStopOp, GridLayoutKind, ImageResizeMode,
    NodeId, PointerEventsMode, RenderNodeKind, RenderOp, RenderOpCode, RenderOpDecodeError,
    RenderOpDecoder, RenderOpEncoder, RichTextRunOp, TextAlignKind, TextFontStyle, INVALID_NODE_ID,
    RENDER_OP_HEADER_BYTES, RENDER_OP_MAGIC, RENDER_OP_VERSION,
};
pub use ops::{
    GestureTarget, HitTestResult, InspectSkylineNode, NodeRect, ScrollChangeEvent,
    SkylineFeatureFlags, SkylineOp, SkylineViewport, StyleSheetInput, TextMeasureRequest,
    TextMeasureResult,
};
pub use style::{GradientStop, PaintBorderSide, PaintBorders, PaintFill};
pub use tree::{SkylinePage, TextMeasurer};
pub use worklet::{
    MapperId, SharedValueId, WorkletAnimationSpec, WorkletEventBinding, WorkletJsEvalFn,
    WorkletRuntime, WorkletStyleMapper,
};

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn viewport_375() -> SkylineViewport {
        SkylineViewport {
            width: 375.0,
            height: 667.0,
            pixel_ratio: 2.0,
            ..Default::default()
        }
    }

    #[test]
    fn skyline_default_flex_column_and_rpx_layout() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.append_style_sheet(StyleSheetInput {
            path: "pages/index/index.wxss".into(),
            content: r#"
                .container { padding: 20rpx; gap: 20rpx; background-color: #ffffff; }
                .row { flex-direction: row; gap: 20rpx; }
                .box { width: 200rpx; height: 100rpx; background-color: #07c160; border-radius: 16rpx; }
            "#
            .into(),
            scope_id: Some(1),
        });

        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetStyleScope { id: "root".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "c".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyleScope { id: "c".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::AddClass { id: "c".into(), value: "container".into(), scope: Some(1) },
            SkylineOp::CreateElement { id: "r".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyleScope { id: "r".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::AddClass { id: "r".into(), value: "row".into(), scope: Some(1) },
            SkylineOp::CreateElement { id: "b1".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyleScope { id: "b1".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::AddClass { id: "b1".into(), value: "box".into(), scope: Some(1) },
            SkylineOp::CreateElement { id: "b2".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyleScope { id: "b2".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::AddClass { id: "b2".into(), value: "box".into(), scope: Some(1) },
            SkylineOp::AppendChild { parent: "r".into(), child: "b1".into() },
            SkylineOp::AppendChild { parent: "r".into(), child: "b2".into() },
            SkylineOp::AppendChild { parent: "c".into(), child: "r".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "c".into() },
        ]);

        let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
        let rects = page.measure(&["b1".into(), "b2".into()]);
        let b1 = &rects["b1"];
        let b2 = &rects["b2"];

        // On 375px viewport, 200rpx = 100px, 100rpx = 50px, 20rpx = 10px.
        assert!((b1.left - 10.0).abs() < 0.5, "b1.left={}", b1.left);
        assert!((b1.top - 10.0).abs() < 0.5, "b1.top={}", b1.top);
        assert!((b1.width - 100.0).abs() < 0.5, "b1.width={}", b1.width);
        assert!((b1.height - 50.0).abs() < 0.5, "b1.height={}", b1.height);
        // Row layout: b2 sits to the right of b1 with 10px gap -> left = 10 + 100 + 10 = 120.
        assert!((b2.left - 120.0).abs() < 0.5, "b2.left={}", b2.left);
        assert!((b2.top - 10.0).abs() < 0.5, "b2.top={}", b2.top);
        let b1_id = page.numeric_id("b1").unwrap();
        assert!(ops.iter().any(|op| matches!(op, RenderOp::SetBackgroundColor { node_id, color } if *node_id == b1_id && *color == [7, 193, 96, 255])));

        // Hit-test inside b2 returns b2.
        let hit = page.hit_test(140.0, 25.0).expect("hit b2");
        assert_eq!(hit.target_id, "b2");
        assert_eq!(hit.path[0], "b2");
        assert_eq!(hit.path.last().map(String::as_str), Some("root"));
    }

    #[test]
    fn style_scope_isolation_prevents_component_leak() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        // Scope 1 = page, Scope 2 = isolated component.
        page.append_style_sheet(StyleSheetInput {
            path: "pages/index/index.wxss".into(),
            content: ".card { width: 100px; height: 40px; background-color: #ff0000; }".into(),
            scope_id: Some(1),
        });
        page.append_style_sheet(StyleSheetInput {
            path: "components/chip/chip.wxss".into(),
            content: ".card { width: 200px; height: 80px; background-color: #0000ff; }".into(),
            scope_id: Some(2),
        });

        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetStyleScope { id: "root".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "page_card".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyleScope { id: "page_card".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::AddClass { id: "page_card".into(), value: "card".into(), scope: Some(1) },
            SkylineOp::CreateElement { id: "comp_card".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyleScope { id: "comp_card".into(), style_scope: 2, extra_style_scope: None, host_style_scope: None },
            SkylineOp::AddClass { id: "comp_card".into(), value: "card".into(), scope: Some(2) },
            SkylineOp::AppendChild { parent: "root".into(), child: "page_card".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "comp_card".into() },
        ]);

        let rects = page.measure(&["page_card".into(), "comp_card".into()]);
        assert!((rects["page_card"].width - 100.0).abs() < 0.5);
        assert!((rects["comp_card"].width - 200.0).abs() < 0.5);
        let cs_page = page.get_computed_style("page_card", &["background-color".into()]);
        let cs_comp = page.get_computed_style("comp_card", &["background-color".into()]);
        assert_eq!(cs_page.get("background-color").map(String::as_str), Some("rgb(255, 0, 0)"));
        assert_eq!(cs_comp.get("background-color").map(String::as_str), Some("rgb(0, 0, 255)"));
    }

    #[test]
    fn animated_style_overrides_inline_and_hover_toggles_cleanly() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.append_style_sheet(StyleSheetInput {
            path: "p.wxss".into(),
            content: ".btn { width: 100px; height: 40px; background-color: #111111; } .btn-hover { background-color: #00ff00; }".into(),
            scope_id: Some(1),
        });
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "btn".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyleScope { id: "btn".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::AddClass { id: "btn".into(), value: "btn".into(), scope: Some(1) },
            SkylineOp::SetAttribute { id: "btn".into(), name: "hover-class".into(), value: json!("btn-hover") },
            SkylineOp::SetStyle { id: "btn".into(), value: "opacity: 0.8;".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "btn".into() },
        ]);

        // Hover active changes background-color to green.
        assert!(page.set_hover_active("btn", true));
        let cs = page.get_computed_style("btn", &["background-color".into(), "opacity".into()]);
        assert_eq!(cs["background-color"], "rgb(0, 255, 0)");
        assert_eq!(cs["opacity"], "0.8");

        // Worklet animated style overrides inline opacity & width without clobbering inline style.
        page.apply_ops(&[SkylineOp::SetAnimatedStyle {
            id: "btn".into(),
            value: "opacity: 0.25; width: 160px;".into(),
        }]);
        let cs2 = page.get_computed_style("btn", &["opacity".into(), "width".into()]);
        assert_eq!(cs2["opacity"], "0.25");
        assert_eq!(cs2["width"], "160px");

        // Clearing animated style restores inline opacity and stylesheet width.
        page.apply_ops(&[SkylineOp::ClearAnimatedStyle {
            id: "btn".into(),
            properties: vec![],
        }]);
        let cs3 = page.get_computed_style("btn", &["opacity".into(), "width".into()]);
        assert_eq!(cs3["opacity"], "0.8");
        assert_eq!(cs3["width"], "100px");
    }

    #[test]
    fn hit_test_respects_z_index_clip_and_pointer_events() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "back".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "back".into(), value: "position: absolute; left: 0; top: 0; width: 120px; height: 120px; z-index: 10; background-color: #ff0000;".into() },
            SkylineOp::CreateElement { id: "front".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "front".into(), value: "position: absolute; left: 0; top: 0; width: 120px; height: 120px; z-index: 1; background-color: #00ff00;".into() },
            SkylineOp::CreateElement { id: "ghost".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "ghost".into(), value: "position: absolute; left: 0; top: 0; width: 120px; height: 120px; z-index: 20; pointer-events: none;".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "back".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "front".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "ghost".into() },
        ]);

        // ghost has highest z-index (20) but pointer-events: none, so back (z-index: 10) wins over front (z-index: 1).
        let hit = page.hit_test(50.0, 50.0).expect("hit back");
        assert_eq!(hit.target_id, "back");
    }

    #[test]
    fn text_inside_view_measures_and_hits_parent_view() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "label".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "label".into(), value: "padding: 10px; font-size: 20px; color: #222222;".into() },
            SkylineOp::SetDataset { id: "label".into(), name: "action".into(), value: json!("inc") },
            SkylineOp::CreateText { id: "t1".into(), text: "Hello Skyline".into() },
            SkylineOp::AppendChild { parent: "label".into(), child: "t1".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "label".into() },
        ]);

        let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
        let rects = page.measure(&["label".into(), "t1".into()]);
        assert!(rects["t1"].width > 40.0, "text width={}", rects["t1"].width);
        assert!(rects["t1"].height >= 20.0, "text height={}", rects["t1"].height);
        assert!(rects["label"].height >= rects["t1"].height + 20.0);
        assert!(ops.iter().any(|op| matches!(op, RenderOp::SetTextContent { text, .. } if text == "Hello Skyline")));

        // Hitting on the text resolves to the enclosing <view> with its dataset!
        let hit = page.hit_test(20.0, 20.0).expect("hit label");
        assert_eq!(hit.target_id, "label");
        assert_eq!(hit.dataset.get("action"), Some(&json!("inc")));
    }

    #[test]
    fn default_display_block_flag_changes_view_display() {
        let mut page = SkylinePage::new(
            viewport_375(),
            SkylineFeatureFlags {
                default_display_block: true,
                default_content_box: true,
                ..Default::default()
            },
        );
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "v".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::AppendChild { parent: "root".into(), child: "v".into() },
        ]);

        let cs = page.get_computed_style("v", &["display".into(), "box-sizing".into()]);
        assert_eq!(cs["display"], "block");
        assert_eq!(cs["box-sizing"], "content-box");
    }

    #[test]
    fn rich_text_with_nested_span_decode_and_max_lines() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.append_style_sheet(StyleSheetInput {
            path: "pages/rich/rich.wxss".into(),
            content: ".hl { color: #ff0000; font-weight: 700; }".into(),
            scope_id: None,
        });
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "txt".into(), tag: "text".into(), styling_name: Some("text".into()) },
            SkylineOp::SetAttribute { id: "txt".into(), name: "decode".into(), value: json!(true) },
            SkylineOp::SetAttribute { id: "txt".into(), name: "max-lines".into(), value: json!(2) },
            SkylineOp::SetStyle { id: "txt".into(), value: "font-size: 16px; color: #111111;".into() },
            SkylineOp::CreateText { id: "t1".into(), text: "Hello&nbsp;".into() },
            SkylineOp::CreateElement { id: "sp".into(), tag: "span".into(), styling_name: Some("span".into()) },
            SkylineOp::AddClass { id: "sp".into(), value: "hl".into(), scope: None },
            SkylineOp::CreateText { id: "t2".into(), text: "Skyline".into() },
            SkylineOp::AppendChild { parent: "sp".into(), child: "t2".into() },
            SkylineOp::AppendChild { parent: "txt".into(), child: "t1".into() },
            SkylineOp::AppendChild { parent: "txt".into(), child: "sp".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "txt".into() },
        ]);

        let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
        let rich = ops.iter().find_map(|op| match op {
            RenderOp::SetRichTextContent { runs, max_lines, .. } => Some((runs, *max_lines)),
            _ => None,
        });
        let (runs, max_lines) = rich.expect("SetRichTextContent op emitted");
        assert_eq!(max_lines, 2);
        assert_eq!(runs.len(), 2);
        assert_eq!(runs[0].text, "Hello\u{00A0}");
        assert_eq!(runs[1].text, "Skyline");
        assert_eq!(runs[1].color, [255, 0, 0, 255]);
        assert_eq!(runs[1].font_weight, 700);
    }

    #[test]
    fn image_width_fix_and_mode_rects() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "img".into(), tag: "image".into(), styling_name: Some("image".into()) },
            SkylineOp::SetAttribute { id: "img".into(), name: "src".into(), value: json!("assets/hero.png") },
            SkylineOp::SetAttribute { id: "img".into(), name: "mode".into(), value: json!("widthFix") },
            SkylineOp::SetStyle { id: "img".into(), value: "width: 200px;".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "img".into() },
        ]);

        // Natural 400x200 image in widthFix mode at width=200px -> height=100px!
        assert!(page.set_image_metrics("img", 400.0, 200.0));
        let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
        let rects = page.measure(&["img".into()]);
        assert!((rects["img"].width - 200.0).abs() < 0.5);
        assert!((rects["img"].height - 100.0).abs() < 0.5);
        assert!(ops.iter().any(|op| matches!(op, RenderOp::SetImageProps { src, mode, .. } if src == "assets/hero.png" && *mode == ImageResizeMode::WidthFix)));

        // Verify aspectFit and aspectFill geometry helper directly.
        let (_, fit_dst) = compute_image_rects("aspectFit", 100.0, 100.0, 200.0, 100.0);
        assert_eq!(fit_dst, [0.0, 25.0, 100.0, 50.0]);
        let (fill_src, fill_dst) = compute_image_rects("aspectFill", 100.0, 100.0, 200.0, 100.0);
        assert_eq!(fill_src, [50.0, 0.0, 100.0, 100.0]);
        assert_eq!(fill_dst, [0.0, 0.0, 100.0, 100.0]);
    }

    #[test]
    fn scroll_view_clips_scrolls_and_updates_hit_test() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "sv".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
            SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-y".into(), value: json!(true) },
            SkylineOp::SetStyle { id: "sv".into(), value: "width: 200px; height: 100px;".into() },
            SkylineOp::CreateElement { id: "i1".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetId { id: "i1".into(), value: "item-1".into() },
            SkylineOp::SetStyle { id: "i1".into(), value: "width: 200px; height: 80px; flex-shrink: 0;".into() },
            SkylineOp::CreateElement { id: "i2".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetId { id: "i2".into(), value: "item-2".into() },
            SkylineOp::SetStyle { id: "i2".into(), value: "width: 200px; height: 80px; flex-shrink: 0;".into() },
            SkylineOp::CreateElement { id: "i3".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetId { id: "i3".into(), value: "item-3".into() },
            SkylineOp::SetStyle { id: "i3".into(), value: "width: 200px; height: 80px; flex-shrink: 0;".into() },
            SkylineOp::AppendChild { parent: "sv".into(), child: "i1".into() },
            SkylineOp::AppendChild { parent: "sv".into(), child: "i2".into() },
            SkylineOp::AppendChild { parent: "sv".into(), child: "i3".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "sv".into() },
        ]);

        page.ensure_layout();
        // Initially (50, 40) hits i1.
        assert_eq!(page.hit_test(50.0, 40.0).unwrap().target_id, "i1");
        // Scroll down by 120px -> i2 (80..160) & i3 (160..240) enter viewport!
        let change = page.scroll_node_by("sv", 0.0, 120.0).expect("scroll changed");
        assert!((change.scroll_top - 120.0).abs() < 0.5);
        assert!((change.scroll_height - 240.0).abs() < 0.5);
        assert!(change.hit_lower);

        page.ensure_layout();
        // At (50, 60) in viewport, scrolled Y = 60 + 120 = 180 -> hits i3!
        assert_eq!(page.hit_test(50.0, 60.0).unwrap().target_id, "i3");
        assert_eq!(page.find_scrollable_at(50.0, 60.0, false, true).as_deref(), Some("sv"));
    }

    #[test]
    fn gesture_handler_chain_extracted_by_hit_test() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "pan".into(), tag: "pan-gesture-handler".into(), styling_name: Some("pan-gesture-handler".into()) },
            SkylineOp::SetAttribute { id: "pan".into(), name: "tag".into(), value: json!("outer-pan") },
            SkylineOp::SetAttribute { id: "pan".into(), name: "simultaneous-handlers".into(), value: json!(["inner-tap"]) },
            SkylineOp::CreateElement { id: "tap".into(), tag: "tap-gesture-handler".into(), styling_name: Some("tap-gesture-handler".into()) },
            SkylineOp::SetAttribute { id: "tap".into(), name: "tag".into(), value: json!("inner-tap") },
            SkylineOp::CreateElement { id: "box".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "box".into(), value: "width: 120px; height: 80px;".into() },
            SkylineOp::AppendChild { parent: "tap".into(), child: "box".into() },
            SkylineOp::AppendChild { parent: "pan".into(), child: "tap".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "pan".into() },
        ]);

        page.ensure_layout();
        let hit = page.hit_test(40.0, 40.0).expect("hit box");
        assert_eq!(hit.target_id, "box");
        assert_eq!(hit.gestures.len(), 2);
        assert_eq!(hit.gestures[0].kind, "tap");
        assert_eq!(hit.gestures[0].tag, "inner-tap");
        assert_eq!(hit.gestures[1].kind, "pan");
        assert_eq!(hit.gestures[1].tag, "outer-pan");
        assert_eq!(hit.gestures[1].simultaneous_handlers, vec!["inner-tap"]);
    }

    #[test]
    fn input_emits_draw_input_and_updates_value_and_focus() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "inp".into(), tag: "input".into(), styling_name: Some("input".into()) },
            SkylineOp::SetAttribute { id: "inp".into(), name: "placeholder".into(), value: json!("Type here") },
            SkylineOp::SetStyle { id: "inp".into(), value: "width: 240px; height: 40px;".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "inp".into() },
        ]);

        page.set_input_focused(Some("inp"));
        assert!(page.set_input_value("inp", "Hello Tiny"));
        let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
        let cmd = ops.iter().find_map(|op| match op {
            RenderOp::SetInputProps { value, placeholder, focused, .. } => {
                Some((value.clone(), placeholder.clone(), *focused))
            }
            _ => None,
        });
        assert_eq!(cmd, Some(("Hello Tiny".into(), "Type here".into(), true)));
    }

    #[test]
    fn grid_view_masonry_and_sticky_header_pin_on_scroll() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "sv".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
            SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-y".into(), value: json!(true) },
            SkylineOp::SetStyle { id: "sv".into(), value: "width: 300px; height: 150px;".into() },
            SkylineOp::CreateElement { id: "sec".into(), tag: "sticky-section".into(), styling_name: Some("sticky-section".into()) },
            SkylineOp::SetStyle { id: "sec".into(), value: "width: 300px; flex-shrink: 0;".into() },
            SkylineOp::CreateElement { id: "hdr".into(), tag: "sticky-header".into(), styling_name: Some("sticky-header".into()) },
            SkylineOp::SetStyle { id: "hdr".into(), value: "width: 300px; height: 30px; flex-shrink: 0;".into() },
            SkylineOp::CreateElement { id: "gv".into(), tag: "grid-view".into(), styling_name: Some("grid-view".into()) },
            SkylineOp::SetAttribute { id: "gv".into(), name: "type".into(), value: json!("masonry") },
            SkylineOp::SetAttribute { id: "gv".into(), name: "cross-axis-count".into(), value: json!(2) },
            SkylineOp::SetAttribute { id: "gv".into(), name: "cross-axis-gap".into(), value: json!(10) },
            SkylineOp::SetAttribute { id: "gv".into(), name: "main-axis-gap".into(), value: json!(10) },
            SkylineOp::SetStyle { id: "gv".into(), value: "width: 300px; flex-shrink: 0;".into() },
            SkylineOp::CreateElement { id: "g1".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "g1".into(), value: "height: 100px;".into() },
            SkylineOp::CreateElement { id: "g2".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "g2".into(), value: "height: 60px;".into() },
            SkylineOp::CreateElement { id: "g3".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "g3".into(), value: "height: 140px;".into() },
            SkylineOp::AppendChild { parent: "gv".into(), child: "g1".into() },
            SkylineOp::AppendChild { parent: "gv".into(), child: "g2".into() },
            SkylineOp::AppendChild { parent: "gv".into(), child: "g3".into() },
            SkylineOp::AppendChild { parent: "sec".into(), child: "hdr".into() },
            SkylineOp::AppendChild { parent: "sec".into(), child: "gv".into() },
            SkylineOp::AppendChild { parent: "sv".into(), child: "sec".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "sv".into() },
        ]);

        page.ensure_layout();
        // Masonry puts g3 under the shorter column (g2 at col 1, x = 155, y = 30 + 60 + 10 = 100)!
        let r = page.measure(&["g2".into(), "g3".into(), "hdr".into()]);
        assert!((r["g3"].left - r["g2"].left).abs() < 1.0, "g3 left={} g2 left={}", r["g3"].left, r["g2"].left);
        assert!((r["g3"].top - 100.0).abs() < 1.0, "g3 top={}", r["g3"].top);

        // Scroll down 50px -> sticky-header pins to y = 50px!
        let _ = page.scroll_node_by("sv", 0.0, 50.0);
        page.ensure_layout();
        let r2 = page.measure(&["hdr".into()]);
        assert!((r2["hdr"].top - 50.0).abs() < 1.0, "sticky hdr top={}", r2["hdr"].top);
    }

    #[test]
    fn global_host_selector_does_not_stretch_inner_elements() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.append_style_sheet(StyleSheetInput {
            path: "app.wxss".into(),
            content: ":host { width: 100%; } .knob { width: 28px; height: 28px; }".into(),
            scope_id: None,
        });
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "k".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::AddClass { id: "k".into(), value: "knob".into(), scope: None },
            SkylineOp::AppendChild { parent: "root".into(), child: "k".into() },
        ]);
        page.ensure_layout();
        let r = page.measure(&["k".into()]);
        assert!((r["k"].width - 28.0).abs() < 0.5, "knob width={}", r["k"].width);
    }
    #[test]
    fn scroll_view_children_do_not_shrink_and_refresher_slot_is_hidden() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.append_style_sheet(StyleSheetInput {
            path: "app.wxss".into(),
            content: ".sv { display: flex; flex-direction: column; width: 200px; height: 100px; } .item { width: 200px; height: 80px; }".into(),
            scope_id: None,
        });
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "sv".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
            SkylineOp::AddClass { id: "sv".into(), value: "sv".into(), scope: None },
            SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-y".into(), value: json!(true) },
            SkylineOp::CreateElement { id: "slot".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetAttribute { id: "slot".into(), name: "slot".into(), value: json!("refresher") },
            SkylineOp::SetStyle { id: "slot".into(), value: "width: 200px; height: 80px;".into() },
            SkylineOp::CreateElement { id: "a".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::AddClass { id: "a".into(), value: "item".into(), scope: None },
            SkylineOp::CreateElement { id: "b".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::AddClass { id: "b".into(), value: "item".into(), scope: None },
            SkylineOp::AppendChild { parent: "sv".into(), child: "slot".into() },
            SkylineOp::AppendChild { parent: "sv".into(), child: "a".into() },
            SkylineOp::AppendChild { parent: "sv".into(), child: "b".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "sv".into() },
        ]);
        page.ensure_layout();
        let r = page.measure(&["a".into(), "b".into(), "slot".into()]);
        assert!((r["a"].height - 80.0).abs() < 0.5, "child a height={}", r["a"].height);
        assert!((r["b"].height - 80.0).abs() < 0.5, "child b height={}", r["b"].height);
        assert!(r["slot"].height < 0.5, "refresher slot height={}", r["slot"].height);
    }

    #[test]
    fn scroll_view_commit_emits_scroll_props_and_children() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.append_style_sheet(StyleSheetInput {
            path: "app.wxss".into(),
            content: ".sv { display: flex; flex-direction: column; width: 200px; height: 100px; } .item { width: 200px; height: 80px; background-color: #eef; }".into(),
            scope_id: None,
        });
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "sv".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
            SkylineOp::AddClass { id: "sv".into(), value: "sv".into(), scope: None },
            SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-y".into(), value: json!(true) },
            SkylineOp::CreateElement { id: "a".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::AddClass { id: "a".into(), value: "item".into(), scope: None },
            SkylineOp::CreateElement { id: "b".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::AddClass { id: "b".into(), value: "item".into(), scope: None },
            SkylineOp::AppendChild { parent: "sv".into(), child: "a".into() },
            SkylineOp::AppendChild { parent: "sv".into(), child: "b".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "sv".into() },
        ]);
        page.ensure_layout();
        let _ = page.scroll_node_by("sv", 0.0, 30.0);
        let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
        let sv_id = page.numeric_id("sv").unwrap();
        assert!(ops.iter().any(|op| matches!(
            op,
            RenderOp::SetScrollProps { node_id, scroll_x: false, scroll_y: true, scroll_top, .. }
            if *node_id == sv_id && (*scroll_top - 30.0).abs() < 0.5
        )));
    }

    #[test]
    fn css_variables_resolve_in_skyline_styles() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.append_style_sheet(StyleSheetInput {
            path: "weui.wxss".into(),
            content: "page { --brand: #1aad19; } .btn { width: 120px; height: 42px; background-color: var(--brand); }".into(),
            scope_id: None,
        });
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "btn".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::AddClass { id: "btn".into(), value: "btn".into(), scope: None },
            SkylineOp::AppendChild { parent: "root".into(), child: "btn".into() },
        ]);
        let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
        let btn_id = page.numeric_id("btn").unwrap();
        assert!(ops.iter().any(|op| matches!(op, RenderOp::SetBackgroundColor { node_id, color } if *node_id == btn_id && *color == [26, 173, 25, 255])));
    }

    #[test]
    fn bincode_stylesheet_matches_source_layout_and_paint() {
        let css = r#"
            .box { width: 200rpx; height: 100rpx; background-color: #07c160; border-radius: 16rpx; }
        "#;
        let compiled = compile_stylesheet_bincode("pages/demo/index.wxss", css, false);
        assert!(compiled.warnings.is_empty());

        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.append_style_sheet_bincode(BincodeStyleSheetInput {
            path: "pages/demo/index.wxss".into(),
            bincode: compiled.bincode,
            scope_id: Some(1),
        });
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetStyleScope { id: "root".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "b".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyleScope { id: "b".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
            SkylineOp::AddClass { id: "b".into(), value: "box".into(), scope: Some(1) },
            SkylineOp::AppendChild { parent: "root".into(), child: "b".into() },
        ]);
        let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
        let rects = page.measure(&["b".into()]);
        assert!((rects["b"].width - 100.0).abs() < 0.5);
        assert!((rects["b"].height - 50.0).abs() < 0.5);
        let b_id = page.numeric_id("b").unwrap();
        assert!(ops.iter().any(|op| matches!(op, RenderOp::SetBackgroundColor { node_id, color } if *node_id == b_id && *color == [7, 193, 96, 255])));
    }

    #[test]
    fn pseudo_before_loading_spinner_and_keyframes_tick() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.append_style_sheet(StyleSheetInput {
            path: "button.wxss".into(),
            content: r#"
                @keyframes wx-btn-spin {
                    0% { transform: rotate(0deg); }
                    100% { transform: rotate(360deg); }
                }
                button { display: flex; flex-direction: row; align-items: center; width: 200px; height: 46px; }
                button.wx-button-loading::before {
                    content: "";
                    width: 18px;
                    height: 18px;
                    margin-right: 6px;
                    background-image: url("data:image/svg+xml;utf8,<svg/>");
                    animation: wx-btn-spin 1s steps(12, end) infinite;
                }
            "#
            .into(),
            scope_id: None,
        });
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "btn".into(), tag: "button".into(), styling_name: Some("button".into()) },
            SkylineOp::AddClass { id: "btn".into(), value: "wx-button-loading".into(), scope: None },
            SkylineOp::AppendChild { parent: "root".into(), child: "btn".into() },
        ]);

        let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode");
        let pseudo_id = page.numeric_id("btn::__before__").expect("pseudo ::before created");
        assert!(ops.iter().any(|op| matches!(op, RenderOp::SetBackgroundImage { node_id, url } if *node_id == pseudo_id && url.starts_with("data:image/svg+xml"))));

        page.ensure_layout();
        let (tick0, running0) = page.tick_animations(0);
        assert!(running0 && tick0.is_some());
        let (tick1, running1) = page.tick_animations(250_000);
        assert!(running1);
        let tick_ops = RenderOpDecoder::decode_all(&tick1.expect("tick ops")).expect("decode tick");
        assert!(tick_ops.iter().any(|op| matches!(op, RenderOp::SetTransform { node_id, matrix } if *node_id == pseudo_id && (matrix[1] - 1.0).abs() < 0.05)));

        // Removing loading class destroys the ::before node and emits DisposeNode.
        page.apply_ops(&[SkylineOp::RemoveClass {
            id: "btn".into(),
            value: "wx-button-loading".into(),
            scope: None,
        }]);
        let diff_ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode diff");
        assert!(diff_ops.iter().any(|op| matches!(op, RenderOp::DisposeNode { node_id } if *node_id == pseudo_id)));
    }

    #[test]
    fn incremental_commit_only_emits_changed_ops() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "box".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "box".into(), value: "width: 100px; height: 50px; background-color: #112233;".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "box".into() },
        ]);
        let first = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("first");
        assert!(first.iter().any(|op| matches!(op, RenderOp::CreateNode { .. })));

        // Second commit with no mutations emits empty byte slice (0 ops).
        page.ensure_layout();
        assert!(page.commit_render_ops().is_empty());

        // Mutate only background-color: no CreateNode re-emitted.
        page.apply_ops(&[SkylineOp::SetStyle {
            id: "box".into(),
            value: "width: 100px; height: 50px; background-color: #07c160;".into(),
        }]);
        let second = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("second");
        assert!(!second.iter().any(|op| matches!(op, RenderOp::CreateNode { .. })));
        let box_id = page.numeric_id("box").unwrap();
        assert!(second.iter().any(|op| matches!(op, RenderOp::SetBackgroundColor { node_id, color } if *node_id == box_id && *color == [7, 193, 96, 255])));
    }

    #[test]
    fn calculate_layout_for_dart_invokes_unified_text_measurer() {
        let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
        page.apply_ops(&[
            SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
            SkylineOp::SetRoot { id: "root".into() },
            SkylineOp::CreateElement { id: "card".into(), tag: "view".into(), styling_name: Some("view".into()) },
            SkylineOp::SetStyle { id: "card".into(), value: "width: 120px; padding: 10px;".into() },
            SkylineOp::CreateText { id: "t".into(), text: "Hello Unified Dart Paragraph".into() },
            SkylineOp::AppendChild { parent: "card".into(), child: "t".into() },
            SkylineOp::AppendChild { parent: "root".into(), child: "card".into() },
        ]);
        let _ = page.commit_render_ops();
        let t_id = page.numeric_id("t").unwrap();
        let rects = page.calculate_layout_for_dart(375.0, -1.0, move |nid, max_w, _max_h| {
            if nid == t_id {
                let w = max_w.unwrap_or(200.0).min(100.0);
                (w, 48.0)
            } else {
                (0.0, 0.0)
            }
        });
        let card_id = page.numeric_id("card").unwrap();
        let card_rect = rects.iter().find(|r| r.node_id == card_id).expect("card rect");
        // padding 10 top + 48 text + 10 bottom = 68px!
        assert!((card_rect.height - 68.0).abs() < 0.5, "card height={}", card_rect.height);
    }
}
