//! Reverse paint-order hit testing for Skyline pages.

use float_pigment_css::typing::{Display, PointerEvents, Visibility};

use crate::display_list::{
    apply_matrix, compute_element_transform, invert_matrix, resolve_radii, PaintNodeSnapshot,
};

/// Raw hit-test match before enriching with DOM id and dataset from `ShadowTree`.
#[derive(Debug, Clone)]
pub struct RawHitMatch {
    pub target_id: String,
    pub local_x: f32,
    pub local_y: f32,
    pub path: Vec<String>,
}

/// Test point `(x, y)` in viewport coordinates (accounting for vertical `scroll_top`).
pub fn hit_test_tree(
    root: &PaintNodeSnapshot,
    viewport_x: f32,
    viewport_y: f32,
    scroll_top: f32,
) -> Option<RawHitMatch> {
    let page_x = viewport_x;
    let page_y = viewport_y + scroll_top;
    let mut path = Vec::new();
    let hit = hit_test_node(root, page_x, page_y, &mut path)?;
    Some(hit)
}

fn point_in_rounded_rect(
    px: f32,
    py: f32,
    x: f32,
    y: f32,
    width: f32,
    height: f32,
    radii: [f32; 4],
) -> bool {
    if px < x || px > x + width || py < y || py > y + height {
        return false;
    }
    let check_corner = |cx: f32, cy: f32, r: f32| -> bool {
        if r <= 0.0 {
            return true;
        }
        let dx = px - cx;
        let dy = py - cy;
        dx * dx + dy * dy <= r * r
    };
    let [tl, tr, br, bl] = radii;
    if px < x + tl && py < y + tl && !check_corner(x + tl, y + tl, tl) {
        return false;
    }
    if px > x + width - tr && py < y + tr && !check_corner(x + width - tr, y + tr, tr) {
        return false;
    }
    if px > x + width - br && py > y + height - br && !check_corner(x + width - br, y + height - br, br) {
        return false;
    }
    if px < x + bl && py > y + height - bl && !check_corner(x + bl, y + height - bl, bl) {
        return false;
    }
    true
}

fn hit_test_node(
    node: &PaintNodeSnapshot,
    px: f32,
    py: f32,
    ancestors: &mut Vec<String>,
) -> Option<RawHitMatch> {
    if matches!(node.visual.display, Display::None) {
        return None;
    }

    // Apply inverse of the node's local transform so coordinates are in the node's box space.
    let (tx, ty) = if let Some(mat) = compute_element_transform(
        node.x,
        node.y,
        node.width,
        node.height,
        &node.visual.transforms,
        node.visual.transform_origin,
    ) {
        let inv = invert_matrix(mat)?;
        apply_matrix(inv, px, py)
    } else {
        (px, py)
    };

    let radii = resolve_radii(node.visual.border_radius, node.width, node.height);
    let inside = point_in_rounded_rect(tx, ty, node.x, node.y, node.width, node.height, radii);

    if node.should_clip() && !inside {
        return None;
    }

    if !node.is_text {
        ancestors.push(node.id.clone());
    }

    // Test children in reverse paint order (topmost z-index / latest sibling first).
    let (child_px, child_py) = if node.is_scroll_view {
        (tx + node.scroll_left, ty + node.scroll_top)
    } else {
        (tx, ty)
    };
    let order = node.sorted_child_indices();
    for &idx in order.iter().rev() {
        let child = &node.children[idx];
        if let Some(hit) = hit_test_node(child, child_px, child_py, ancestors) {
            return Some(hit);
        }
    }

    let can_hit_self = inside
        && matches!(node.visual.visibility, Visibility::Visible)
        && !matches!(node.visual.pointer_events, PointerEvents::None);

    if can_hit_self {
        if node.is_text {
            // Text hits resolve to their enclosing element, matching WXML/Skyline events.
            if let Some(parent_id) = ancestors.last().cloned() {
                let mut path = ancestors.clone();
                path.reverse();
                return Some(RawHitMatch {
                    target_id: parent_id,
                    local_x: tx - node.x,
                    local_y: ty - node.y,
                    path,
                });
            }
        } else {
            let mut path = ancestors.clone();
            path.reverse();
            ancestors.pop();
            return Some(RawHitMatch {
                target_id: node.id.clone(),
                local_x: tx - node.x,
                local_y: ty - node.y,
                path,
            });
        }
    }

    if !node.is_text {
        ancestors.pop();
    }
    None
}
