//! End-to-end integration tests for `tiny-skyline-core`.

use tiny_skyline_core::*;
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
fn scroll_view_children_do_not_shrink_and_refresher_slot_is_out_of_flow() {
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
        SkylineOp::SetAttribute { id: "sv".into(), name: "refresher-enabled".into(), value: json!(true) },
        SkylineOp::SetAttribute { id: "sv".into(), name: "refresher-threshold".into(), value: json!(80) },
        SkylineOp::SetAttribute { id: "sv".into(), name: "refresher-default-style".into(), value: json!("none") },
        SkylineOp::SetAttribute { id: "sv".into(), name: "refresher-background".into(), value: json!("lightgreen") },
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
    let r = page.measure(&["sv".into(), "a".into(), "b".into(), "slot".into()]);
    assert!((r["a"].top - 0.0).abs() < 0.5, "child a top={}", r["a"].top);
    assert!((r["a"].height - 80.0).abs() < 0.5, "child a height={}", r["a"].height);
    assert!((r["b"].top - 80.0).abs() < 0.5, "child b top={}", r["b"].top);
    assert!((r["b"].height - 80.0).abs() < 0.5, "child b height={}", r["b"].height);
    assert!((r["sv"].scroll_height - 160.0).abs() < 0.5, "scroll_height={}", r["sv"].scroll_height);
    assert!((r["slot"].height - 80.0).abs() < 0.5, "refresher slot keeps real height={}", r["slot"].height);

    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
    let sv_id = page.numeric_id("sv").unwrap();
    let slot_id = page.numeric_id("slot").unwrap();
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetScrollProps {
            node_id,
            refresher_enabled: true,
            refresher_default_style: RefresherDefaultStyle::None,
            refresher_background: [144, 238, 144, 255],
            refresher_threshold,
            refresher_slot_node_id,
            ..
        } if *node_id == sv_id
            && (*refresher_threshold - 80.0).abs() < 0.5
            && *refresher_slot_node_id == slot_id
    )));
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

#[test]
fn ensure_layout_after_dart_layout_never_reinvokes_dart_measure_callback() {
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::Arc;

    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "page.wxss".into(),
        content: ".btn { width: 120px; padding: 12px; background: #07c160; } .btn-hover { opacity: 0.7; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "btn".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "btn".into(), value: "btn".into(), scope: None },
        SkylineOp::SetAttribute { id: "btn".into(), name: "hover-class".into(), value: serde_json::json!("btn-hover") },
        SkylineOp::CreateElement { id: "lbl".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::CreateText { id: "t".into(), text: "Tap +1".into() },
        SkylineOp::AppendChild { parent: "lbl".into(), child: "t".into() },
        SkylineOp::AppendChild { parent: "btn".into(), child: "lbl".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "btn".into() },
    ]);
    let _ = page.commit_render_ops();

    let in_dart_layout = Arc::new(AtomicBool::new(true));
    let dart_measure_calls = Arc::new(AtomicUsize::new(0));
    let guard = Arc::clone(&in_dart_layout);
    let calls = Arc::clone(&dart_measure_calls);

    let rects = page.calculate_layout_for_dart(375.0, 720.0, move |_nid, _max_w, _max_h| {
        assert!(
            guard.load(Ordering::SeqCst),
            "stale Dart isolateLocal measure_text closure invoked outside calculate_layout_for_dart!"
        );
        calls.fetch_add(1, Ordering::SeqCst);
        (64.0, 22.0)
    });
    assert!(!rects.is_empty());
    assert!(dart_measure_calls.load(Ordering::SeqCst) > 0);

    // Simulate returning from Flutter's UI-thread performLayout to the host main thread.
    in_dart_layout.store(false, Ordering::SeqCst);
    let calls_after_dart = dart_measure_calls.load(Ordering::SeqCst);

    // Rapid-tap sequence: hover toggle -> hit_test (forces ensure_layout off-isolate),
    // style mutation -> hit_test, text update (setData) -> hit_test.
    assert!(page.set_hover_active("btn", true));
    let hit1 = page.hit_test(30.0, 20.0);
    assert!(hit1.is_some(), "hit_test after hover-on should succeed");

    page.apply_ops(&[SkylineOp::SetStyle {
        id: "btn".into(),
        value: "width: 140px; padding: 12px;".into(),
    }]);
    let hit2 = page.hit_test(30.0, 20.0);
    assert!(hit2.is_some(), "hit_test after style patch should succeed");

    assert!(page.set_hover_active("btn", false));
    page.apply_ops(&[SkylineOp::SetText {
        id: "t".into(),
        text: "Count: 2".into(),
    }]);
    let hit3 = page.hit_test(30.0, 20.0);
    assert!(hit3.is_some(), "hit_test after text patch should succeed");

    assert_eq!(
        dart_measure_calls.load(Ordering::SeqCst),
        calls_after_dart,
        "Dart measure callback must never be invoked after calculate_layout_for_dart returns"
    );
}

#[test]
fn scroll_view_horizontal_delta_sign_directions_into_view_and_refresher_seq() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "sv.wxss".into(),
        content: ".svh { width: 200px; height: 100px; } .item { width: 150px; height: 100px; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "sv".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
        SkylineOp::AddClass { id: "sv".into(), value: "svh".into(), scope: None },
        SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-x".into(), value: json!(true) },
        SkylineOp::SetAttribute { id: "sv".into(), name: "refresher-enabled".into(), value: json!(true) },
        SkylineOp::SetAttribute { id: "sv".into(), name: "refresher-triggered".into(), value: json!(false) },
        SkylineOp::CreateElement { id: "i1".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "i1".into(), value: "item".into(), scope: None },
        SkylineOp::SetId { id: "i1".into(), value: "item1".into() },
        SkylineOp::CreateElement { id: "i2".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "i2".into(), value: "item".into(), scope: None },
        SkylineOp::SetId { id: "i2".into(), value: "item2".into() },
        SkylineOp::CreateElement { id: "i3".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "i3".into(), value: "item".into(), scope: None },
        SkylineOp::SetId { id: "i3".into(), value: "item3".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "i1".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "i2".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "i3".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "sv".into() },
    ]);
    page.ensure_layout();
    // `<scroll-view scroll-x>` lays out children horizontally even without explicit flex-direction: row!
    let rects = page.measure(&["sv".into(), "i1".into(), "i2".into(), "i3".into()]);
    assert!((rects["i2"].left - 150.0).abs() < 0.5, "i2.left={}", rects["i2"].left);
    assert!((rects["i3"].left - 300.0).abs() < 0.5, "i3.left={}", rects["i3"].left);
    assert!((rects["sv"].scroll_width - 450.0).abs() < 0.5, "scroll_width={}", rects["sv"].scroll_width);

    // Scrolling right by 230px -> WeChat spec delta_x is negative (-230), hits lower with direction="right".
    let ev1 = page.scroll_node_by("sv", 230.0, 0.0).expect("scroll right");
    assert!((ev1.scroll_left - 230.0).abs() < 0.5);
    assert!((ev1.delta_x - (-230.0)).abs() < 0.5, "delta_x={}", ev1.delta_x);
    assert!(ev1.hit_lower);
    assert_eq!(ev1.lower_direction, "right");

    // Scrolling back left to 10px -> delta_x is positive (+220), hits upper with direction="left".
    let ev2 = page.scroll_node_to("sv", Some(10.0), None).expect("scroll left");
    assert!((ev2.delta_x - 220.0).abs() < 0.5, "delta_x={}", ev2.delta_x);
    assert!(ev2.hit_upper);
    assert_eq!(ev2.upper_direction, "left");

    // `scroll-into-view` with center alignment centers i2 (150..300) inside 200px viewport -> 150 - (200-150)/2 = 125.
    let _ = page.commit_render_ops();
    page.apply_ops(&[
        SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-into-view-alignment".into(), value: json!("center") },
        SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-into-view".into(), value: json!("item2") },
    ]);
    let ops_after_into = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops");
    let sv_id = page.numeric_id("sv").unwrap();
    assert!(ops_after_into.iter().any(|op| matches!(
        op,
        RenderOp::SetScrollProps { node_id, scroll_left, programmatic_scroll_seq, .. }
        if *node_id == sv_id && (*scroll_left - 125.0).abs() < 0.5 && *programmatic_scroll_seq >= 1
    )));

    // Re-setting `refresher-triggered: false` (even when already false) must still bump `refresher_triggered_seq`
    // and emit SetScrollProps so Flutter closes a user-initiated refresh!
    page.apply_ops(&[
        SkylineOp::SetAttribute { id: "sv".into(), name: "refresher-triggered".into(), value: json!(false) },
    ]);
    let ops_after_ref = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops");
    assert!(ops_after_ref.iter().any(|op| matches!(
        op,
        RenderOp::SetScrollProps { node_id, refresher_triggered: false, refresher_triggered_seq, .. }
        if *node_id == sv_id && *refresher_triggered_seq >= 2
    )));

    // `scroll-enabled: false` disables user scrolling.
    page.apply_ops(&[
        SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-enabled".into(), value: json!(false) },
    ]);
    assert!(page.scroll_node_by("sv", 50.0, 0.0).is_none());
}

