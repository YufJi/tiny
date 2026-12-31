//! Binary `RenderOp` v1 wire protocol (ADR-0036).

mod decoder;
mod encoder;
mod types;

pub use decoder::{RenderOpDecodeError, RenderOpDecoder};
pub use encoder::RenderOpEncoder;
pub use types::*;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_every_render_op_variant() {
        let sample = vec![
            RenderOp::CreateNode {
                node_id: 1,
                kind: RenderNodeKind::View,
            },
            RenderOp::CreateNode {
                node_id: 2,
                kind: RenderNodeKind::Text,
            },
            RenderOp::SetRoot { node_id: 1 },
            RenderOp::AppendChild {
                parent: 1,
                child: 2,
            },
            RenderOp::InsertBefore {
                parent: 1,
                child: 3,
                before: 2,
            },
            RenderOp::MoveChild {
                parent: 1,
                child: 3,
                before: 0,
            },
            RenderOp::RemoveChild {
                parent: 1,
                child: 3,
            },
            RenderOp::MarkLayoutDirty { node_id: 1 },
            RenderOp::SetVisibility {
                node_id: 1,
                visible: true,
                pointer_events: PointerEventsMode::None,
            },
            RenderOp::SetOpacity {
                node_id: 1,
                opacity: 0.75,
            },
            RenderOp::SetTransform {
                node_id: 1,
                matrix: [1.0, 0.0, 0.0, 1.0, 12.5, -4.0],
            },
            RenderOp::SetBackgroundColor {
                node_id: 1,
                color: [7, 193, 96, 255],
            },
            RenderOp::SetBorderRadius {
                node_id: 1,
                radii: [8.0, 8.0, 4.0, 4.0],
            },
            RenderOp::SetBorders {
                node_id: 1,
                top: BorderEdgeOp {
                    width: 1.0,
                    style: BorderLineStyle::Solid,
                    color: [0, 0, 0, 255],
                },
                right: BorderEdgeOp {
                    width: 2.0,
                    style: BorderLineStyle::Dashed,
                    color: [255, 0, 0, 128],
                },
                bottom: BorderEdgeOp {
                    width: 0.5,
                    style: BorderLineStyle::Dotted,
                    color: [0, 255, 0, 255],
                },
                left: BorderEdgeOp {
                    width: 0.0,
                    style: BorderLineStyle::None,
                    color: [0, 0, 0, 0],
                },
            },
            RenderOp::SetClip {
                node_id: 1,
                clip_overflow: true,
            },
            RenderOp::SetZIndex {
                node_id: 1,
                z_index: -3,
                has_z_index: true,
            },
            RenderOp::SetLinearGradient {
                node_id: 1,
                angle_deg: 135.0,
                stops: vec![
                    GradientStopOp {
                        color: [255, 0, 0, 255],
                        position: Some(0.0),
                    },
                    GradientStopOp {
                        color: [0, 0, 255, 255],
                        position: None,
                    },
                ],
            },
            RenderOp::SetBoxShadows {
                node_id: 1,
                shadows: vec![BoxShadowOp {
                    inset: false,
                    offset_x: 0.0,
                    offset_y: 4.0,
                    blur: 12.0,
                    spread: 1.0,
                    color: [0, 0, 0, 40],
                }],
            },
            RenderOp::SetBackgroundImage {
                node_id: 1,
                url: "data:image/svg+xml;utf8,<svg/>".into(),
            },
            RenderOp::SetBackdropFilter {
                node_id: 1,
                blur_sigma: 12.0,
            },
            RenderOp::SetTextContent {
                node_id: 2,
                text: "微信 Skyline 按钮".into(),
                font_size: 17.0,
                line_height: 24.0,
                font_weight: 700,
                font_style: TextFontStyle::Italic,
                text_align: TextAlignKind::Center,
                ellipsis: true,
                nowrap: true,
                max_lines: 1,
                color: [255, 255, 255, 255],
                font_family: "PingFang SC".into(),
                padding_left: 0.0,
                padding_top: 0.0,
                padding_right: 0.0,
                padding_bottom: 0.0,
                text_decoration: 1,
            },
            RenderOp::SetRichTextContent {
                node_id: 11,
                runs: vec![
                    RichTextRunOp {
                        text: "Hello ".into(),
                        color: [0, 0, 0, 255],
                        font_size: 16.0,
                        font_weight: 400,
                        font_style: TextFontStyle::Normal,
                        font_family: "sans-serif".into(),
                        text_decoration: 0,
                    },
                    RichTextRunOp {
                        text: "Skyline".into(),
                        color: [7, 193, 96, 255],
                        font_size: 16.0,
                        font_weight: 700,
                        font_style: TextFontStyle::Italic,
                        font_family: "sans-serif".into(),
                        text_decoration: 1,
                    },
                ],
                line_height: 22.0,
                text_align: TextAlignKind::Left,
                ellipsis: false,
                nowrap: false,
                max_lines: 2,
                padding_left: 10.0,
                padding_top: 8.0,
                padding_right: 10.0,
                padding_bottom: 8.0,
            },
            RenderOp::SetImageProps {
                node_id: 4,
                src: "/assets/hero.png".into(),
                mode: ImageResizeMode::AspectFill,
            },
            RenderOp::SetInputProps {
                node_id: 5,
                value: "hello".into(),
                placeholder: "请输入".into(),
                multiline: false,
                password: true,
                disabled: false,
                focused: true,
                auto_height: false,
                adjust_position: true,
                input_type: 1,
                confirm_type: 0,
                max_length: 140,
                font_size: 15.0,
                line_height: 20.0,
                color: [17, 17, 17, 255],
                placeholder_color: [250, 81, 81, 255],
                padding_left: 12.0,
                padding_top: 4.0,
                padding_right: 12.0,
                padding_bottom: 4.0,
            },
            RenderOp::SetScrollProps {
                node_id: 6,
                scroll_x: false,
                scroll_y: true,
                bounces: true,
                show_scrollbar: false,
                refresher_enabled: true,
                refresher_triggered: false,
                scroll_enabled: true,
                paging_enabled: false,
                fast_deceleration: false,
                scroll_with_animation: true,
                refresher_default_style: RefresherDefaultStyle::White,
                refresher_background: [144, 238, 144, 255],
                refresher_threshold: 80.0,
                scroll_left: 0.0,
                scroll_top: 120.5,
                cache_extent: 250.0,
                programmatic_scroll_seq: 1,
                refresher_triggered_seq: 2,
                refresher_slot_node_id: 99,
                snap_interval: 44.0,
            },
            RenderOp::SetListBuilderProps {
                node_id: 7,
                child_count: 1000,
                default_item_extent: 64.0,
            },
            RenderOp::SetGridProps {
                node_id: 8,
                grid_type: GridLayoutKind::Masonry,
                cross_axis_count: 2,
                main_axis_gap: 12.0,
                cross_axis_gap: 8.0,
            },
            RenderOp::SetStickyHeaderProps {
                node_id: 9,
                offset_top: 44.0,
                allow_overlapping: true,
            },
            RenderOp::SetSwiperProps {
                node_id: 12,
                current: 1,
                vertical: false,
                circular: true,
                autoplay: true,
                interval_ms: 3000,
                duration_ms: 400,
                indicator_dots: true,
                indicator_color: [255, 255, 255, 115],
                indicator_active_color: [255, 255, 255, 255],
                previous_margin: 12.0,
                next_margin: 12.0,
                display_multiple_items: 1,
                current_seq: 2,
            },
            RenderOp::SetDraggableSheetProps {
                node_id: 13,
                initial_child_size: 0.5,
                min_child_size: 0.25,
                max_child_size: 0.9,
                snap: true,
            },
            RenderOp::SetHeroProps {
                node_id: 14,
                tag: "avatar-hero".into(),
            },
            RenderOp::SetInspectorHighlight {
                node_id: 2,
                visible: true,
            },
            RenderOp::TakeSnapshot {
                node_id: 1,
                request_id: 0x0123_4567_89ab_cdef,
            },
            RenderOp::SetTextureId {
                node_id: 10,
                texture_id: 42,
            },
            RenderOp::SetPageProps {
                background_color: [232, 238, 245, 255],
                background_color_top: [217, 231, 255, 255],
                background_color_bottom: [245, 233, 220, 255],
                background_text_style: 1,
                disable_scroll: false,
                enable_pull_down_refresh: true,
                pull_down_refreshing: true,
                on_reach_bottom_distance: 80.0,
                scroll_to_top: 520.0,
                scroll_to_duration_ms: 350,
                scroll_to_seq: 3,
                refresh_seq: 2,
            },
            RenderOp::DisposeNode { node_id: 10 },
        ];

        let mut enc = RenderOpEncoder::new();
        for op in &sample {
            enc.push(op);
        }
        let bytes = enc.finish();
        let decoded = RenderOpDecoder::decode_all(&bytes).expect("decode all ops");
        assert_eq!(decoded, sample);
    }

    #[test]
    fn rejects_corrupt_header_and_truncated_stream() {
        assert!(matches!(
            RenderOpDecoder::decode_all(b"BAD!01234567"),
            Err(RenderOpDecodeError::BadMagic(_))
        ));

        let mut bad_ver = Vec::from(RENDER_OP_MAGIC);
        bad_ver.extend_from_slice(&99u16.to_le_bytes());
        bad_ver.extend_from_slice(&0u16.to_le_bytes());
        bad_ver.extend_from_slice(&0u32.to_le_bytes());
        assert_eq!(
            RenderOpDecoder::decode_all(&bad_ver),
            Err(RenderOpDecodeError::UnsupportedVersion(99))
        );

        let mut enc = RenderOpEncoder::new();
        enc.push(&RenderOp::SetOpacity {
            node_id: 1,
            opacity: 0.5,
        });
        let mut bytes = enc.finish();
        bytes.pop();
        assert!(matches!(
            RenderOpDecoder::decode_all(&bytes),
            Err(RenderOpDecodeError::Truncated { .. })
        ));
    }

    #[test]
    fn golden_wire_bytes_match_dart() {
        let mut enc = RenderOpEncoder::new();
        enc.push(&RenderOp::CreateNode {
            node_id: 1,
            kind: RenderNodeKind::View,
        });
        enc.push(&RenderOp::SetBackgroundColor {
            node_id: 1,
            color: [7, 193, 96, 255],
        });
        enc.push(&RenderOp::SetOpacity {
            node_id: 1,
            opacity: 0.5,
        });
        enc.push(&RenderOp::SetRoot { node_id: 1 });
        let expected: &[u8] = &[
            0x54, 0x53, 0x52, 0x4F, 0x01, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00,
            0x01, 0x01, 0x00, 0x00, 0x00, 0x01,
            0x24, 0x01, 0x00, 0x00, 0x00, 0x07, 0xC1, 0x60, 0xFF,
            0x22, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3F,
            0x03, 0x01, 0x00, 0x00, 0x00,
        ];
        assert_eq!(enc.finish().as_slice(), expected);
    }
}
