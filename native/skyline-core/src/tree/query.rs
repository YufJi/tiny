//! Read-only page queries: hit-testing, gesture axes, scrollable lookup, `measure`, `getComputedStyle`, and DevTools `inspect_tree`.

use std::collections::HashMap;

use crate::hit_test::hit_test_tree;
use crate::ops::{GestureTarget, HitTestResult, InspectSkylineNode, NodeRect};
use crate::render_op::NodeId;
use crate::style::{display_name, format_computed_style};
use super::attrs::is_truthy_attr;
use super::node::ShadowNodeKind;
use super::SkylinePage;

impl SkylinePage {
    /// O(1) lookup of a laid-out node's `(width, height)` by numeric `NodeId`.
    pub fn node_box_size(&self, node_id: NodeId) -> Option<(f32, f32)> {
        let str_id = self.num_to_str.get(&node_id)?;
        let node = self.nodes.get(str_id)?;
        Some((node.width, node.height))
    }
    pub fn find_scrollable_at(
        &mut self,
        viewport_x: f32,
        viewport_y: f32,
        allow_x: bool,
        allow_y: bool,
    ) -> Option<String> {
        let hit = self.hit_test(viewport_x, viewport_y)?;
        for id in hit.path {
            if let Some(node) = self.nodes.get(&id) {
                if node.tag == "scroll-view"
                    && ((allow_x && node.allows_scroll_x() && node.content_width > node.width + 0.5)
                        || (allow_y && node.allows_scroll_y() && node.content_height > node.height + 0.5))
                {
                    return Some(id);
                }
            }
        }
        None
    }

    /// Track which `<input>` / `<textarea>` currently holds host focus.

    pub fn gesture_axes_at(&mut self, viewport_x: f32, viewport_y: f32) -> u32 {
        let Some(hit) = self.hit_test(viewport_x, viewport_y) else {
            return 0;
        };
        let mut mask = 0u32;
        for g in &hit.gestures {
            match g.kind.as_str() {
                "pan" => mask |= 0b011,
                "horizontal-drag" => mask |= 0b001,
                "vertical-drag" => mask |= 0b010,
                "scale" => mask |= 0b100,
                _ => {}
            }
        }
        mask
    }

    /// Hit-test viewport coordinates `(x, y)` against the laid-out Skyline tree.
    pub fn hit_test(&mut self, viewport_x: f32, viewport_y: f32) -> Option<HitTestResult> {
        self.ensure_layout();
        let root = self.last_hit_tree.as_ref()?;
        let raw = hit_test_tree(root, viewport_x, viewport_y, self.scroll_top)?;
        let target = self.nodes.get(&raw.target_id)?;
        let gestures: Vec<GestureTarget> = raw
            .path
            .iter()
            .filter_map(|id| self.nodes.get(id)?.to_gesture_target())
            .collect();
        let disabled = raw.path.iter().any(|id| {
            self.nodes.get(id).map_or(false, |n| {
                n.tag == "button"
                    && (n.attributes.get("disabled").map(is_truthy_attr).unwrap_or(false)
                        || n.classes.iter().any(|c| c.name == "wx-button-disabled"))
            })
        });
        Some(HitTestResult {
            target_id: target.id.clone(),
            tag: target.tag.clone(),
            dom_id: target.dom_id.clone(),
            dataset: target.dataset.clone(),
            local_x: raw.local_x,
            local_y: raw.local_y,
            page_x: viewport_x,
            page_y: viewport_y + self.scroll_top,
            rect: target.node_rect(self.scroll_top),
            path: raw.path,
            gestures,
            disabled,
        })
    }

    /// Measure bounding rects for a batch of shared node IDs (`SelectorQuery.boundingClientRect`).
    pub fn measure(&mut self, ids: &[String]) -> HashMap<String, NodeRect> {
        self.ensure_layout();
        let mut out = HashMap::new();
        for id in ids {
            if let Some(node) = self.nodes.get(id) {
                out.insert(id.clone(), node.node_rect(self.scroll_top));
            }
        }
        out
    }

    /// Return computed CSS properties for one node (`SelectorQuery.fields({ computedStyle })`).
    pub fn get_computed_style(
        &mut self,
        id: &str,
        properties: &[String],
    ) -> HashMap<String, String> {
        self.ensure_layout();
        let Some(node) = self.nodes.get(id) else {
            return HashMap::new();
        };
        let Some(props) = &node.computed_props else {
            return HashMap::new();
        };
        format_computed_style(props, &node.visual, node.width, node.height, properties)
    }

    /// Inspect the composed Skyline node tree with laid-out rects for DevTools / tests.
    pub fn inspect_tree(&mut self) -> Option<InspectSkylineNode> {
        self.ensure_layout();
        let root_id = self.root_id.clone()?;
        self.inspect_node(&root_id)
    }

    fn inspect_node(&self, node_id: &str) -> Option<InspectSkylineNode> {
        let node = self.nodes.get(node_id)?;
        let children = node
            .children
            .iter()
            .filter_map(|cid| self.inspect_node(cid))
            .collect();
        Some(InspectSkylineNode {
            id: node.id.clone(),
            node_type: match node.kind {
                ShadowNodeKind::Element => "element",
                ShadowNodeKind::Text => "text",
                ShadowNodeKind::Fragment => "fragment",
            }
            .to_string(),
            tag: node.tag.clone(),
            dom_id: node.dom_id.clone(),
            classes: node.classes.iter().map(|c| c.name.clone()).collect(),
            text: if node.kind == ShadowNodeKind::Text {
                Some(node.text.clone())
            } else {
                None
            },
            rect: node.node_rect(self.scroll_top),
            display: display_name(&node.visual.display).to_string(),
            children,
        })
    }
}
