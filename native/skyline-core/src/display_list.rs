//! DisplayList paint command generation for Skyline pages.

use float_pigment_css::typing::{Display, Overflow, Visibility};
use serde::{Deserialize, Serialize};

use crate::style::{
    GradientStop, LengthOrPercent, PaintBorders, PaintFill, ResolvedTransformOp,
    ResolvedVisualStyle,
};

/// 2D affine matrix `[a, b, c, d, e, f]` matching Canvas2D `ctx.transform(a, b, c, d, e, f)`.
pub type Matrix2D = [f32; 6];

pub const IDENTITY_MATRIX: Matrix2D = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];

pub fn mul_matrix(m1: Matrix2D, m2: Matrix2D) -> Matrix2D {
    [
        m1[0] * m2[0] + m1[2] * m2[1],
        m1[1] * m2[0] + m1[3] * m2[1],
        m1[0] * m2[2] + m1[2] * m2[3],
        m1[1] * m2[2] + m1[3] * m2[3],
        m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
        m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
    ]
}

pub fn invert_matrix(m: Matrix2D) -> Option<Matrix2D> {
    let det = m[0] * m[3] - m[1] * m[2];
    if det.abs() < 1e-6 {
        return None;
    }
    let inv = 1.0 / det;
    Some([
        m[3] * inv,
        -m[1] * inv,
        -m[2] * inv,
        m[0] * inv,
        (m[2] * m[5] - m[3] * m[4]) * inv,
        (m[1] * m[4] - m[0] * m[5]) * inv,
    ])
}

pub fn apply_matrix(m: Matrix2D, x: f32, y: f32) -> (f32, f32) {
    (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
}

/// Evaluate CSS `transform` + `transform-origin` around an element's box `(x, y, width, height)`.
pub fn compute_element_transform(
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    ops: &[ResolvedTransformOp],
    origin: (LengthOrPercent, LengthOrPercent),
) -> Option<Matrix2D> {
    if ops.is_empty() {
        return None;
    }
    let ox = x + origin.0.resolve(width);
    let oy = y + origin.1.resolve(height);
    let mut m = [1.0, 0.0, 0.0, 1.0, ox, oy];
    for op in ops {
        let step = match *op {
            ResolvedTransformOp::Matrix(mat) => mat,
            ResolvedTransformOp::Translate(tx, ty) => {
                [1.0, 0.0, 0.0, 1.0, tx.resolve(width), ty.resolve(height)]
            }
            ResolvedTransformOp::Scale(sx, sy) => [sx, 0.0, 0.0, sy, 0.0, 0.0],
            ResolvedTransformOp::RotateRad(rad) => {
                let c = rad.cos();
                let s = rad.sin();
                [c, s, -s, c, 0.0, 0.0]
            }
            ResolvedTransformOp::SkewRad(ax, ay) => [1.0, ay.tan(), ax.tan(), 1.0, 0.0, 0.0],
        };
        m = mul_matrix(m, step);
    }
    m = mul_matrix(m, [1.0, 0.0, 0.0, 1.0, -ox, -oy]);
    Some(m)
}

/// Resolve the 4 corner radii `[tl, tr, br, bl]` in pixels, clamped to half the shorter side.
pub fn resolve_radii(
    radii: [LengthOrPercent; 4],
    width: f32,
    height: f32,
) -> [f32; 4] {
    let reference = width.min(height).max(0.0);
    let max_r = reference * 0.5;
    [
        radii[0].resolve(reference).clamp(0.0, max_r),
        radii[1].resolve(reference).clamp(0.0, max_r),
        radii[2].resolve(reference).clamp(0.0, max_r),
        radii[3].resolve(reference).clamp(0.0, max_r),
    ]
}

/// One styled inline run inside a Skyline `<text>` rich paragraph.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RichTextRun {
    pub text: String,
    pub color: [u8; 4],
    pub font_size: f32,
    pub font_weight: String,
    pub font_style: String,
    pub font_family: String,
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

/// Visual metadata for a Skyline `<input>` or `<textarea>` native leaf.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InputPaintInfo {
    pub value: String,
    pub placeholder: String,
    pub placeholder_color: [u8; 4],
    pub password: bool,
    pub multiline: bool,
    pub disabled: bool,
    pub focused: bool,
    pub input_type: String,
}

/// Visual metadata for a native texture/view slot (`<canvas>`, `<video>`, `<map>`, `<web-view>`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeSlotInfo {
    pub tag: String,
    pub canvas_id: String,
    pub src: String,
}

