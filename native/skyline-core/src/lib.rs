//! Shared Rust Skyline rendering core for Tiny.
//!
//! Powered by WeChat's `float-pigment-css` + `float-pigment-layout` + `float-pigment-forest`,
//! implementing the composed `ShadowTree` -> `StyleEngine` -> `Layout` -> `DisplayList` + `HitTest`
//! pipeline shared across WASM (Web Canvas2D) and native FFI (iOS/Android).

pub mod display_list;
pub mod hit_test;
pub mod layout;
pub mod ops;
pub mod style;
pub mod tree;

pub use display_list::{DisplayList, Matrix2D, PaintCommand};
pub use ops::{
    HitTestResult, InspectSkylineNode, NodeRect, SkylineFeatureFlags, SkylineOp, SkylineViewport,
    StyleSheetInput, TextMeasureRequest, TextMeasureResult,
};
pub use style::{GradientStop, PaintBorderSide, PaintBorders, PaintFill};
pub use tree::{SkylinePage, TextMeasurer};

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

        let dl = page.layout_and_paint();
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
        assert!(dl.commands.iter().any(|cmd| matches!(cmd, PaintCommand::DrawRect { node_id, .. } if node_id == "b1")));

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

        let dl = page.layout_and_paint();
        let rects = page.measure(&["label".into(), "t1".into()]);
        assert!(rects["t1"].width > 40.0, "text width={}", rects["t1"].width);
        assert!(rects["t1"].height >= 20.0, "text height={}", rects["t1"].height);
        assert!(rects["label"].height >= rects["t1"].height + 20.0);
        assert!(dl.commands.iter().any(|c| matches!(c, PaintCommand::DrawText { text, .. } if text == "Hello Skyline")));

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
}
