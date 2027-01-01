//! Composed ShadowTree owning `float-pigment-forest` layout nodes and `float-pigment-css` styles (Layer 3).
//!
//! Submodule layout:
//! - `node`: `ShadowNode` entity & per-node queries
//! - `attrs`: pure JSON attribute, WXML whitespace/entity, and font helpers
//! - `mutate`: `SkylineOp` dispatch, child-list mutations, and host-driven state mutators
//! - `style_pass`: CSS cascade, `::before`/`::after` pseudo-elements, placeholder styles
//! - `layout_pass`: `float-pigment-forest` layout, Dart measure bridge, grid/swiper/sticky/scroll/fixed passes
//! - `materialize`: `MaterializedNode` projection and binary `RenderOp` diff commit
//! - `animations`: `@keyframes`, implicit `transition`, and `this.animate` scroll/timed playback
//! - `query`: `hit_test`, `gesture_axes_at`, `measure`, `get_computed_style`, `inspect_tree`

mod animations;
mod attrs;
mod layout_pass;
mod materialize;
mod mutate;
mod node;
mod query;
mod style_pass;

use std::collections::{HashMap, HashSet};
use std::sync::Arc;

use crate::animation::{ActiveTransition, ViewAnimationRequest};
use crate::hit_test::HitTestNode;
use crate::layout::fallback_measure_text;
use crate::ops::{
    SkylineFeatureFlags, SkylineViewport, StyleSheetInput, TextMeasureRequest, TextMeasureResult,
};
use crate::render_commit::RenderCommitTracker;
use crate::render_op::NodeId;
use crate::style::{BincodeStyleSheetInput, StyleEngine};
use animations::{ActiveScrollAnimation, ActiveTimedViewAnimation};
use attrs::SaturatingSubF32;
use node::ShadowNode;

pub use node::{
    listener_bit_for_event, ShadowNodeKind, LISTENER_DRAGGING, LISTENER_DRAG_END,
    LISTENER_DRAG_START, LISTENER_REFRESHER_ABORT, LISTENER_REFRESHER_PULLING,
    LISTENER_REFRESHER_REFRESH, LISTENER_REFRESHER_RESTORE, LISTENER_SCROLL, LISTENER_SCROLL_END,
    LISTENER_SCROLL_LOWER, LISTENER_SCROLL_START, LISTENER_SCROLL_UPPER, LISTENER_TOUCH_MOVE,
};

/// Observability counters for the latest `ensure_styles` and `commit_render_ops` passes.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct SkylineCommitStats {
    pub total_commits: u64,
    pub incremental_commits: u64,
    pub full_commits: u64,
    pub last_materialized_nodes: usize,
    pub last_restyled_nodes: usize,
}

/// Host-provided text measurer (fallback / test harness).
pub type TextMeasurer = Arc<dyn Fn(&TextMeasureRequest) -> TextMeasureResult + Send + Sync>;