/// One Canvas2D / CoreGraphics / Skia friendly paint instruction.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PaintCommand {
    Save,
    Restore,
    SetOpacity {
        opacity: f32,
    },
    Transform {
        matrix: Matrix2D,
    },
    ClipRect {
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        radii: [f32; 4],
    },
    DrawBoxShadow {
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        radii: [f32; 4],
        offset_x: f32,
        offset_y: f32,
        blur: f32,
        spread: f32,
        color: [u8; 4],
        inset: bool,
    },
    DrawRect {
        node_id: String,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        radii: [f32; 4],
        #[serde(skip_serializing_if = "Option::is_none")]
        fill: Option<PaintFill>,
        #[serde(skip_serializing_if = "Option::is_none")]
        borders: Option<PaintBorders>,
    },
    DrawText {
        node_id: String,
        text: String,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        color: [u8; 4],
        font_size: f32,
        font_weight: String,
        font_style: String,
        font_family: String,
        line_height: f32,
        text_align: String,
        ellipsis: bool,
        nowrap: bool,
    },
    DrawRichText {
        node_id: String,
        runs: Vec<RichTextRun>,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        line_height: f32,
        text_align: String,
        max_lines: Option<u32>,
        ellipsis: bool,
        nowrap: bool,
    },
    DrawImage {
        node_id: String,
        src: String,
        mode: String,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        radii: [f32; 4],
        src_rect: [f32; 4],
        dst_rect: [f32; 4],
        natural_width: f32,
        natural_height: f32,
    },
    DrawInput {
        node_id: String,
        value: String,
        placeholder: String,
        placeholder_color: [u8; 4],
        color: [u8; 4],
        font_size: f32,
        font_weight: String,
        font_family: String,
        text_align: String,
        password: bool,
        multiline: bool,
        disabled: bool,
        focused: bool,
        input_type: String,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
    },
    DrawNativeSlot {
        node_id: String,
        tag: String,
        x: f32,
        y: f32,
        width: f32,
        height: f32,
        radii: [f32; 4],
        canvas_id: String,
        src: String,
    },
}

/// Complete painted frame emitted by `SkylinePage::layout_and_paint`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisplayList {
    pub width: f32,
    pub height: f32,
    pub content_height: f32,
    pub scroll_top: f32,
    pub commands: Vec<PaintCommand>,
}

/// Layout & visual box snapshot used by both the painter and hit-tester.
#[derive(Debug, Clone)]
pub struct PaintNodeSnapshot {
    pub id: String,
    pub tag: String,
    pub is_text: bool,
    pub text: String,
    pub rich_runs: Vec<RichTextRun>,
    pub max_lines: Option<u32>,
    pub image_src: Option<String>,
    pub image_mode: String,
    pub image_natural_size: (f32, f32),
    pub input_info: Option<InputPaintInfo>,
    pub native_slot_info: Option<NativeSlotInfo>,
    pub is_sticky_header: bool,
    pub is_scroll_view: bool,
    pub allows_scroll_x: bool,
    pub allows_scroll_y: bool,
    pub scroll_left: f32,
    pub scroll_top: f32,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub visual: ResolvedVisualStyle,
    pub children: Vec<PaintNodeSnapshot>,
}

impl PaintNodeSnapshot {
    pub fn should_clip(&self) -> bool {
        if self.is_scroll_view || self.tag == "image" {
            return true;
        }
        matches!(
            self.visual.overflow_x,
            Overflow::Hidden | Overflow::Scroll | Overflow::Auto
        ) || matches!(
            self.visual.overflow_y,
            Overflow::Hidden | Overflow::Scroll | Overflow::Auto
        )
    }

    pub fn has_visible_border(&self) -> bool {
        let b = &self.visual.borders;
        b.top.width > 0.0 || b.right.width > 0.0 || b.bottom.width > 0.0 || b.left.width > 0.0
    }

    pub fn resolved_fill(&self) -> Option<PaintFill> {
        if let Some((angle_deg, ref stops)) = self.visual.background_gradient {
            return Some(PaintFill::LinearGradient {
                angle_deg,
                stops: stops.clone(),
            });
        }
        if self.visual.background_color[3] > 0 {
            return Some(PaintFill::Solid {
                color: self.visual.background_color,
            });
        }
        None
    }

    /// Children ordered by CSS stacking (`z-index < 0`, `z-index == 0 / auto`, `z-index > 0`),
    /// preserving DOM order within equal z-index values.
    pub fn sorted_child_indices(&self) -> Vec<usize> {
        let mut indices: Vec<usize> = (0..self.children.len()).collect();
        indices.sort_by_key(|&i| {
            let child = &self.children[i];
            if child.visual.has_z_index {
                child.visual.z_index
            } else if child.is_sticky_header {
                1000
            } else {
                0
            }
        });
        indices
    }