#[test]
fn scroll_driven_view_animation_interpolates_radius_opacity_and_color_on_scroll() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "sv.wxss".into(),
        content: ".sv { width: 375px; height: 150px; } .item { width: 375px; height: 150px; background-color: #1aad19; }".into(),
        scope_id: None,
    });
    // Register animation 1 BEFORE nodes exist to verify pending_view_animations flushes on apply_ops!
    let req1: ViewAnimationRequest = serde_json::from_value(json!({
        "viewIds": ["obj1"],
        "selector": "#scroll-sample-object1",
        "duration": 2000,
        "keyframes": [
            { "borderRadius": "0", "offset": 0 },
            { "borderRadius": "25%", "offset": 0.5 },
            { "borderRadius": "50%", "offset": 1 }
        ],
        "scroll": {
            "sourceViewId": "svd",
            "sourceSelector": "#scroll-view_D",
            "startOffset": 0,
            "endOffset": 150,
            "timeRange": 2000
        }
    }))
    .unwrap();
    assert!(!page.play_view_animation(req1));

    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "svd".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
        SkylineOp::AddClass { id: "svd".into(), value: "sv".into(), scope: None },
        SkylineOp::SetId { id: "svd".into(), value: "scroll-view_D".into() },
        SkylineOp::SetAttribute { id: "svd".into(), name: "scroll-y".into(), value: json!(true) },
        SkylineOp::CreateElement { id: "obj1".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "obj1".into(), value: "item".into(), scope: None },
        SkylineOp::SetId { id: "obj1".into(), value: "scroll-sample-object1".into() },
        SkylineOp::CreateElement { id: "obj2".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "obj2".into(), value: "item".into(), scope: None },
        SkylineOp::SetId { id: "obj2".into(), value: "scroll-sample-object2".into() },
        SkylineOp::CreateElement { id: "obj3".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "obj3".into(), value: "item".into(), scope: None },
        SkylineOp::SetId { id: "obj3".into(), value: "scroll-sample-object3".into() },
        SkylineOp::AppendChild { parent: "svd".into(), child: "obj1".into() },
        SkylineOp::AppendChild { parent: "svd".into(), child: "obj2".into() },
        SkylineOp::AppendChild { parent: "svd".into(), child: "obj3".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "svd".into() },
    ]);

    // Register animations 2 & 3 by selector after tree attach.
    let req2: ViewAnimationRequest = serde_json::from_value(json!({
        "viewIds": [],
        "selector": "#scroll-sample-object2",
        "duration": 2000,
        "keyframes": [
            { "opacity": 1, "offset": 0 },
            { "opacity": 0.5, "offset": 0.5 },
            { "opacity": 0.3, "offset": 1 }
        ],
        "scroll": {
            "sourceViewId": "",
            "sourceSelector": "#scroll-view_D",
            "startOffset": 150,
            "endOffset": 300
        }
    }))
    .unwrap();
    let req3: ViewAnimationRequest = serde_json::from_value(json!({
        "viewIds": ["obj3"],
        "duration": 2000,
        "keyframes": [
            { "background": "white", "offset": 0 },
            { "background": "yellow", "offset": 1 }
        ],
        "scroll": {
            "sourceViewId": "svd",
            "startOffset": 0,
            "endOffset": 300
        }
    }))
    .unwrap();
    assert!(page.play_view_animation(req2));
    assert!(page.play_view_animation(req3));
    page.ensure_layout();
    let _ = page.commit_render_ops();

    let obj1_id = page.numeric_id("obj1").unwrap();
    let obj2_id = page.numeric_id("obj2").unwrap();
    let obj3_id = page.numeric_id("obj3").unwrap();

    // Scroll to 75px -> obj1 at 50% progress -> border-radius: 25% of 150px = 37.5px!
    assert!(page.scroll_node_to("svd", None, Some(75.0)).is_some());
    let ops_75 = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops 75");
    assert!(ops_75.iter().any(|op| matches!(
        op,
        RenderOp::SetBorderRadius { node_id, radii }
        if *node_id == obj1_id && (radii[0] - 37.5).abs() < 1.0
    )), "ops_75={ops_75:?}");

    // Scroll to 150px -> obj1 at 100% progress -> border-radius: 50% of 150px = 75.0px!
    assert!(page.scroll_node_to("svd", None, Some(150.0)).is_some());
    let ops_150 = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops 150");
    assert!(ops_150.iter().any(|op| matches!(
        op,
        RenderOp::SetBorderRadius { node_id, radii }
        if *node_id == obj1_id && (radii[0] - 75.0).abs() < 1.0
    )));

    // Scroll to 225px -> obj2 at 50% progress -> opacity: 0.5!
    assert!(page.scroll_node_to("svd", None, Some(225.0)).is_some());
    let ops_225 = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops 225");
    assert!(ops_225.iter().any(|op| matches!(
        op,
        RenderOp::SetOpacity { node_id, opacity }
        if *node_id == obj2_id && (*opacity - 0.5).abs() < 0.05
    )));

    // Scroll to 300px -> obj2 opacity: 0.3, obj3 background: yellow [255, 255, 0, 255]!
    assert!(page.scroll_node_to("svd", None, Some(300.0)).is_some());
    let ops_300 = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops 300");
    assert!(ops_300.iter().any(|op| matches!(
        op,
        RenderOp::SetOpacity { node_id, opacity }
        if *node_id == obj2_id && (*opacity - 0.3).abs() < 0.05
    )));
    assert!(ops_300.iter().any(|op| matches!(
        op,
        RenderOp::SetBackgroundColor { node_id, color }
        if *node_id == obj3_id && *color == [255, 255, 0, 255]
    )));

    // Clear animation restores base style cleanly.
    let clr: ClearViewAnimationRequest = serde_json::from_value(json!({
        "viewIds": ["obj2"]
    }))
    .unwrap();
    assert!(page.clear_view_animation(clr));
}

#[test]
fn button_disabled_hit_test_and_plain_disabled_transparency_and_mini_row() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "builtin.wxss".into(),
        content: r#"
            button { box-sizing: border-box; width: 100%; display: flex; flex-direction: row; align-items: center; justify-content: center; margin-left: auto; margin-right: auto; padding-left: 14px; padding-right: 14px; line-height: 2.55; font-size: 18px; }
            button.wx-button-size-mini { width: auto; margin-left: 0; margin-right: 0; flex-shrink: 0; font-size: 13px; padding-left: 17.42px; padding-right: 17.42px; }
            button.wx-button-type-primary { background-color: #1aad19; color: #ffffff; }
            button.wx-button-disabled.wx-button-type-primary { background-color: #9ed99d; }
            button.wx-button-type-primary.wx-button-plain { background-color: transparent; border: 1px solid #1aad19; color: #1aad19; }
            button.wx-button-type-primary.wx-button-plain.wx-button-disabled { background-color: transparent; border: 1px solid rgba(0, 0, 0, 0.2); color: rgba(0, 0, 0, 0.2); }
        "#.into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "btn_plain_dis".into(), tag: "button".into(), styling_name: Some("button".into()) },
        SkylineOp::AddClass { id: "btn_plain_dis".into(), value: "wx-button-type-primary".into(), scope: None },
        SkylineOp::AddClass { id: "btn_plain_dis".into(), value: "wx-button-plain".into(), scope: None },
        SkylineOp::AddClass { id: "btn_plain_dis".into(), value: "wx-button-disabled".into(), scope: None },
        SkylineOp::SetAttribute { id: "btn_plain_dis".into(), name: "disabled".into(), value: json!(true) },
        SkylineOp::CreateText { id: "t1".into(), text: "Disabled Plain".into() },
        SkylineOp::AppendChild { parent: "btn_plain_dis".into(), child: "t1".into() },
        SkylineOp::CreateElement { id: "row".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::SetStyle { id: "row".into(), value: "flex-direction: row; width: 300px;".into() },
        SkylineOp::CreateElement { id: "m1".into(), tag: "button".into(), styling_name: Some("button".into()) },
        SkylineOp::AddClass { id: "m1".into(), value: "wx-button-size-mini".into(), scope: None },
        SkylineOp::CreateText { id: "tm1".into(), text: "A".into() },
        SkylineOp::AppendChild { parent: "m1".into(), child: "tm1".into() },
        SkylineOp::CreateElement { id: "m2".into(), tag: "button".into(), styling_name: Some("button".into()) },
        SkylineOp::AddClass { id: "m2".into(), value: "wx-button-size-mini".into(), scope: None },
        SkylineOp::CreateText { id: "tm2".into(), text: "B".into() },
        SkylineOp::AppendChild { parent: "m2".into(), child: "tm2".into() },
        SkylineOp::AppendChild { parent: "row".into(), child: "m1".into() },
        SkylineOp::AppendChild { parent: "row".into(), child: "m2".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "btn_plain_dis".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "row".into() },
    ]);
    page.ensure_layout();

    // Normal button fills 375px viewport width; mini buttons stay compact side-by-side at left=0.
    let r = page.measure(&["btn_plain_dis".into(), "m1".into(), "m2".into()]);
    assert!((r["btn_plain_dis"].width - 375.0).abs() < 1.0, "normal btn width={}", r["btn_plain_dis"].width);
    assert!(r["m1"].left < 1.0 && r["m1"].width < 100.0, "mini1={:?}", r["m1"]);
    assert!((r["m2"].left - r["m1"].width).abs() < 1.0, "mini2 should sit right next to mini1");

    // Disabled button reports `disabled: true` on hit_test (including when hitting its inner text).
    let hit = page.hit_test(100.0, 20.0).expect("hit disabled button");
    assert!(hit.disabled, "hit on disabled button must mark disabled=true");

    // Plain + disabled keeps transparent background (alpha == 0), NOT #9ed99d!
    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops");
    let btn_id = page.numeric_id("btn_plain_dis").unwrap();
    assert!(!ops.iter().any(|op| matches!(
        op,
        RenderOp::SetBackgroundColor { node_id, color } if *node_id == btn_id && color[3] > 0
    )), "plain+disabled button must remain transparent");
}

#[test]
fn pre_layout_commit_preserves_pixel_and_percent_border_radius() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "test.wxss".into(),
        content: ".card { border-radius: 16px; } .pill { border-radius: 999px; } .circle { border-radius: 50%; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "c".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "c".into(), value: "card".into(), scope: None },
        SkylineOp::CreateElement { id: "p".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "p".into(), value: "pill".into(), scope: None },
        SkylineOp::CreateElement { id: "o".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "o".into(), value: "circle".into(), scope: None },
        SkylineOp::AppendChild { parent: "root".into(), child: "c".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "p".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "o".into() },
    ]);
    // Deliberately commit BEFORE layout (matching Flutter live performLayout flow).
    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("pre-layout ops");
    let cid = page.numeric_id("c").unwrap();
    let pid = page.numeric_id("p").unwrap();
    let oid = page.numeric_id("o").unwrap();
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetBorderRadius { node_id, radii } if *node_id == cid && (radii[0] - 16.0).abs() < 0.01
    )), "16px radius must not clamp to 0.5px before layout: {ops:?}");
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetBorderRadius { node_id, radii } if *node_id == pid && (radii[0] - 999.0).abs() < 0.01
    )), "999px pill radius must be preserved for Dart paint-time clamping: {ops:?}");
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetBorderRadius { node_id, radii } if *node_id == oid && (radii[0] + 0.5).abs() < 0.01
    )), "50% radius must be negative-ratio encoded (-0.5) before layout: {ops:?}");
}