pub struct SkylinePage {
    style_engine: StyleEngine,
    viewport: SkylineViewport,
    scroll_top: f32,
    root_id: Option<String>,
    nodes: HashMap<String, ShadowNode>,
    next_numeric_id: u32,
    str_to_num: HashMap<String, NodeId>,
    num_to_str: HashMap<NodeId, String>,
    commit_tracker: RenderCommitTracker,
    layout_epoch: u64,
    transitions: HashMap<String, Vec<ActiveTransition>>,
    scroll_animations: HashMap<String, ActiveScrollAnimation>,
    timed_view_animations: HashMap<String, ActiveTimedViewAnimation>,
    pending_view_animations: Vec<ViewAnimationRequest>,
    last_visual_state: HashMap<String, (f32, [u8; 4])>,
    last_tick_us: u64,
    text_measurer: TextMeasurer,
    focused_input_id: Option<String>,
    last_hit_tree: Option<HitTestNode>,
    dirty: bool,
    /// Styles need recalculation before layout/commit.
    styles_dirty: bool,
    /// True when a full-tree style cascade is required (structural/stylesheet/viewport change).
    full_style_needed: bool,
    /// Subtree roots needing incremental style recalculation (`id -> include_descendants`).
    dirty_style_roots: HashMap<String, bool>,
    /// Layout/style is fresh but the hit-test snapshot (scroll offsets, sticky headers)
    /// needs a cheap re-collect without re-running CSS/layout.
    paint_dirty: bool,
    /// Forces a full Dart text-measure + forest descendant relayout on the next
    /// `calculate_layout_for_dart` pass (cleared once complete; pure `SetText` keeps it false).
    full_dart_layout_needed: bool,
    /// True whenever tree structure, styles, text, or props changed since the last
    /// `commit_render_ops()` call; allows O(1) early-out on idle VSync frames.
    commit_dirty: bool,
    /// True when full-tree materialization/reconciliation is required (structure, root,
    /// fixed-hoist, pseudo-element add/remove, display/visibility cascade).
    full_commit_needed: bool,
    /// Specific node IDs whose materialized props changed since last commit (O(K) path).
    dirty_commit_nodes: HashSet<String>,
    /// Nodes currently having an active CSS `@keyframes` animation (O(1) idle `tick_animations`).
    animated_keyframe_nodes: HashSet<String>,
    /// True when a `<scroll-view>` has a pending `scroll-top`/`scroll-left`/`scroll-into-view`.
    has_pending_programmatic_scroll: bool,
    /// True once at least one `SetListenerStats` op has been received for this page.
    has_listener_stats: bool,
    /// Viewport dimensions used by the last `calculate_layout_for_dart` pass.
    last_dart_layout_viewport: Option<(f32, f32)>,
    /// Latest style & commit complexity stats for diagnostics and perf-invariant tests.
    commit_stats: SkylineCommitStats,
}


impl SkylinePage {
    pub fn new(viewport: SkylineViewport, feature_flags: SkylineFeatureFlags) -> Self {
        Self {
            style_engine: StyleEngine::new(feature_flags),
            viewport,
            scroll_top: 0.0,
            root_id: None,
            nodes: HashMap::new(),
            next_numeric_id: 1,
            str_to_num: HashMap::new(),
            num_to_str: HashMap::new(),
            commit_tracker: RenderCommitTracker::new(),
            layout_epoch: 1,
            transitions: HashMap::new(),
            scroll_animations: HashMap::new(),
            timed_view_animations: HashMap::new(),
            pending_view_animations: Vec::new(),
            last_visual_state: HashMap::new(),
            last_tick_us: 0,
            text_measurer: Arc::new(fallback_measure_text),
            focused_input_id: None,
            last_hit_tree: None,
            dirty: true,
            styles_dirty: true,
            full_style_needed: true,
            dirty_style_roots: HashMap::new(),
            paint_dirty: true,
            full_dart_layout_needed: true,
            commit_dirty: true,
            full_commit_needed: true,
            dirty_commit_nodes: HashSet::new(),
            animated_keyframe_nodes: HashSet::new(),
            has_pending_programmatic_scroll: false,
            has_listener_stats: false,
            last_dart_layout_viewport: None,
            commit_stats: SkylineCommitStats::default(),
        }
    }

    fn alloc_numeric_id(&mut self, str_id: &str) -> NodeId {
        if let Some(&existing) = self.str_to_num.get(str_id) {
            return existing;
        }
        let id = self.next_numeric_id;
        self.next_numeric_id = self.next_numeric_id.saturating_add(1).max(1);
        self.str_to_num.insert(str_id.to_owned(), id);
        self.num_to_str.insert(id, str_id.to_owned());
        id
    }

    pub fn numeric_id(&self, str_id: &str) -> Option<NodeId> {
        self.str_to_num.get(str_id).copied()
    }

    pub fn string_id(&self, num_id: NodeId) -> Option<&str> {
        self.num_to_str.get(&num_id).map(String::as_str)
    }

    pub fn root_numeric_id(&self) -> Option<NodeId> {
        self.root_id.as_deref().and_then(|id| self.numeric_id(id))
    }

    pub fn commit_stats(&self) -> SkylineCommitStats {
        self.commit_stats
    }

    /// Returns `true` if `node_id` (or synthetic pages without `SetListenerStats`) listens
    /// for any bit in `event_mask`. Used by `skyline-ffi` to drop unheard high-frequency
    /// scroll/drag/refresher events before waking Swift/Kotlin/JS threads.
    pub fn should_dispatch_node_event(&self, node_id: NodeId, event_mask: u32) -> bool {
        if !self.has_listener_stats || event_mask == 0 {
            return true;
        }
        let Some(str_id) = self.num_to_str.get(&node_id) else {
            return false;
        };
        let Some(node) = self.nodes.get(str_id) else {
            return false;
        };
        (node.listener_mask & event_mask) != 0
    }