    /// Translate this snapshot and its entire descendant subtree by `(dx, dy)`.
    pub fn translate_subtree(&mut self, dx: f32, dy: f32) {
        if dx.abs() < 1e-4 && dy.abs() < 1e-4 {
            return;
        }
        self.x += dx;
        self.y += dy;
        for child in &mut self.children {
            child.translate_subtree(dx, dy);
        }
    }
}

pub fn build_display_list(
    root: &PaintNodeSnapshot,
    width: f32,
    height: f32,
    content_height: f32,
    scroll_top: f32,
) -> DisplayList {
    let mut commands = Vec::new();
    if scroll_top != 0.0 {
        commands.push(PaintCommand::Save);
        commands.push(PaintCommand::Transform {
            matrix: [1.0, 0.0, 0.0, 1.0, 0.0, -scroll_top],
        });
    }
    paint_node(root, &mut commands);
    if scroll_top != 0.0 {
        commands.push(PaintCommand::Restore);
    }
    DisplayList {
        width,
        height,
        content_height,
        scroll_top,
        commands,
    }
}

/// Like `build_display_list`, but skips every `<scroll-view>` subtree. The
/// Flutter render path overlays its own Sliver list for those regions.
pub fn build_display_list_without_scroll_views(
    root: &PaintNodeSnapshot,
    width: f32,
    height: f32,
    content_height: f32,
    scroll_top: f32,
) -> DisplayList {
    let mut commands = Vec::new();
    if scroll_top != 0.0 {
        commands.push(PaintCommand::Save);
        commands.push(PaintCommand::Transform {
            matrix: [1.0, 0.0, 0.0, 1.0, 0.0, -scroll_top],
        });
    }
    paint_node_inner(root, &mut commands, true);
    if scroll_top != 0.0 {
        commands.push(PaintCommand::Restore);
    }
    DisplayList {
        width,
        height,
        content_height,
        scroll_top,
        commands,
    }
}

fn paint_node(node: &PaintNodeSnapshot, commands: &mut Vec<PaintCommand>) {
    paint_node_inner(node, commands, false)
}