#[test]
fn input_emits_resolved_padding_and_placeholder_color() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "test.wxss".into(),
        content: ".inp { padding: 10px 12px; border: 1px solid #ccc; } .ph-red { color: #fa5151; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "i1".into(), tag: "input".into(), styling_name: Some("input".into()) },
        SkylineOp::AddClass { id: "i1".into(), value: "inp".into(), scope: None },
        SkylineOp::SetAttribute { id: "i1".into(), name: "placeholder".into(), value: json!("Red hint") },
        SkylineOp::SetAttribute { id: "i1".into(), name: "placeholder-class".into(), value: json!("ph-red") },
        SkylineOp::AppendChild { parent: "root".into(), child: "i1".into() },
        SkylineOp::CreateElement { id: "i2".into(), tag: "textarea".into(), styling_name: Some("textarea".into()) },
        SkylineOp::AddClass { id: "i2".into(), value: "inp".into(), scope: None },
        SkylineOp::SetAttribute { id: "i2".into(), name: "placeholder".into(), value: json!("Blue hint") },
        SkylineOp::SetAttribute { id: "i2".into(), name: "placeholder-style".into(), value: json!("color: #1677ff;") },
        SkylineOp::AppendChild { parent: "root".into(), child: "i2".into() },
    ]);
    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops");
    let i1_id = page.numeric_id("i1").unwrap();
    let i2_id = page.numeric_id("i2").unwrap();
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetInputProps {
            node_id,
            placeholder_color,
            padding_left,
            padding_top,
            padding_right,
            padding_bottom,
            ..
        } if *node_id == i1_id
            && *placeholder_color == [250, 81, 81, 255]
            && (*padding_left - 13.0).abs() < 0.01
            && (*padding_top - 11.0).abs() < 0.01
            && (*padding_right - 13.0).abs() < 0.01
            && (*padding_bottom - 11.0).abs() < 0.01
    )), "input with placeholder-class must emit resolved padding+border and red placeholder_color: {ops:?}");
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetInputProps {
            node_id,
            placeholder_color,
            ..
        } if *node_id == i2_id && *placeholder_color == [22, 119, 255, 255]
    )), "textarea with placeholder-style must emit blue placeholder_color: {ops:?}");
}

#[test]
fn grid_view_aligned_and_masonry_respect_padded_container_width() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "test.wxss".into(),
        content: ".card { width: 320px; } .tile { height: 80px; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "card".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "card".into(), value: "card".into(), scope: None },
        SkylineOp::AppendChild { parent: "root".into(), child: "card".into() },
        SkylineOp::CreateElement { id: "gv".into(), tag: "grid-view".into(), styling_name: Some("grid-view".into()) },
        SkylineOp::SetAttribute { id: "gv".into(), name: "type".into(), value: json!("aligned") },
        SkylineOp::SetAttribute { id: "gv".into(), name: "cross-axis-count".into(), value: json!(2) },
        SkylineOp::SetAttribute { id: "gv".into(), name: "cross-axis-gap".into(), value: json!(8) },
        SkylineOp::SetAttribute { id: "gv".into(), name: "main-axis-gap".into(), value: json!(8) },
        SkylineOp::AppendChild { parent: "card".into(), child: "gv".into() },
        SkylineOp::CreateElement { id: "t1".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "t1".into(), value: "tile".into(), scope: None },
        SkylineOp::CreateElement { id: "t2".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "t2".into(), value: "tile".into(), scope: None },
        SkylineOp::CreateElement { id: "t3".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "t3".into(), value: "tile".into(), scope: None },
        SkylineOp::AppendChild { parent: "gv".into(), child: "t1".into() },
        SkylineOp::AppendChild { parent: "gv".into(), child: "t2".into() },
        SkylineOp::AppendChild { parent: "gv".into(), child: "t3".into() },
    ]);
    page.ensure_layout();
    let r = page.measure(&["t1".into(), "t2".into(), "t3".into()]);
    let r1 = &r["t1"];
    let r2 = &r["t2"];
    let r3 = &r["t3"];
    // col_w = (320 - 8) / 2 = 156
    assert!((r1.width - 156.0).abs() < 0.5, "t1 width should be 156, got {}", r1.width);
    assert!((r2.left - 164.0).abs() < 0.5, "t2 should be in col 2 at x=164, got {}", r2.left);
    assert!((r2.top - r1.top).abs() < 0.5, "t1 and t2 should be in same row");
    assert!((r3.top - (r1.top + 88.0)).abs() < 0.5, "t3 should be in row 2 with 8px gap, got {}", r3.top);
}

#[test]
fn fixed_position_overlay_hoists_above_overflow_hidden_parent() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "test.wxss".into(),
        content: r#"
            .outer { margin-top: 120px; margin-left: 20px; width: 300px; height: 64px; overflow: hidden; }
            .overlay { position: fixed; left: 0px; top: 0px; right: 0px; bottom: 0px; }
        "#
        .into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "outer".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "outer".into(), value: "outer".into(), scope: None },
        SkylineOp::AppendChild { parent: "root".into(), child: "outer".into() },
        SkylineOp::CreateElement { id: "overlay".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "overlay".into(), value: "overlay".into(), scope: None },
        SkylineOp::AppendChild { parent: "outer".into(), child: "overlay".into() },
    ]);
    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops");
    let root_id = page.numeric_id("root").unwrap();
    let overlay_id = page.numeric_id("overlay").unwrap();
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::AppendChild { parent, child } if *parent == root_id && *child == overlay_id
    )), "Position::Fixed overlay must be hoisted under root above overflow:hidden parent");
    let rects = page.calculate_layout_for_dart(375.0, 667.0, |_, _, _| (0.0, 0.0));
    let layout = rects
        .iter()
        .find(|r| r.node_id == overlay_id)
        .expect("overlay ComputedLayoutRect");
    assert!(layout.left.abs() < 0.5, "expected hoisted rel_x=0, got {}", layout.left);
    assert!(layout.top.abs() < 0.5, "expected hoisted rel_y=0, got {}", layout.top);
    assert!((layout.width - 375.0).abs() < 0.5, "expected viewport width 375, got {}", layout.width);
    assert!((layout.height - 667.0).abs() < 0.5, "expected viewport height 667, got {}", layout.height);
    let hit = page.hit_test(180.0, 400.0).expect("hit_test outside 64px clip-box must hit hoisted overlay");
    assert_eq!(hit.target_id, "overlay");
}

#[test]
fn gesture_axes_focus_and_canvas_texture_binding_by_dom_id() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "test.wxss".into(),
        content: ".box { width: 200px; height: 60px; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "h".into(), tag: "horizontal-drag-gesture-handler".into(), styling_name: Some("horizontal-drag-gesture-handler".into()) },
        SkylineOp::AddClass { id: "h".into(), value: "box".into(), scope: None },
        SkylineOp::AppendChild { parent: "root".into(), child: "h".into() },
        SkylineOp::CreateElement { id: "v".into(), tag: "vertical-drag-gesture-handler".into(), styling_name: Some("vertical-drag-gesture-handler".into()) },
        SkylineOp::AddClass { id: "v".into(), value: "box".into(), scope: None },
        SkylineOp::AppendChild { parent: "root".into(), child: "v".into() },
        SkylineOp::CreateElement { id: "p".into(), tag: "pan-gesture-handler".into(), styling_name: Some("pan-gesture-handler".into()) },
        SkylineOp::AddClass { id: "p".into(), value: "box".into(), scope: None },
        SkylineOp::AppendChild { parent: "root".into(), child: "p".into() },
        SkylineOp::CreateElement { id: "inp".into(), tag: "input".into(), styling_name: Some("input".into()) },
        SkylineOp::AddClass { id: "inp".into(), value: "box".into(), scope: None },
        SkylineOp::SetAttribute { id: "inp".into(), name: "focus".into(), value: json!(true) },
        SkylineOp::AppendChild { parent: "root".into(), child: "inp".into() },
        SkylineOp::CreateElement { id: "cv".into(), tag: "canvas".into(), styling_name: Some("canvas".into()) },
        SkylineOp::AddClass { id: "cv".into(), value: "box".into(), scope: None },
        SkylineOp::SetId { id: "cv".into(), value: "parity-canvas".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "cv".into() },
    ]);
    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops");
    let inp_id = page.numeric_id("inp").unwrap();
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetInputProps { node_id, focused: true, .. } if *node_id == inp_id
    )), "focus=true attribute must emit focused=true in SetInputProps");

    assert_eq!(page.gesture_axes_at(50.0, 20.0), 1, "horizontal-drag => bit 0");
    assert_eq!(page.gesture_axes_at(50.0, 80.0), 2, "vertical-drag => bit 1");
    assert_eq!(page.gesture_axes_at(50.0, 140.0), 3, "pan => bits 0|1");

    assert!(page.set_texture_id("#parity-canvas", Some(77)), "set_texture_id must match dom_id with #");
    let tex_ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("tex ops");
    let cv_id = page.numeric_id("cv").unwrap();
    assert!(tex_ops.iter().any(|op| matches!(
        op,
        RenderOp::SetTextureId { node_id, texture_id: 77 } if *node_id == cv_id
    )));
}

