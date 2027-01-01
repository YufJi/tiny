//! Page-level animation driver: `@keyframes`, CSS `transition`, and imperative/scroll `this.animate`.

use crate::animation::{
    parse_transition_spec, parse_view_keyframes, sample_keyframe_animation,
    sample_view_animation_css, ActiveTransition, ClearViewAnimationRequest,
    NormalizedViewKeyframe, ViewAnimationRequest,
};
use crate::geometry::compute_element_transform_matrix;
use crate::render_op::{RenderOp, RenderOpEncoder};
use crate::style::parse_style_declarations;
use super::SkylinePage;

#[derive(Debug, Clone)]
pub(super) struct ActiveScrollAnimation {
    source_id: String,
    start_offset: f32,
    end_offset: f32,
    keyframes: Vec<NormalizedViewKeyframe>,
}

#[derive(Debug, Clone)]
pub(super) struct ActiveTimedViewAnimation {
    start_us: u64,
    duration_ms: f32,
    delay_ms: f32,
    fill_forwards: bool,
    keyframes: Vec<NormalizedViewKeyframe>,
}

/// One Skyline page context: owns its `StyleEngine`, `ShadowTree`, `float-pigment-forest` layout,
/// incremental binary `RenderOp` commit state, CSS `@keyframes` animations, and hit-testing state.

impl SkylinePage {
    pub fn has_scroll_animations(&self) -> bool {
        !self.scroll_animations.is_empty()
    }

    fn resolve_animation_node_id(&self, view_id: &str, selector: &str) -> Option<String> {
        if !view_id.is_empty() && self.nodes.contains_key(view_id) {
            return Some(view_id.to_string());
        }
        let sel = selector.trim();
        if let Some(dom_id) = sel.strip_prefix('#') {
            return self
                .nodes
                .values()
                .find(|n| n.dom_id == dom_id)
                .map(|n| n.id.clone());
        }
        if let Some(cls) = sel.strip_prefix('.') {
            return self
                .nodes
                .values()
                .find(|n| n.classes.iter().any(|c| c.name == cls))
                .map(|n| n.id.clone());
        }
        None
    }

    fn apply_animated_css(&mut self, target_id: &str, css: String) -> bool {
        let Some(node) = self.nodes.get_mut(target_id) else {
            return false;
        };
        if node.animated_style_raw == css {
            return false;
        }
        node.animated_style_raw = css;
        node.animated_styles = parse_style_declarations(&node.animated_style_raw);
        self.mark_node_style_dirty(target_id, false);
        true
    }

    /// Register a `this.animate(...)` animation (scroll-driven or time-based) on this page.
    pub fn play_view_animation(&mut self, req: ViewAnimationRequest) -> bool {
        let keyframes = parse_view_keyframes(&req.keyframes);
        if keyframes.is_empty() {
            return false;
        }
        let mut targets: Vec<String> = Vec::new();
        for vid in &req.view_ids {
            if let Some(resolved) = self.resolve_animation_node_id(vid, &req.selector) {
                if !targets.contains(&resolved) {
                    targets.push(resolved);
                }
            }
        }
        if targets.is_empty() && !req.selector.is_empty() {
            if let Some(resolved) = self.resolve_animation_node_id("", &req.selector) {
                targets.push(resolved);
            }
        }

        if let Some(scroll) = &req.scroll {
            let source = self.resolve_animation_node_id(&scroll.source_view_id, &scroll.source_selector);
            let (Some(source_id), false) = (source, targets.is_empty()) else {
                if self.pending_view_animations.len() < 64 {
                    self.pending_view_animations.push(req);
                }
                return false;
            };
            let mut changed = false;
            for target_id in targets {
                self.timed_view_animations.remove(&target_id);
                self.scroll_animations.insert(
                    target_id,
                    ActiveScrollAnimation {
                        source_id: source_id.clone(),
                        start_offset: scroll.start_offset,
                        end_offset: scroll.end_offset,
                        keyframes: keyframes.clone(),
                    },
                );
                changed = true;
            }
            if changed {
                self.evaluate_scroll_animations_for_source(&source_id);
            }
            return changed;
        }

        if targets.is_empty() {
            if self.pending_view_animations.len() < 64 {
                self.pending_view_animations.push(req);
            }
            return false;
        }
        let duration_ms = if req.duration.is_finite() && req.duration > 0.0 {
            req.duration
        } else {
            400.0
        };
        let delay_ms = if req.delay.is_finite() && req.delay > 0.0 {
            req.delay
        } else {
            0.0
        };
        let fill_forwards = req.fill.is_empty() || req.fill == "forwards" || req.fill == "both";
        let start_us = self.last_tick_us;
        for target_id in targets {
            self.scroll_animations.remove(&target_id);
            let css0 = sample_view_animation_css(&keyframes, 0.0);
            self.apply_animated_css(&target_id, css0);
            self.timed_view_animations.insert(
                target_id,
                ActiveTimedViewAnimation {
                    start_us,
                    duration_ms,
                    delay_ms,
                    fill_forwards,
                    keyframes: keyframes.clone(),
                },
            );
        }
        true
    }