    /// Returns `true` if a `ScrollChangeEvent` on `node_id` needs to be serialized and
    /// dispatched to JS (either `scroll` is bound, or a bound upper/lower threshold fired).
    pub fn should_dispatch_scroll_change(
        &self,
        node_id: NodeId,
        hit_upper: bool,
        hit_lower: bool,
    ) -> bool {
        if !self.has_listener_stats {
            return true;
        }
        let Some(str_id) = self.num_to_str.get(&node_id) else {
            return false;
        };
        let Some(node) = self.nodes.get(str_id) else {
            return false;
        };
        let mask = node.listener_mask;
        (mask & LISTENER_SCROLL) != 0
            || (hit_upper && (mask & LISTENER_SCROLL_UPPER) != 0)
            || (hit_lower && (mask & LISTENER_SCROLL_LOWER) != 0)
    }

    pub(super) fn mark_dirty(&mut self) {
        self.dirty = true;
        self.styles_dirty = true;
        self.full_style_needed = true;
        self.dirty_style_roots.clear();
        self.paint_dirty = true;
        self.full_dart_layout_needed = true;
        self.commit_dirty = true;
        self.full_commit_needed = true;
        self.dirty_commit_nodes.clear();
        self.layout_epoch = self.layout_epoch.wrapping_add(1);
    }

    pub(super) fn mark_node_style_dirty(&mut self, id: &str, include_descendants: bool) {
        self.styles_dirty = true;
        self.paint_dirty = true;
        self.commit_dirty = true;
        if !self.full_style_needed {
            let entry = self
                .dirty_style_roots
                .entry(id.to_owned())
                .or_insert(include_descendants);
            if include_descendants {
                *entry = true;
            }
        }
        if !self.full_commit_needed {
            self.dirty_commit_nodes.insert(id.to_owned());
        }
    }

    pub(super) fn mark_node_commit_dirty(&mut self, id: &str) {
        self.paint_dirty = true;
        self.commit_dirty = true;
        if !self.full_commit_needed {
            self.dirty_commit_nodes.insert(id.to_owned());
        }
    }

    pub fn set_text_measurer(&mut self, measurer: TextMeasurer) {
        self.text_measurer = measurer;
        self.mark_dirty();
    }

    pub fn set_viewport(&mut self, viewport: SkylineViewport) {
        if self.viewport != viewport {
            self.viewport = viewport;
            self.mark_dirty();
        }
    }

    pub fn viewport(&self) -> &SkylineViewport {
        &self.viewport
    }

    pub fn set_feature_flags(&mut self, flags: SkylineFeatureFlags) {
        self.style_engine.set_feature_flags(flags);
        self.mark_dirty();
    }

    pub fn feature_flags(&self) -> &SkylineFeatureFlags {
        self.style_engine.feature_flags()
    }

    pub fn set_scroll_top(&mut self, scroll_top: f32) {
        let max_scroll = self.content_height().saturating_sub_f32(self.viewport.height);
        let next = scroll_top.clamp(0.0, max_scroll);
        if (next - self.scroll_top).abs() > 0.001 {
            self.scroll_top = next;
            self.paint_dirty = true;
        }
    }

    pub fn scroll_top(&self) -> f32 {
        self.scroll_top
    }

    pub fn content_height(&self) -> f32 {
        self.root_id
            .as_ref()
            .and_then(|id| self.nodes.get(id))
            .map(|n| n.height.max(self.viewport.height))
            .unwrap_or(self.viewport.height)
    }

    pub fn append_style_sheet(&mut self, sheet: StyleSheetInput) {
        self.style_engine.append_style_sheet(sheet);
        self.mark_dirty();
    }

    pub fn append_style_sheet_bincode(&mut self, sheet: BincodeStyleSheetInput) {
        self.style_engine.append_style_sheet_bincode(sheet);
        self.mark_dirty();
    }

    pub fn clear_style_sheets(&mut self) {
        self.style_engine.clear_style_sheets();
        self.mark_dirty();
    }

}