#[test]
fn swiper_multi_slide_layout_props_and_hit_test() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "test.wxss".into(),
        content: ".sw { width: 320px; height: 150px; } .s { width: 100%; height: 100%; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "sw".into(), tag: "swiper".into(), styling_name: Some("swiper".into()) },
        SkylineOp::AddClass { id: "sw".into(), value: "sw".into(), scope: None },
        SkylineOp::SetAttribute { id: "sw".into(), name: "current".into(), value: json!(1) },
        SkylineOp::SetAttribute { id: "sw".into(), name: "duration".into(), value: json!(400) },
        SkylineOp::SetAttribute { id: "sw".into(), name: "circular".into(), value: json!(true) },
        SkylineOp::SetAttribute { id: "sw".into(), name: "indicator-dots".into(), value: json!(true) },
        SkylineOp::SetAttribute { id: "sw".into(), name: "indicator-active-color".into(), value: json!("#ffffff") },
        SkylineOp::AppendChild { parent: "root".into(), child: "sw".into() },
        SkylineOp::CreateElement { id: "s0".into(), tag: "swiper-item".into(), styling_name: Some("swiper-item".into()) },
        SkylineOp::AddClass { id: "s0".into(), value: "s".into(), scope: None },
        SkylineOp::CreateElement { id: "s1".into(), tag: "swiper-item".into(), styling_name: Some("swiper-item".into()) },
        SkylineOp::AddClass { id: "s1".into(), value: "s".into(), scope: None },
        SkylineOp::AppendChild { parent: "sw".into(), child: "s0".into() },
        SkylineOp::AppendChild { parent: "sw".into(), child: "s1".into() },
    ]);
    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops");
    let sw_id = page.numeric_id("sw").unwrap();
    let s0_id = page.numeric_id("s0").unwrap();
    let s1_id = page.numeric_id("s1").unwrap();
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetSwiperProps {
            node_id,
            current: 1,
            circular: true,
            indicator_dots: true,
            duration_ms: 400,
            indicator_active_color: [255, 255, 255, 255],
            ..
        } if *node_id == sw_id
    )));
    let rects = page.calculate_layout_for_dart(375.0, 667.0, |_, _, _| (0.0, 0.0));
    let r0 = rects.iter().find(|r| r.node_id == s0_id).unwrap();
    let r1 = rects.iter().find(|r| r.node_id == s1_id).unwrap();
    assert!((r0.width - 320.0).abs() < 0.5 && (r0.height - 150.0).abs() < 0.5);
    assert!((r1.width - 320.0).abs() < 0.5 && (r1.height - 150.0).abs() < 0.5);
    let hit = page.hit_test(100.0, 60.0).expect("hit active slide s1");
    assert_eq!(hit.target_id, "s1");

    // Native swipe update syncs hit-test without bumping current_seq
    assert!(page.set_swiper_current_by_numeric_id(sw_id, 0));
    page.ensure_layout();
    let hit0 = page.hit_test(100.0, 60.0).expect("hit slide s0 after native swipe");
    assert_eq!(hit0.target_id, "s0");
}

#[test]
fn root_portal_enable_false_suppresses_fixed_hoist_and_portal_content_passes_pointer_events() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "test.wxss".into(),
        content: r#"
            .clip { position: relative; width: 300px; height: 64px; overflow: hidden; }
            .fixed-child { position: fixed; left: 0px; top: 0px; right: 0px; bottom: 0px; }
            .btn { width: 100px; height: 40px; }
        "#
        .into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "clip".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "clip".into(), value: "clip".into(), scope: None },
        SkylineOp::AppendChild { parent: "root".into(), child: "clip".into() },
        SkylineOp::CreateElement { id: "rp-off".into(), tag: "root-portal".into(), styling_name: Some("root-portal".into()) },
        SkylineOp::SetAttribute { id: "rp-off".into(), name: "enable".into(), value: json!("false") },
        SkylineOp::AppendChild { parent: "clip".into(), child: "rp-off".into() },
        SkylineOp::CreateElement { id: "in-place".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "in-place".into(), value: "fixed-child".into(), scope: None },
        SkylineOp::AppendChild { parent: "rp-off".into(), child: "in-place".into() },
        SkylineOp::CreateElement { id: "portal-wrap".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::SetAttribute { id: "portal-wrap".into(), name: "data-portal-content".into(), value: json!("1") },
        SkylineOp::AddClass { id: "portal-wrap".into(), value: "fixed-child".into(), scope: None },
        SkylineOp::AppendChild { parent: "root".into(), child: "portal-wrap".into() },
        SkylineOp::CreateElement { id: "portal-btn".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "portal-btn".into(), value: "btn".into(), scope: None },
        SkylineOp::AppendChild { parent: "portal-wrap".into(), child: "portal-btn".into() },
    ]);
    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("ops");
    let root_id = page.numeric_id("root").unwrap();
    let in_place_id = page.numeric_id("in-place").unwrap();
    let portal_wrap_id = page.numeric_id("portal-wrap").unwrap();
    let portal_btn_id = page.numeric_id("portal-btn").unwrap();
    // `in-place` inside `<root-portal enable="false">` must NOT hoist to root!
    assert!(!ops.iter().any(|op| matches!(
        op,
        RenderOp::AppendChild { parent, child } if *parent == root_id && *child == in_place_id
    )));
    // `portal-wrap` (`data-portal-content="1"`) gets PointerEventsMode::None, while its child stays Auto!
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetVisibility { node_id, pointer_events: PointerEventsMode::None, .. } if *node_id == portal_wrap_id
    )));
    assert!(!ops.iter().any(|op| matches!(
        op,
        RenderOp::SetVisibility { node_id, pointer_events: PointerEventsMode::None, .. } if *node_id == portal_btn_id
    )));
}

#[test]
fn button_hover_active_toggle_marks_styles_dirty_and_restores_colors_without_extra_ops() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "__tiny_skyline_builtin__.wxss".into(),
        content: r#"
            button.wx-button-type-primary { background-color: #1aad19; color: #ffffff; }
            .button-hover.wx-button-type-primary { background-color: #179b16; color: rgba(255, 255, 255, 0.6); }
        "#
        .into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "btn".into(), tag: "button".into(), styling_name: Some("button".into()) },
        SkylineOp::SetStyleScope { id: "btn".into(), style_scope: 1, extra_style_scope: None, host_style_scope: None },
        SkylineOp::AddClass { id: "btn".into(), value: "wx-button-type-primary".into(), scope: None },
        SkylineOp::SetAttribute { id: "btn".into(), name: "hover-class".into(), value: json!("button-hover") },
        SkylineOp::AppendChild { parent: "root".into(), child: "btn".into() },
    ]);

    let btn_id = page.numeric_id("btn").unwrap();
    let initial = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("initial");
    assert!(initial.iter().any(|op| matches!(
        op,
        RenderOp::SetBackgroundColor { node_id, color } if *node_id == btn_id && *color == [0x1a, 0xad, 0x19, 255]
    )));

    // Activate hover without any tree.patch: must immediately recompute styles and emit hover color.
    assert!(page.set_hover_active("btn", true));
    let hover_on = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("hover on");
    assert!(hover_on.iter().any(|op| matches!(
        op,
        RenderOp::SetBackgroundColor { node_id, color } if *node_id == btn_id && *color == [0x17, 0x9b, 0x16, 255]
    )));

    // Deactivate hover without any tree.patch: must recompute styles and restore base color.
    assert!(page.set_hover_active("btn", false));
    let hover_off = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("hover off");
    assert!(hover_off.iter().any(|op| matches!(
        op,
        RenderOp::SetBackgroundColor { node_id, color } if *node_id == btn_id && *color == [0x1a, 0xad, 0x19, 255]
    )));
}