    /// Clear active `this.animate(...)` bindings on target nodes.
    pub fn clear_view_animation(&mut self, req: ClearViewAnimationRequest) -> bool {
        let mut targets: Vec<String> = Vec::new();
        for vid in &req.view_ids {
            if let Some(resolved) = self.resolve_animation_node_id(vid, &req.selector) {
                if !targets.contains(&resolved) {
                    targets.push(resolved);
                }
            }
        }
        if targets.is_empty() && !req.selector.is_empty() {
            if let Some(resolved) = self.resolve_animation_node_id("", &req.selector) {
                targets.push(resolved);
            }
        }
        let mut changed = false;
        for target_id in targets {
            let had_scroll = self.scroll_animations.remove(&target_id).is_some();
            let had_timed = self.timed_view_animations.remove(&target_id).is_some();
            if self.apply_animated_css(&target_id, String::new()) || had_scroll || had_timed {
                changed = true;
            }
        }
        changed
    }

    pub(super) fn flush_pending_view_animations(&mut self) {
        let pending = std::mem::take(&mut self.pending_view_animations);
        for req in pending {
            let _ = self.play_view_animation(req);
        }
    }

    pub(super) fn evaluate_scroll_animations_for_source(&mut self, source_id: &str) -> bool {
        let Some((is_horiz_only, sx, sy)) = self.nodes.get(source_id).map(|n| {
            (n.allows_scroll_x() && !n.allows_scroll_y(), n.scroll_left, n.scroll_top)
        }) else {
            return false;
        };
        let offset = if is_horiz_only { sx } else { sy };
        let updates: Vec<(String, String)> = self
            .scroll_animations
            .iter()
            .filter(|(_, anim)| anim.source_id == source_id)
            .map(|(target_id, anim)| {
                let span = anim.end_offset - anim.start_offset;
                let progress = if span > 1e-4 {
                    ((offset - anim.start_offset) / span).clamp(0.0, 1.0)
                } else {
                    1.0
                };
                (
                    target_id.clone(),
                    sample_view_animation_css(&anim.keyframes, progress),
                )
            })
            .collect();
        let mut any_changed = false;
        for (target_id, css) in updates {
            if self.apply_animated_css(&target_id, css) {
                any_changed = true;
            }
        }
        any_changed
    }


    pub(super) fn update_implicit_transitions(&mut self) {
        let ids: Vec<String> = self.nodes.keys().cloned().collect();
        self.update_implicit_transitions_for_nodes(&ids);
    }