fn paint_node_inner(
    node: &PaintNodeSnapshot,
    commands: &mut Vec<PaintCommand>,
    skip_scroll_views: bool,
) {
    if matches!(node.visual.display, Display::None) {
        return;
    }
    if skip_scroll_views && node.is_scroll_view {
        return;
    }

    let transform = compute_element_transform(
        node.x,
        node.y,
        node.width,
        node.height,
        &node.visual.transforms,
        node.visual.transform_origin,
    );
    let needs_opacity = node.visual.opacity < 0.999;
    let needs_clip = !node.is_text && node.should_clip();
    let needs_save = transform.is_some() || needs_opacity || needs_clip;

    if needs_save {
        commands.push(PaintCommand::Save);
        if let Some(matrix) = transform {
            commands.push(PaintCommand::Transform { matrix });
        }
        if needs_opacity {
            commands.push(PaintCommand::SetOpacity {
                opacity: node.visual.opacity,
            });
        }
    }

    let visible = matches!(node.visual.visibility, Visibility::Visible);
    let radii = resolve_radii(node.visual.border_radius, node.width, node.height);

    if visible {
        if node.is_text {
            if !node.text.is_empty() && node.visual.color[3] > 0 {
                commands.push(PaintCommand::DrawText {
                    node_id: node.id.clone(),
                    text: node.text.clone(),
                    x: node.x,
                    y: node.y,
                    width: node.width,
                    height: node.height,
                    color: node.visual.color,
                    font_size: node.visual.font_size,
                    font_weight: node.visual.font_weight.clone(),
                    font_style: node.visual.font_style.clone(),
                    font_family: node.visual.font_family.clone(),
                    line_height: node.visual.line_height,
                    text_align: node.visual.text_align.clone(),
                    ellipsis: node.visual.ellipsis,
                    nowrap: node.visual.nowrap,
                });
            }
        } else {
            // 1. Outer box shadows (drawn before background/border).
            for shadow in &node.visual.box_shadows {
                if !shadow.inset && shadow.color[3] > 0 {
                    commands.push(PaintCommand::DrawBoxShadow {
                        x: node.x,
                        y: node.y,
                        width: node.width,
                        height: node.height,
                        radii,
                        offset_x: shadow.offset_x,
                        offset_y: shadow.offset_y,
                        blur: shadow.blur,
                        spread: shadow.spread,
                        color: shadow.color,
                        inset: false,
                    });
                }
            }

            // 2. Background & borders.
            let fill = node.resolved_fill();
            let borders = if node.has_visible_border() {
                Some(node.visual.borders.clone())
            } else {
                None
            };
            if fill.is_some() || borders.is_some() {
                commands.push(PaintCommand::DrawRect {
                    node_id: node.id.clone(),
                    x: node.x,
                    y: node.y,
                    width: node.width,
                    height: node.height,
                    radii,
                    fill,
                    borders,
                });
            }

            // 2b. Image element content (`<image src="..." mode="..." />`).
            if let Some(src) = &node.image_src {
                if !src.is_empty() && node.width > 0.0 && node.height > 0.0 {
                    let (nat_w, nat_h) = node.image_natural_size;
                    let (src_rect, dst_rect) = compute_image_rects(
                        &node.image_mode,
                        node.width,
                        node.height,
                        nat_w,
                        nat_h,
                    );
                    commands.push(PaintCommand::DrawImage {
                        node_id: node.id.clone(),
                        src: src.clone(),
                        mode: node.image_mode.clone(),
                        x: node.x,
                        y: node.y,
                        width: node.width,
                        height: node.height,
                        radii,
                        src_rect,
                        dst_rect,
                        natural_width: nat_w,
                        natural_height: nat_h,
                    });
                }
            }

            // 2c. Rich inline `<text>` paragraph runs (supports nested `<span>`/`<text>` + `max-lines`).
            if !node.rich_runs.is_empty() {
                commands.push(PaintCommand::DrawRichText {
                    node_id: node.id.clone(),
                    runs: node.rich_runs.clone(),
                    x: node.x,
                    y: node.y,
                    width: node.width,
                    height: node.height,
                    line_height: node.visual.line_height,
                    text_align: node.visual.text_align.clone(),
                    max_lines: node.max_lines,
                    ellipsis: node.visual.ellipsis || node.max_lines.is_some(),
                    nowrap: node.visual.nowrap,
                });
            }

            // 2d. Native `<input>` / `<textarea>` text value or placeholder.
            if let Some(input) = &node.input_info {
                commands.push(PaintCommand::DrawInput {
                    node_id: node.id.clone(),
                    value: input.value.clone(),
                    placeholder: input.placeholder.clone(),
                    placeholder_color: input.placeholder_color,
                    color: node.visual.color,
                    font_size: node.visual.font_size,
                    font_weight: node.visual.font_weight.clone(),
                    font_family: node.visual.font_family.clone(),
                    text_align: node.visual.text_align.clone(),
                    password: input.password,
                    multiline: input.multiline,
                    disabled: input.disabled,
                    focused: input.focused,
                    input_type: input.input_type.clone(),
                    x: node.x,
                    y: node.y,
                    width: node.width,
                    height: node.height,
                });
            }

            // 2e. Native texture/view slot (`<canvas>`, `<video>`, `<map>`, `<web-view>`).
            if let Some(slot) = &node.native_slot_info {
                commands.push(PaintCommand::DrawNativeSlot {
                    node_id: node.id.clone(),
                    tag: slot.tag.clone(),
                    x: node.x,
                    y: node.y,
                    width: node.width,
                    height: node.height,
                    radii,
                    canvas_id: slot.canvas_id.clone(),
                    src: slot.src.clone(),
                });
            }

            // 3. Inset box shadows.
            for shadow in &node.visual.box_shadows {
                if shadow.inset && shadow.color[3] > 0 {
                    commands.push(PaintCommand::DrawBoxShadow {
                        x: node.x,
                        y: node.y,
                        width: node.width,
                        height: node.height,
                        radii,
                        offset_x: shadow.offset_x,
                        offset_y: shadow.offset_y,
                        blur: shadow.blur,
                        spread: shadow.spread,
                        color: shadow.color,
                        inset: true,
                    });
                }
            }
        }
    }

    if needs_clip {
        commands.push(PaintCommand::ClipRect {
            x: node.x,
            y: node.y,
            width: node.width,
            height: node.height,
            radii,
        });
    }

    let has_scroll_offset = node.is_scroll_view && (node.scroll_left != 0.0 || node.scroll_top != 0.0);
    if has_scroll_offset {
        commands.push(PaintCommand::Save);
        commands.push(PaintCommand::Transform {
            matrix: [1.0, 0.0, 0.0, 1.0, -node.scroll_left, -node.scroll_top],
        });
    }

    for idx in node.sorted_child_indices() {
        paint_node_inner(&node.children[idx], commands, skip_scroll_views);
    }

    if has_scroll_offset {
        commands.push(PaintCommand::Restore);
    }

    if needs_save {
        commands.push(PaintCommand::Restore);
    }
}

#[allow(dead_code)]
fn _gradient_stop_check(_s: &GradientStop) {}