#[test]
fn button_loading_pseudo_animation_recovers_from_clock_domain_reset_in_scoped_component() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "__tiny_skyline_builtin__.wxss".into(),
        content: r#"
            @keyframes wx-button-loading-spin {
                0% { transform: rotate(0deg); }
                100% { transform: rotate(360deg); }
            }
            button { display: flex; flex-direction: row; align-items: center; width: 200px; height: 46px; }
            button.wx-button-loading::before {
                content: " ";
                display: block;
                width: 18px;
                height: 18px;
                margin-right: 4px;
                flex-shrink: 0;
                background-image: url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect x='46.5' y='40' width='7' height='20' fill='%23ffffff'/%3E%3C/svg%3E");
                animation: wx-button-loading-spin 1s steps(12, end) infinite;
            }
        "#
        .into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "btn".into(), tag: "button".into(), styling_name: Some("button".into()) },
        SkylineOp::SetStyleScope { id: "btn".into(), style_scope: 2, extra_style_scope: None, host_style_scope: None },
        SkylineOp::AddClass { id: "btn".into(), value: "wx-button-loading".into(), scope: None },
        SkylineOp::AppendChild { parent: "root".into(), child: "btn".into() },
    ]);

    let _ = page.commit_render_ops();
    let pseudo_id = page.numeric_id("btn::__before__").expect("scoped button ::before");
    page.ensure_layout();

    // Simulate initial tick with epoch timestamp followed by monotonic uptime ticks.
    let (_, running0) = page.tick_animations(1_798_000_000_000_000);
    assert!(running0);
    let (_, running1) = page.tick_animations(5_000_000);
    assert!(running1);
    let (tick2, running2) = page.tick_animations(5_250_000);
    assert!(running2);
    let ops = RenderOpDecoder::decode_all(&tick2.expect("tick2 ops")).expect("decode");
    assert!(
        ops.iter().any(|op| matches!(
            op,
            RenderOp::SetTransform { node_id, matrix }
                if *node_id == pseudo_id && (matrix[1] - 1.0).abs() < 0.05 && (matrix[4] - 18.0).abs() < 0.5
        )),
        "expected 90deg rotation around (9,9) center for 18x18 loading spinner: {ops:?}"
    );
}

#[test]
fn pure_set_text_remeasures_only_dirty_text_node_and_scroll_anim_is_source_scoped() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "test.wxss".into(),
        content: ".sv { width: 300px; height: 120px; } .item { width: 300px; height: 400px; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "t1".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::CreateText { id: "t1-leaf".into(), text: "status 0".into() },
        SkylineOp::AppendChild { parent: "t1".into(), child: "t1-leaf".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "t1".into() },
        SkylineOp::CreateElement { id: "t2".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::CreateText { id: "t2-leaf".into(), text: "static label".into() },
        SkylineOp::AppendChild { parent: "t2".into(), child: "t2-leaf".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "t2".into() },
        SkylineOp::CreateElement { id: "sv1".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
        SkylineOp::AddClass { id: "sv1".into(), value: "sv".into(), scope: None },
        SkylineOp::SetAttribute { id: "sv1".into(), name: "scroll-y".into(), value: json!(true) },
        SkylineOp::CreateElement { id: "sv1-item".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "sv1-item".into(), value: "item".into(), scope: None },
        SkylineOp::AppendChild { parent: "sv1".into(), child: "sv1-item".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "sv1".into() },
        SkylineOp::CreateElement { id: "sv2".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
        SkylineOp::SetId { id: "sv2".into(), value: "sv-anim".into() },
        SkylineOp::AddClass { id: "sv2".into(), value: "sv".into(), scope: None },
        SkylineOp::SetAttribute { id: "sv2".into(), name: "scroll-y".into(), value: json!(true) },
        SkylineOp::CreateElement { id: "sv2-item".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::SetId { id: "sv2-item".into(), value: "sv-anim-1".into() },
        SkylineOp::AddClass { id: "sv2-item".into(), value: "item".into(), scope: None },
        SkylineOp::AppendChild { parent: "sv2".into(), child: "sv2-item".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "sv2".into() },
    ]);

    let _ = page.commit_render_ops();
    let t1_id = page.numeric_id("t1").unwrap();
    let t2_id = page.numeric_id("t2").unwrap();

    // Initial layout measures both t1 and t2.
    let initial_measured = std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));
    let initial_ref = std::rc::Rc::clone(&initial_measured);
    let _ = page.calculate_layout_for_dart(375.0, 667.0, move |nid, _, _| {
        initial_ref.borrow_mut().push(nid);
        (100.0, 20.0)
    });
    assert!(initial_measured.borrow().contains(&t1_id));
    assert!(initial_measured.borrow().contains(&t2_id));

    // Scroll sv1 first, then apply a pure SetText on t1-leaf:
    // commit_render_ops must NOT emit MarkLayoutDirty or echo SetScrollProps for sv1,
    // and an idle follow-up commit_render_ops must early-out with zero bytes.
    let _ = page.scroll_node_to("sv1", None, Some(40.0));
    page.apply_ops(&[SkylineOp::SetText {
        id: "t1-leaf".into(),
        text: "status 42".into(),
    }]);
    let text_patch_bytes = page.commit_render_ops();
    let text_patch_ops =
        RenderOpDecoder::decode_all(&text_patch_bytes).expect("decode SetText commit");
    assert!(
        text_patch_ops.iter().any(|op| matches!(
            op,
            RenderOp::SetTextContent { node_id, .. }
                | RenderOp::SetRichTextContent { node_id, .. }
                if *node_id == t1_id
        )),
        "expected SetTextContent/SetRichTextContent for t1, got: {:?}",
        text_patch_ops
    );
    assert!(
        !text_patch_ops.iter().any(|op| matches!(
            op,
            RenderOp::MarkLayoutDirty { .. } | RenderOp::SetScrollProps { .. }
        )),
        "pure SetText after user scroll must not emit MarkLayoutDirty or echoed SetScrollProps: {:?}",
        text_patch_ops
    );
    assert!(
        page.commit_render_ops().is_empty(),
        "idle commit_render_ops must early-out with zero bytes"
    );
    let inc_measured = std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));
    let inc_ref = std::rc::Rc::clone(&inc_measured);
    let _ = page.calculate_layout_for_dart(375.0, 667.0, move |nid, _, _| {
        inc_ref.borrow_mut().push(nid);
        (120.0, 20.0)
    });
    assert!(inc_measured.borrow().contains(&t1_id));
    assert!(
        !inc_measured.borrow().contains(&t2_id),
        "untouched sibling text node t2 should not be re-measured on pure SetText: {:?}",
        inc_measured.borrow()
    );

    // Attach scroll animation to #sv-anim (sv2), then scroll unrelated sv1 -> anim_mutated must be false.
    let req: tiny_skyline_core::ViewAnimationRequest = serde_json::from_value(json!({
        "viewIds": ["sv2-item"],
        "selector": "#sv-anim-1",
        "keyframes": [
            { "opacity": 1.0, "offset": 0.0 },
            { "opacity": 0.2, "offset": 1.0 }
        ],
        "duration": 1000,
        "scroll": {
            "sourceViewId": "sv2",
            "sourceSelector": "#sv-anim",
            "timeRange": 1000,
            "startOffset": 0,
            "endOffset": 200
        }
    }))
    .unwrap();
    assert!(page.play_view_animation(req));
    let (ev1, anim1) = page.scroll_node_to_ex("sv1", None, Some(80.0));
    assert!(ev1.is_some());
    assert!(!anim1, "scrolling unrelated sv1 must not trigger scroll-animation frame");
    let (ev2, anim2) = page.scroll_node_to_ex("sv2", None, Some(80.0));
    assert!(ev2.is_some());
    assert!(anim2, "scrolling animation source sv2 must trigger scroll-animation frame");
}