    pub(super) fn update_implicit_transitions_for_nodes(&mut self, ids: &[String]) {
        let now = self.last_tick_us;
        for id in ids {
            let Some(node) = self.nodes.get(id) else {
                continue;
            };
            if let Some((prop, dur_ms, curve)) = parse_transition_spec(&node.inline_style_raw) {
                let cur_op = node.visual.opacity;
                let cur_bg = node.visual.background_color;
                if let Some(&(prev_op, prev_bg)) = self.last_visual_state.get(id) {
                    let list = self.transitions.entry(id.clone()).or_default();
                    if (prop == "all" || prop == "opacity") && (prev_op - cur_op).abs() > 0.005 {
                        list.retain(|t| t.property != "opacity");
                        list.push(ActiveTransition {
                            property: "opacity".into(),
                            start_us: now,
                            duration_ms: dur_ms,
                            curve,
                            from_opacity: Some(prev_op),
                            to_opacity: Some(cur_op),
                            from_color: None,
                            to_color: None,
                        });
                    }
                    if (prop == "all" || prop == "background-color") && prev_bg != cur_bg {
                        list.retain(|t| t.property != "background-color");
                        list.push(ActiveTransition {
                            property: "background-color".into(),
                            start_us: now,
                            duration_ms: dur_ms,
                            curve,
                            from_opacity: None,
                            to_opacity: None,
                            from_color: Some(prev_bg),
                            to_color: Some(cur_bg),
                        });
                    }
                }
                self.last_visual_state
                    .insert(id.clone(), (cur_op, cur_bg));
            }
        }
    }
    /// Advance active CSS `@keyframes` animations at VSync `now_us` and emit fast-path
    /// `SetOpacity` / `SetTransform` / `SetBackgroundColor` `RenderOp` bytes.
    pub fn tick_animations(&mut self, now_us: u64) -> (Option<Vec<u8>>, bool) {
        self.ensure_styles();
        self.last_tick_us = now_us;
        if self.animated_keyframe_nodes.is_empty()
            && self.transitions.is_empty()
            && self.timed_view_animations.is_empty()
        {
            return (None, false);
        }
        let mut enc = RenderOpEncoder::new();
        let mut any_running = false;

        let animated_ids: Vec<String> = self.animated_keyframe_nodes.iter().cloned().collect();

        for id in animated_ids {
            let (num_id, spec, base_props, box_w, box_h, origin, start_us) = {
                let Some(node) = self.nodes.get_mut(&id) else {
                    continue;
                };
                let Some(spec) = node.visual.animation.clone() else {
                    continue;
                };
                let key = format!("{}:{}", spec.name, spec.duration_ms);
                if node.anim_key.as_deref() != Some(key.as_str())
                    || node.anim_start_us.is_some_and(|s| now_us < s)
                {
                    node.anim_key = Some(key);
                    node.anim_start_us = Some(now_us);
                }
                let start = *node.anim_start_us.get_or_insert(now_us);
                (
                    node.numeric_id,
                    spec,
                    node.computed_props.clone(),
                    node.width.max(1.0),
                    node.height.max(1.0),
                    node.visual.transform_origin,
                    start,
                )
            };

            let Some(kf) = self
                .style_engine
                .search_keyframes(spec.scope, &spec.name, &self.viewport)
            else {
                continue;
            };
            let elapsed_ms = now_us.saturating_sub(start_us) as f32 / 1000.0;
            let sample = sample_keyframe_animation(
                &spec,
                &kf,
                elapsed_ms,
                base_props.as_ref(),
                &self.viewport,
            );
            if sample.still_running {
                any_running = true;
            }
            if let Some(op) = sample.opacity {
                enc.push(&RenderOp::SetOpacity {
                    node_id: num_id,
                    opacity: op,
                });
            }
            if let Some(ops) = sample.transforms {
                let mat = compute_element_transform_matrix(0.0, 0.0, box_w, box_h, &ops, origin)
                    .unwrap_or([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
                enc.push(&RenderOp::SetTransform {
                    node_id: num_id,
                    matrix: mat,
                });
            }
            if let Some(color) = sample.background_color {
                enc.push(&RenderOp::SetBackgroundColor {
                    node_id: num_id,
                    color,
                });
            }
        }

        let mut finished_transitions: Vec<String> = Vec::new();
        for (str_id, list) in &mut self.transitions {
            let Some(&node_id) = self.str_to_num.get(str_id) else {
                finished_transitions.push(str_id.clone());
                continue;
            };
            list.retain_mut(|tr| {
                if now_us < tr.start_us {
                    tr.start_us = now_us;
                }
                let mut done = true;
                if let Some((op, op_done)) = tr.sample_opacity(now_us) {
                    enc.push(&RenderOp::SetOpacity {
                        node_id,
                        opacity: op,
                    });
                    done &= op_done;
                }
                if let Some((col, col_done)) = tr.sample_color(now_us) {
                    enc.push(&RenderOp::SetBackgroundColor {
                        node_id,
                        color: col,
                    });
                    done &= col_done;
                }
                if !done {
                    any_running = true;
                }
                !done
            });
            if list.is_empty() {
                finished_transitions.push(str_id.clone());
            }
        }
        for key in finished_transitions {
            self.transitions.remove(&key);
        }

        if !self.timed_view_animations.is_empty() {
            let mut updates: Vec<(String, String)> = Vec::new();
            let mut finished_view_anims: Vec<String> = Vec::new();
            for (target_id, anim) in &mut self.timed_view_animations {
                if anim.start_us == 0 || now_us < anim.start_us {
                    anim.start_us = now_us;
                }
                let elapsed_ms = (now_us.saturating_sub(anim.start_us) as f32) / 1000.0;
                if elapsed_ms < anim.delay_ms {
                    any_running = true;
                    continue;
                }
                let t = ((elapsed_ms - anim.delay_ms) / anim.duration_ms.max(1.0)).clamp(0.0, 1.0);
                if t >= 1.0 {
                    let final_css = if anim.fill_forwards {
                        sample_view_animation_css(&anim.keyframes, 1.0)
                    } else {
                        String::new()
                    };
                    updates.push((target_id.clone(), final_css));
                    finished_view_anims.push(target_id.clone());
                } else {
                    updates.push((target_id.clone(), sample_view_animation_css(&anim.keyframes, t)));
                    any_running = true;
                }
            }
            for key in finished_view_anims {
                self.timed_view_animations.remove(&key);
            }
            for (target_id, css) in updates {
                self.apply_animated_css(&target_id, css);
            }
        }

        let bytes = if enc.is_empty() {
            None
        } else {
            Some(enc.finish())
        };
        (bytes, any_running)
    }
}