#[test]
fn picker_view_initial_scroll_top_survives_unstyled_first_commit() {
    let mut page = SkylinePage::new(viewport_375(), SkylineFeatureFlags::default());
    // 1. Simulate Android/iOS nativeSkyline applying initial TSNO ops (including scroll-top=88.001)
    //    and Flutter committing Frame 1 BEFORE tree.flow delivers skylineStyles.
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "pv".into(), tag: "picker-view".into(), styling_name: Some("picker-view".into()) },
        SkylineOp::AddClass { id: "pv".into(), value: "pv".into(), scope: None },
        SkylineOp::CreateElement { id: "pvroot".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::SetStyle { id: "pvroot".into(), value: "position: relative; display: flex; flex-direction: row; width: 100%; height: 100%; overflow: hidden;".into() },
        SkylineOp::CreateElement { id: "col0".into(), tag: "picker-view-column".into(), styling_name: Some("picker-view-column".into()) },
        SkylineOp::CreateElement { id: "sv".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
        SkylineOp::SetStyle { id: "sv".into(), value: "width: 100%; height: 100%;".into() },
        SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-y".into(), value: json!(true) },
        SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-top".into(), value: json!(88.001) },
        SkylineOp::CreateElement { id: "pad1".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::SetStyle { id: "pad1".into(), value: "width: 100%; height: 88px; flex-shrink: 0;".into() },
        SkylineOp::CreateElement { id: "i0".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "i0".into(), value: "pv-item".into(), scope: None },
        SkylineOp::CreateElement { id: "i1".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "i1".into(), value: "pv-item".into(), scope: None },
        SkylineOp::CreateElement { id: "i2".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "i2".into(), value: "pv-item".into(), scope: None },
        SkylineOp::CreateElement { id: "i3".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "i3".into(), value: "pv-item".into(), scope: None },
        SkylineOp::CreateElement { id: "i4".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "i4".into(), value: "pv-item".into(), scope: None },
        SkylineOp::CreateElement { id: "pad2".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::SetStyle { id: "pad2".into(), value: "width: 100%; height: 88px; flex-shrink: 0;".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "pad1".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "i0".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "i1".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "i2".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "i3".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "i4".into() },
        SkylineOp::AppendChild { parent: "sv".into(), child: "pad2".into() },
        SkylineOp::AppendChild { parent: "col0".into(), child: "sv".into() },
        SkylineOp::AppendChild { parent: "pvroot".into(), child: "col0".into() },
        SkylineOp::AppendChild { parent: "pv".into(), child: "pvroot".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "pv".into() },
    ]);
    let _frame1 = page.commit_render_ops();

    // 2. Stylesheets arrive on tree.flow -> scroll-view now has height=220, content_h=396 (max_y=176).
    //    The deferred pending_scroll_top (88.001) must now commit cleanly!
    page.append_style_sheet(StyleSheetInput {
        path: "base.css".into(),
        content: "picker-view { position: relative; width: 100%; height: 220px; overflow: hidden; } picker-view-column { flex: 1; min-width: 0; height: 100%; overflow: hidden; }".into(),
        scope_id: None,
    });
    page.append_style_sheet(StyleSheetInput {
        path: "case.wxss".into(),
        content: ".pv { width: 100%; height: 220px; } .pv-item { height: 44px; display: flex; flex-direction: row; align-items: center; justify-content: center; }".into(),
        scope_id: None,
    });
    let frame2 = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode frame2 ops");
    let sv_id = page.numeric_id("sv").unwrap();
    let committed_scroll = frame2.iter().find_map(|op| match op {
        RenderOp::SetScrollProps {
            node_id,
            scroll_top,
            programmatic_scroll_seq,
            ..
        } if *node_id == sv_id => Some((*scroll_top, *programmatic_scroll_seq)),
        _ => None,
    });
    assert!(
        committed_scroll
            .map(|(t, seq)| (t - 88.0).abs() < 1.0 && seq >= 1)
            .unwrap_or(false),
        "expected deferred picker-view scroll_top ~88 with seq>=1 after styles load, got {:?}",
        committed_scroll
    );
}

#[test]
fn text_preserves_newlines_nbsp_spaces_webkit_line_clamp_and_padding() {
    let mut page = SkylinePage::new(SkylineViewport::default(), SkylineFeatureFlags::default());
    let compiled = tiny_skyline_core::compile_stylesheet_bincode(
        "case.wxss",
        ".nl { padding: 8px 10px; font-size: 13px; line-height: 20px; }
         .c2 { font-size: 14px; line-height: 20px; overflow: hidden; text-overflow: ellipsis; -webkit-line-clamp: 2; }",
        false,
    );
    page.append_style_sheet_bincode(tiny_skyline_core::BincodeStyleSheetInput {
        path: "case.wxss".into(),
        bincode: compiled.bincode,
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "nl".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::AddClass { id: "nl".into(), value: "nl".into(), scope: None },
        SkylineOp::CreateText { id: "nl_t".into(), text: "第一行\n第二行".into() },
        SkylineOp::AppendChild { parent: "nl".into(), child: "nl_t".into() },
        SkylineOp::CreateElement { id: "c2".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::AddClass { id: "c2".into(), value: "c2".into(), scope: None },
        SkylineOp::CreateText { id: "c2_t".into(), text: "long clamp2 text".into() },
        SkylineOp::AppendChild { parent: "c2".into(), child: "c2_t".into() },
        SkylineOp::CreateElement { id: "sp".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::SetAttribute { id: "sp".into(), name: "space".into(), value: json!("nbsp") },
        SkylineOp::CreateText { id: "sp_t".into(), text: "A   B   C".into() },
        SkylineOp::AppendChild { parent: "sp".into(), child: "sp_t".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "nl".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "c2".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "sp".into() },
    ]);
    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");

    let nl_id = page.numeric_id("nl").unwrap();
    let c2_id = page.numeric_id("c2").unwrap();
    let sp_id = page.numeric_id("sp").unwrap();

    let nl_op = ops.iter().find_map(|op| match op {
        RenderOp::SetRichTextContent { node_id, runs, padding_left, padding_top, padding_right, padding_bottom, .. }
            if *node_id == nl_id => Some((runs.clone(), (*padding_left, *padding_top, *padding_right, *padding_bottom))),
        _ => None,
    }).expect("nl rich text op");
    assert_eq!(nl_op.0[0].text, "第一行\n第二行");
    assert_eq!(nl_op.1, (10.0, 8.0, 10.0, 8.0));

    let c2_max = ops.iter().find_map(|op| match op {
        RenderOp::SetRichTextContent { node_id, max_lines, ellipsis, .. } if *node_id == c2_id => Some((*max_lines, *ellipsis)),
        _ => None,
    }).expect("c2 rich text op");
    assert_eq!(c2_max, (2, true));

    let sp_text = ops.iter().find_map(|op| match op {
        RenderOp::SetRichTextContent { node_id, runs, .. } if *node_id == sp_id => Some(runs[0].text.clone()),
        _ => None,
    }).expect("sp rich text op");
    assert_eq!(sp_text, "A\u{00A0}\u{00A0}\u{00A0}B\u{00A0}\u{00A0}\u{00A0}C");

    // Verify nested `<text style="text-decoration: underline">` propagates `text_decoration = 1`
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "rt".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::CreateElement { id: "rt_u".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::SetStyle { id: "rt_u".into(), value: "color: #fa5151; text-decoration: underline;".into() },
        SkylineOp::CreateText { id: "rt_ut".into(), text: "下划线警告".into() },
        SkylineOp::AppendChild { parent: "rt_u".into(), child: "rt_ut".into() },
        SkylineOp::AppendChild { parent: "rt".into(), child: "rt_u".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "rt".into() },
    ]);
    let ops2 = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops2");
    let rt_id = page.numeric_id("rt").unwrap();
    let deco = ops2.iter().find_map(|op| match op {
        RenderOp::SetRichTextContent { node_id, runs, .. } if *node_id == rt_id => Some(runs[0].text_decoration),
        _ => None,
    }).expect("rt rich text op");
    assert_eq!(deco, 1, "underline span must emit text_decoration=1");
}

#[test]
fn textarea_auto_height_measures_and_input_type_confirm_type_flags() {
    let mut page = SkylinePage::new(SkylineViewport::default(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "case.wxss".into(),
        content: ".ta { width: 300px; min-height: 44px; padding: 10px 12px; font-size: 14px; line-height: 20px; box-sizing: border-box; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "ta".into(), tag: "textarea".into(), styling_name: Some("textarea".into()) },
        SkylineOp::AddClass { id: "ta".into(), value: "ta".into(), scope: None },
        SkylineOp::SetAttribute { id: "ta".into(), name: "auto-height".into(), value: json!(true) },
        SkylineOp::SetAttribute { id: "ta".into(), name: "value".into(), value: json!("Line1") },
        SkylineOp::CreateElement { id: "num".into(), tag: "input".into(), styling_name: Some("input".into()) },
        SkylineOp::SetAttribute { id: "num".into(), name: "type".into(), value: json!("digit") },
        SkylineOp::SetAttribute { id: "num".into(), name: "confirm-type".into(), value: json!("search") },
        SkylineOp::SetAttribute { id: "num".into(), name: "adjust-position".into(), value: json!(false) },
        SkylineOp::AppendChild { parent: "root".into(), child: "ta".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "num".into() },
    ]);
    let ops = RenderOpDecoder::decode_all(&page.commit_render_ops()).expect("decode ops");
    let ta_id = page.numeric_id("ta").unwrap();
    let num_id = page.numeric_id("num").unwrap();

    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetInputProps { node_id, multiline: true, auto_height: true, adjust_position: true, line_height, .. }
            if *node_id == ta_id && (*line_height - 20.0).abs() < 0.5
    )));
    assert!(ops.iter().any(|op| matches!(
        op,
        RenderOp::SetInputProps { node_id, input_type: 2, confirm_type: 2, adjust_position: false, .. }
            if *node_id == num_id
    )));

    // `measure_node` returns content-box height; float-pigment adds 20px vertical padding.
    // 1 line (20px content + 20px pad = 40px) -> clamped to min-height 44px;
    // 3 lines (60px content + 20px pad = 80px) -> grows to 80px.
    let r1 = page.calculate_layout_for_dart(375.0, 667.0, move |nid, mw, _| {
        if nid == ta_id { (mw.unwrap_or(276.0), 20.0) } else { (0.0, 0.0) }
    });
    let h1 = r1.iter().find(|r| r.node_id == ta_id).unwrap().height;
    assert!((h1 - 44.0).abs() < 0.5, "1-line height should respect min-height 44, got {}", h1);

    assert!(page.set_input_value("ta", "Line1\nLine2\nLine3"));
    let _ = page.commit_render_ops();
    let r3 = page.calculate_layout_for_dart(375.0, 667.0, move |nid, mw, _| {
        if nid == ta_id { (mw.unwrap_or(276.0), 60.0) } else { (0.0, 0.0) }
    });
    let h3 = r3.iter().find(|r| r.node_id == ta_id).unwrap().height;
    assert!((h3 - 80.0).abs() < 0.5, "3-line auto-height textarea should grow to 80, got {}", h3);
}

#[test]
fn text_wraps_inside_centered_and_padded_flex_containers() {
    let mut page = SkylinePage::new(SkylineViewport::default(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "case.wxss".into(),
        content: ".dialog { width: 270px; padding: 20px; display: flex; flex-direction: column; align-items: center; } \
                  .desc { font-size: 13px; text-align: center; } \
                  .mm-box { padding: 12px 14px; } \
                  .mm-text { font-size: 13px; } \
                  .chip-row { display: flex; flex-direction: row; } \
                  .chip { padding: 6px 12px; display: flex; flex-direction: row; align-items: center; } \
                  .chip-text { font-size: 12px; }".into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "dlg".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "dlg".into(), value: "dialog".into(), scope: None },
        SkylineOp::CreateElement { id: "desc".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::AddClass { id: "desc".into(), value: "desc".into(), scope: None },
        SkylineOp::CreateText { id: "t1".into(), text: "enable=true · 声明在 overflow:hidden 内，挂载于根层。".into() },
        SkylineOp::AppendChild { parent: "desc".into(), child: "t1".into() },
        SkylineOp::AppendChild { parent: "dlg".into(), child: "desc".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "dlg".into() },
        SkylineOp::CreateElement { id: "mm".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "mm".into(), value: "mm-box".into(), scope: None },
        SkylineOp::CreateElement { id: "mmt".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::AddClass { id: "mmt".into(), value: "mm-text".into(), scope: None },
        SkylineOp::CreateText { id: "t2".into(), text: "命中：height >= 150px 且 orientation=\"portrait\"（竖屏）".into() },
        SkylineOp::AppendChild { parent: "mmt".into(), child: "t2".into() },
        SkylineOp::AppendChild { parent: "mm".into(), child: "mmt".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "mm".into() },
        SkylineOp::CreateElement { id: "crow".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "crow".into(), value: "chip-row".into(), scope: None },
        SkylineOp::CreateElement { id: "chip".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "chip".into(), value: "chip".into(), scope: None },
        SkylineOp::CreateElement { id: "ct".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::AddClass { id: "ct".into(), value: "chip-text".into(), scope: None },
        SkylineOp::CreateText { id: "t3".into(), text: "Submit".into() },
        SkylineOp::AppendChild { parent: "ct".into(), child: "t3".into() },
        SkylineOp::AppendChild { parent: "chip".into(), child: "ct".into() },
        SkylineOp::AppendChild { parent: "crow".into(), child: "chip".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "crow".into() },
    ]);
    let _ = page.commit_render_ops();
    let desc_id = page.numeric_id("desc").unwrap();
    let mmt_id = page.numeric_id("mmt").unwrap();
    let chip_id = page.numeric_id("chip").unwrap();
    let ct_id = page.numeric_id("ct").unwrap();
    let rects = page.calculate_layout_for_dart(350.0, 667.0, move |nid, mw, _| {
        let natural = if nid == ct_id { 50.0_f32 } else { 340.0_f32 };
        if let Some(cap) = mw {
            if natural > cap {
                (cap, 40.0)
            } else {
                (natural, 20.0)
            }
        } else {
            (natural, 20.0)
        }
    });
    let r_desc = rects.iter().find(|r| r.node_id == desc_id).unwrap();
    let r_mmt = rects.iter().find(|r| r.node_id == mmt_id).unwrap();
    let r_chip = rects.iter().find(|r| r.node_id == chip_id).unwrap();
    let r_ct = rects.iter().find(|r| r.node_id == ct_id).unwrap();
    assert!(r_desc.width <= 231.0, "centered flex column <text> must wrap within 230px content width, got {}", r_desc.width);
    assert!((r_desc.height - 40.0).abs() < 0.5, "wrapped centered <text> height should be 40, got {}", r_desc.height);
    assert!(r_mmt.width <= 323.0, "padded flex column <text> must wrap within 322px content width, got {}", r_mmt.width);
    assert!((r_ct.width - 50.0).abs() < 0.5, "intrinsic chip <text> must keep natural 50px width, got {}", r_ct.width);
    assert!((r_chip.width - 74.0).abs() < 0.5, "intrinsic chip container must stay 50+24=74px, got {}", r_chip.width);

    // Zero-width parent + padded <text> (e.g. inside root-portal / collapsing wrapper) must never panic.
    let mut zero_page = SkylinePage::new(
        SkylineViewport::default(),
        SkylineFeatureFlags { default_display_block: true, default_content_box: true, ..SkylineFeatureFlags::default() },
    );
    zero_page.append_style_sheet(StyleSheetInput {
        path: "zero.wxss".into(),
        content: ".zero { width: 0; height: 0; } .pad-text { padding: 0 12px; }".into(),
        scope_id: None,
    });
    zero_page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "z".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "z".into(), value: "zero".into(), scope: None },
        SkylineOp::CreateElement { id: "pt".into(), tag: "text".into(), styling_name: Some("text".into()) },
        SkylineOp::AddClass { id: "pt".into(), value: "pad-text".into(), scope: None },
        SkylineOp::CreateText { id: "t".into(), text: "Hello".into() },
        SkylineOp::AppendChild { parent: "pt".into(), child: "t".into() },
        SkylineOp::AppendChild { parent: "z".into(), child: "pt".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "z".into() },
    ]);
    let _ = zero_page.commit_render_ops();
    let _ = zero_page.calculate_layout_for_dart(375.0, 667.0, |_, _, _| (40.0, 20.0));
}

#[test]
fn scroll_page_300_node_incremental_commit_and_style_perf() {
    let mut page = SkylinePage::new(
        viewport_375(),
        SkylineFeatureFlags {
            default_display_block: true,
            default_content_box: true,
            ..SkylineFeatureFlags::default()
        },
    );
    page.append_style_sheet(StyleSheetInput {
        path: "perf.wxss".into(),
        content: r#"
            .sv { width: 375px; height: 667px; }
            .body { padding: 12px; }
            .card { margin-bottom: 10px; padding: 14px; border-radius: 10px; background-color: #ffffff; border: 1px solid #e5e7eb; }
            .card--active { background-color: #dbeafe; border-color: #3b82f6; }
            .title { font-size: 14px; font-weight: 600; color: #111827; }
            .sub { font-size: 12px; color: #6b7280; margin-top: 4px; }
        "#
        .into(),
        scope_id: None,
    });
    let mut ops = vec![
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "sv".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
        SkylineOp::AddClass { id: "sv".into(), value: "sv".into(), scope: None },
        SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-y".into(), value: json!(true) },
        SkylineOp::AppendChild { parent: "root".into(), child: "sv".into() },
        SkylineOp::CreateElement { id: "body".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "body".into(), value: "body".into(), scope: None },
        SkylineOp::AppendChild { parent: "sv".into(), child: "body".into() },
    ];
    for i in 0..60 {
        let card = format!("card-{i}");
        let t1 = format!("t1-{i}");
        let t1_leaf = format!("t1l-{i}");
        let t2 = format!("t2-{i}");
        let t2_leaf = format!("t2l-{i}");
        ops.push(SkylineOp::CreateElement { id: card.clone(), tag: "view".into(), styling_name: Some("view".into()) });
        ops.push(SkylineOp::AddClass { id: card.clone(), value: "card".into(), scope: None });
        ops.push(SkylineOp::CreateElement { id: t1.clone(), tag: "text".into(), styling_name: Some("text".into()) });
        ops.push(SkylineOp::AddClass { id: t1.clone(), value: "title".into(), scope: None });
        ops.push(SkylineOp::CreateText { id: t1_leaf.clone(), text: format!("Card #{i} scrollTop: 0 px") });
        ops.push(SkylineOp::AppendChild { parent: t1.clone(), child: t1_leaf });
        ops.push(SkylineOp::CreateElement { id: t2.clone(), tag: "text".into(), styling_name: Some("text".into()) });
        ops.push(SkylineOp::AddClass { id: t2.clone(), value: "sub".into(), scope: None });
        ops.push(SkylineOp::CreateText { id: t2_leaf.clone(), text: format!("Subtitle for item #{i}") });
        ops.push(SkylineOp::AppendChild { parent: t2.clone(), child: t2_leaf });
        ops.push(SkylineOp::AppendChild { parent: card.clone(), child: t1 });
        ops.push(SkylineOp::AppendChild { parent: card.clone(), child: t2 });
        ops.push(SkylineOp::AppendChild { parent: "body".into(), child: card });
    }
    page.apply_ops(&ops);
    let _ = page.commit_render_ops();
    let _ = page.calculate_layout_for_dart(375.0, 667.0, |_, _, _| (200.0, 20.0));

    let t0 = std::time::Instant::now();
    for i in 1..=200 {
        let _ = page.scroll_node_to("sv", None, Some(i as f32 * 4.0));
        page.apply_ops(&[SkylineOp::SetText {
            id: "t1l-0".into(),
            text: format!("Card #0 scrollTop: {} px", i * 4),
        }]);
        let bytes = page.commit_render_ops();
        assert!(!bytes.is_empty());
        let stats = page.commit_stats();
        assert_eq!(stats.last_restyled_nodes, 0, "pure SetText must restyle 0 nodes");
        assert_eq!(stats.last_materialized_nodes, 1, "pure SetText must materialize only 1 node");
    }
    let set_text_us = t0.elapsed().as_secs_f64() * 1_000_000.0 / 200.0;

    let t1 = std::time::Instant::now();
    for i in 1..=200 {
        let bg = if i % 2 == 0 { "#f0fdf4" } else { "#eff6ff" };
        page.apply_ops(&[SkylineOp::SetStyle {
            id: "card-5".into(),
            value: format!("background-color: {bg};"),
        }]);
        let bytes = page.commit_render_ops();
        assert!(!bytes.is_empty());
        let decoded = RenderOpDecoder::decode_all(&bytes).expect("decode SetStyle");
        assert!(
            !decoded.iter().any(|op| matches!(op, RenderOp::MarkLayoutDirty { .. })),
            "paint-only SetStyle must not emit MarkLayoutDirty: {:?}",
            decoded
        );
        let stats = page.commit_stats();
        assert_eq!(stats.last_restyled_nodes, 1, "non-inherited SetStyle must restyle only 1 node");
        assert_eq!(stats.last_materialized_nodes, 1, "non-inherited SetStyle must materialize only 1 node");
    }
    let set_style_us = t1.elapsed().as_secs_f64() * 1_000_000.0 / 200.0;

    let t2 = std::time::Instant::now();
    for i in 1..=200 {
        let op = if i % 2 == 1 {
            SkylineOp::AddClass { id: "card-5".into(), value: "card--active".into(), scope: None }
        } else {
            SkylineOp::RemoveClass { id: "card-5".into(), value: "card--active".into(), scope: None }
        };
        page.apply_ops(&[op]);
        let bytes = page.commit_render_ops();
        assert!(!bytes.is_empty());
        let decoded = RenderOpDecoder::decode_all(&bytes).expect("decode ToggleClass");
        assert!(
            !decoded.iter().any(|op| matches!(op, RenderOp::MarkLayoutDirty { .. })),
            "paint-only AddClass/RemoveClass must not emit MarkLayoutDirty: {:?}",
            decoded
        );
        let stats = page.commit_stats();
        assert!(stats.last_restyled_nodes <= 5, "ToggleClass must only restyle card subtree (<=5), got {}", stats.last_restyled_nodes);
        assert!(stats.last_materialized_nodes <= 3, "ToggleClass must only materialize card subtree (<=3), got {}", stats.last_materialized_nodes);
    }
    let toggle_class_us = t2.elapsed().as_secs_f64() * 1_000_000.0 / 200.0;

    eprintln!(
        "[skyline-core 300-node bench] SetText+commit={set_text_us:.1}us/op, SetStyle+commit={set_style_us:.1}us/op, ToggleClass+commit={toggle_class_us:.1}us/op"
    );
}

#[test]
fn incremental_set_style_padding_top_updates_navbar_height_and_emits_layout_dirty() {
    let mut page = SkylinePage::new(
        SkylineViewport { width: 402.0, height: 874.0, pixel_ratio: 3.0, ..Default::default() },
        SkylineFeatureFlags { default_display_block: true, default_content_box: true, ..SkylineFeatureFlags::default() },
    );
    page.append_style_sheet(StyleSheetInput {
        path: "nav.wxss".into(),
        content: r#"
            .shell { height: 100vh; display: flex; flex-direction: column; }
            .nav-bar { width: 100%; background-color: #ffffff; border-bottom: 1px solid #ebedf0; box-sizing: border-box; }
            .nav-row { width: 100%; height: 44px; display: flex; flex-direction: row; align-items: center; }
            .scroll { flex: 1; min-height: 0; }
        "#.into(),
        scope_id: None,
    });
    page.apply_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "shell".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "shell".into(), value: "shell".into(), scope: None },
        SkylineOp::CreateElement { id: "host".into(), tag: "nav-bar".into(), styling_name: Some("nav-bar".into()) },
        SkylineOp::CreateElement { id: "nav".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "nav".into(), value: "nav-bar".into(), scope: None },
        SkylineOp::SetStyle { id: "nav".into(), value: "padding-top: 44px; background-color: #ffffff;".into() },
        SkylineOp::CreateElement { id: "row".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "row".into(), value: "nav-row".into(), scope: None },
        SkylineOp::CreateElement { id: "sv".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
        SkylineOp::AddClass { id: "sv".into(), value: "scroll".into(), scope: None },
        SkylineOp::AppendChild { parent: "nav".into(), child: "row".into() },
        SkylineOp::AppendChild { parent: "host".into(), child: "nav".into() },
        SkylineOp::AppendChild { parent: "shell".into(), child: "host".into() },
        SkylineOp::AppendChild { parent: "shell".into(), child: "sv".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "shell".into() },
    ]);
    let _ = page.commit_render_ops();
    let rects1 = page.calculate_layout_for_dart(402.0, 874.0, |_, _, _| (100.0, 20.0));
    let nav_id = page.numeric_id("nav").unwrap();
    let sv_id = page.numeric_id("sv").unwrap();
    let nav_r1 = rects1.iter().find(|r| r.node_id == nav_id).unwrap();
    let sv_r1 = rects1.iter().find(|r| r.node_id == sv_id).unwrap();
    assert!((nav_r1.height - 89.0).abs() < 0.5, "initial nav height expected 89, got {}", nav_r1.height);
    assert!((sv_r1.top - 89.0).abs() < 0.5, "initial sv top expected 89, got {}", sv_r1.top);

    // Now attached() calls setData({ statusBarHeight: 62 }) -> incremental SetStyle!
    page.apply_ops(&[SkylineOp::SetStyle {
        id: "nav".into(),
        value: "padding-top: 62px; background-color: #ffffff;".into(),
    }]);
    let patch = page.commit_render_ops();
    let decoded = RenderOpDecoder::decode_all(&patch).expect("decode SetStyle patch");
    assert!(
        decoded.iter().any(|op| matches!(op, RenderOp::MarkLayoutDirty { .. })),
        "padding-top change MUST emit MarkLayoutDirty, got: {:?}",
        decoded
    );
    let rects2 = page.calculate_layout_for_dart(402.0, 874.0, |_, _, _| (100.0, 20.0));
    let nav_r2 = rects2.iter().find(|r| r.node_id == nav_id).unwrap();
    let sv_r2 = rects2.iter().find(|r| r.node_id == sv_id).unwrap();
    assert!((nav_r2.height - 107.0).abs() < 0.5, "updated nav height expected 107, got {}", nav_r2.height);
    assert!((sv_r2.top - 107.0).abs() < 0.5, "updated sv top expected 107, got {}", sv_r2.top);
}

#[test]
fn custom_component_scroll_attrs_skip_subtree_restyle_while_selector_attrs_still_restyle() {
    let mut page = SkylinePage::new(SkylineViewport::default(), SkylineFeatureFlags::default());
    page.append_style_sheet(StyleSheetInput {
        path: "page.wxss".into(),
        content: r#"
            .card { background-color: #ffffff; padding: 12px; }
            .label { font-size: 14px; color: #333333; }
            .card[data-active="1"] .label { color: #07c160; }
        "#
        .into(),
        scope_id: None,
    });
    let mut ops = vec![
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "case".into(), tag: "case-view".into(), styling_name: Some("case-view".into()) },
        SkylineOp::AppendChild { parent: "root".into(), child: "case".into() },
    ];
    for i in 0..40 {
        let card = format!("card-{i}");
        let txt = format!("txt-{i}");
        let leaf = format!("leaf-{i}");
        ops.push(SkylineOp::CreateElement { id: card.clone(), tag: "view".into(), styling_name: Some("view".into()) });
        ops.push(SkylineOp::AddClass { id: card.clone(), value: "card".into(), scope: None });
        ops.push(SkylineOp::CreateElement { id: txt.clone(), tag: "text".into(), styling_name: Some("text".into()) });
        ops.push(SkylineOp::AddClass { id: txt.clone(), value: "label".into(), scope: None });
        ops.push(SkylineOp::CreateText { id: leaf.clone(), text: format!("item {i}") });
        ops.push(SkylineOp::AppendChild { parent: txt.clone(), child: leaf });
        ops.push(SkylineOp::AppendChild { parent: card.clone(), child: txt });
        ops.push(SkylineOp::AppendChild { parent: "case".into(), child: card });
    }
    page.apply_ops(&ops);
    let _ = page.commit_render_ops();
    let _ = page.calculate_layout_for_dart(375.0, 812.0, |_, _, _| (80.0, 20.0));
    let stats_init = page.commit_stats();

    // Simulate Page.onPageScroll -> setData({ scrollTop, scrollCount }) reflected onto <case-view>
    // plus two leaf text mutations. Must NOT restyle the 40-card subtree or run full layout.
    page.apply_ops(&[
        SkylineOp::SetAttribute { id: "case".into(), name: "scrollTop".into(), value: json!(240) },
        SkylineOp::SetAttribute { id: "case".into(), name: "scrollCount".into(), value: json!(12) },
        SkylineOp::SetText { id: "leaf-0".into(), text: "240 px".into() },
        SkylineOp::SetText { id: "leaf-1".into(), text: "12".into() },
    ]);
    let patch = page.commit_render_ops();
    let stats = page.commit_stats();
    assert_eq!(stats.last_restyled_nodes, 0, "custom component props must not trigger CSS cascade");
    assert_eq!(stats.last_materialized_nodes, 2, "only the 2 mutated <text> nodes should materialize");
    assert_eq!(stats.full_commits, stats_init.full_commits, "must stay on O(K) incremental commit path");
    let decoded = RenderOpDecoder::decode_all(&patch).expect("decode scroll patch");
    assert!(
        !decoded.iter().any(|op| matches!(op, RenderOp::MarkLayoutDirty { .. })),
        "pure text + custom attr update must not mark root layout dirty: {:?}",
        decoded
    );

    // Setting an attribute referenced by a CSS selector (`[data-active="1"]`) MUST restyle descendants.
    page.apply_ops(&[SkylineOp::SetAttribute {
        id: "card-0".into(),
        name: "data-active".into(),
        value: json!("1"),
    }]);
    let selector_patch = page.commit_render_ops();
    assert!(
        page.commit_stats().last_restyled_nodes >= 2,
        "attribute matching a CSS selector must restyle matching subtree"
    );
    let selector_ops = RenderOpDecoder::decode_all(&selector_patch).expect("decode selector patch");
    assert!(
        selector_ops.iter().any(|op| matches!(
            op,
            RenderOp::SetRichTextContent { runs, .. } if runs.iter().any(|r| r.color == [7, 193, 96, 255])
        )),
        "expected descendant text color to update to #07c160, got: {:?}",
        selector_ops
    );
}
