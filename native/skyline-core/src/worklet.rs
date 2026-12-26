//! UI-thread Worklet reactive value, physics animation, and mapper engine (ADR-0036 Phase 3).
//!
//! Mirrors WeChat Skyline's `shareable_value.cc` + `mapper_registry.cc`:
//! - `SharedValue` lives natively in Rust and is mutated lock-freely from both the JS
//!   service thread and the Flutter UI thread.
//! - `timing`, `spring`, `decay`, `delay`, `repeat`, and `sequence` execute natively
//!   at VSync `BeginFrame` on the Flutter UI thread — 100% immune to JS service stalls.
//! - Registered `applyAnimatedStyle` mappers run on the UI thread (through a host-provided
//!   UI-thread JS engine such as iOS JSCore or desktop JS VM) and emit fast-path binary
//!   `RenderOp::SetOpacity` / `SetTransform` / `SetBackgroundColor` directly into Flutter.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::animation::{compute_element_transform_matrix, TimingCurve};
use crate::ops::SkylineViewport;
use crate::render_op::{NodeId, RenderOp, RenderOpEncoder};
use crate::style::{
    parse_style_declarations, resolve_color, resolve_length_px, resolve_number,
    resolve_transforms, LengthOrPercent, StyleEngine,
};

pub type SharedValueId = u32;
pub type MapperId = u32;

/// Native Worklet animation specification executed at VSync on the Flutter UI thread.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum WorkletAnimationSpec {
    Timing {
        #[serde(rename = "toValue")]
        to_value: f64,
        #[serde(default = "default_duration_ms", rename = "duration")]
        duration_ms: f64,
        /// Optional cubic-bezier control points `[x1, y1, x2, y2]`; defaults to ease.
        #[serde(default)]
        bezier: Option<[f32; 4]>,
    },
    Spring {
        #[serde(rename = "toValue")]
        to_value: f64,
        #[serde(default = "default_damping")]
        damping: f64,
        #[serde(default = "default_mass")]
        mass: f64,
        #[serde(default = "default_stiffness")]
        stiffness: f64,
        #[serde(default)]
        velocity: f64,
        #[serde(default, rename = "overshootClamping")]
        overshoot_clamping: bool,
        #[serde(default = "default_rest_threshold", rename = "restDisplacementThreshold")]
        rest_displacement: f64,
        #[serde(default = "default_rest_threshold", rename = "restSpeedThreshold")]
        rest_speed: f64,
    },
    Decay {
        #[serde(default)]
        velocity: f64,
        #[serde(default = "default_deceleration")]
        deceleration: f64,
        #[serde(default)]
        clamp: Option<[f64; 2]>,
    },
    Delay {
        #[serde(rename = "delayMs")]
        delay_ms: f64,
        inner: Box<WorkletAnimationSpec>,
    },
    Repeat {
        inner: Box<WorkletAnimationSpec>,
        /// `< 0` means infinite repeats.
        #[serde(default = "default_repeat_count")]
        count: i32,
        #[serde(default)]
        reverse: bool,
    },
    Sequence {
        steps: Vec<WorkletAnimationSpec>,
    },
}

fn default_duration_ms() -> f64 {
    300.0
}
fn default_damping() -> f64 {
    10.0
}
fn default_mass() -> f64 {
    1.0
}
fn default_stiffness() -> f64 {
    100.0
}
fn default_rest_threshold() -> f64 {
    0.01
}
fn default_deceleration() -> f64 {
    0.998
}
fn default_repeat_count() -> i32 {
    2
}

#[derive(Debug, Clone)]
enum ActiveAnimation {
    Timing {
        start_val: f64,
        to_val: f64,
        duration_ms: f64,
        curve: TimingCurve,
        start_us: Option<u64>,
    },
    Spring {
        to_val: f64,
        damping: f64,
        mass: f64,
        stiffness: f64,
        velocity: f64,
        overshoot_clamping: bool,
        rest_displacement: f64,
        rest_speed: f64,
        last_us: Option<u64>,
    },
    Decay {
        velocity: f64,
        deceleration: f64,
        clamp: Option<[f64; 2]>,
        last_us: Option<u64>,
    },
    Delay {
        delay_ms: f64,
        start_us: Option<u64>,
        inner_spec: WorkletAnimationSpec,
        inner_active: Option<Box<ActiveAnimation>>,
    },
    Repeat {
        inner_spec: WorkletAnimationSpec,
        inner_active: Option<Box<ActiveAnimation>>,
        count: i32,
        reverse: bool,
        completed: i32,
        origin_val: Option<f64>,
    },
    Sequence {
        steps: Vec<WorkletAnimationSpec>,
        index: usize,
        current_active: Option<Box<ActiveAnimation>>,
    },
}

impl ActiveAnimation {
    fn from_spec(spec: &WorkletAnimationSpec) -> Self {
        match spec {
            WorkletAnimationSpec::Timing {
                to_value,
                duration_ms,
                bezier,
            } => Self::Timing {
                start_val: 0.0,
                to_val: *to_value,
                duration_ms: duration_ms.max(0.0),
                curve: match bezier {
                    Some([x1, y1, x2, y2]) => TimingCurve::CubicBezier(*x1, *y1, *x2, *y2),
                    None => TimingCurve::CubicBezier(0.42, 0.0, 1.0, 1.0),
                },
                start_us: None,
            },
            WorkletAnimationSpec::Spring {
                to_value,
                damping,
                mass,
                stiffness,
                velocity,
                overshoot_clamping,
                rest_displacement,
                rest_speed,
            } => Self::Spring {
                to_val: *to_value,
                damping: *damping,
                mass: mass.max(0.01),
                stiffness: *stiffness,
                velocity: *velocity,
                overshoot_clamping: *overshoot_clamping,
                rest_displacement: *rest_displacement,
                rest_speed: *rest_speed,
                last_us: None,
            },
            WorkletAnimationSpec::Decay {
                velocity,
                deceleration,
                clamp,
            } => Self::Decay {
                velocity: *velocity,
                deceleration: deceleration.clamp(0.5, 0.9999),
                clamp: *clamp,
                last_us: None,
            },
            WorkletAnimationSpec::Delay { delay_ms, inner } => Self::Delay {
                delay_ms: delay_ms.max(0.0),
                start_us: None,
                inner_spec: (**inner).clone(),
                inner_active: None,
            },
            WorkletAnimationSpec::Repeat {
                inner,
                count,
                reverse,
            } => Self::Repeat {
                inner_spec: (**inner).clone(),
                inner_active: None,
                count: *count,
                reverse: *reverse,
                completed: 0,
                origin_val: None,
            },
            WorkletAnimationSpec::Sequence { steps } => Self::Sequence {
                steps: steps.clone(),
                index: 0,
                current_active: None,
            },
        }
    }

    /// Advance animation at VSync `now_us`. Returns `(next_value, finished)`.
    fn step(&mut self, current: f64, now_us: u64) -> (f64, bool) {
        match self {
            Self::Timing {
                start_val,
                to_val,
                duration_ms,
                curve,
                start_us,
            } => {
                let t0 = match *start_us {
                    Some(v) => v,
                    None => {
                        *start_val = current;
                        *start_us = Some(now_us);
                        now_us
                    }
                };
                if *duration_ms <= 0.0 {
                    return (*to_val, true);
                }
                let elapsed_ms = now_us.saturating_sub(t0) as f64 / 1000.0;
                let progress = (elapsed_ms / *duration_ms).clamp(0.0, 1.0);
                let eased = curve.sample(progress as f32) as f64;
                let next = *start_val + (*to_val - *start_val) * eased;
                if progress >= 1.0 {
                    (*to_val, true)
                } else {
                    (next, false)
                }
            }
            Self::Spring {
                to_val,
                damping,
                mass,
                stiffness,
                velocity,
                overshoot_clamping,
                rest_displacement,
                rest_speed,
                last_us,
            } => {
                let prev_us = *last_us.get_or_insert(now_us);
                let dt = (now_us.saturating_sub(prev_us) as f64 / 1_000_000.0).clamp(0.001, 0.064);
                *last_us = Some(now_us);

                let disp = current - *to_val;
                let force = -(*stiffness) * disp - (*damping) * (*velocity);
                let accel = force / *mass;
                *velocity += accel * dt;
                let mut next = current + *velocity * dt;

                if *overshoot_clamping && (next - *to_val).signum() != disp.signum() && disp != 0.0
                {
                    return (*to_val, true);
                }
                if (next - *to_val).abs() <= *rest_displacement && velocity.abs() <= *rest_speed {
                    next = *to_val;
                    *velocity = 0.0;
                    return (next, true);
                }
                (next, false)
            }
            Self::Decay {
                velocity,
                deceleration,
                clamp,
                last_us,
            } => {
                let prev_us = *last_us.get_or_insert(now_us);
                let dt_ms = (now_us.saturating_sub(prev_us) as f64 / 1000.0).clamp(1.0, 64.0);
                *last_us = Some(now_us);

                let next = current + *velocity * (dt_ms / 1000.0);
                *velocity *= deceleration.powf(dt_ms);

                if let Some([lo, hi]) = *clamp {
                    if next <= lo {
                        return (lo, true);
                    }
                    if next >= hi {
                        return (hi, true);
                    }
                }
                if velocity.abs() < 0.5 {
                    return (next, true);
                }
                (next, false)
            }
            Self::Delay {
                delay_ms,
                start_us,
                inner_spec,
                inner_active,
            } => {
                let t0 = *start_us.get_or_insert(now_us);
                let elapsed_ms = now_us.saturating_sub(t0) as f64 / 1000.0;
                if elapsed_ms < *delay_ms {
                    return (current, false);
                }
                let inner = inner_active
                    .get_or_insert_with(|| Box::new(ActiveAnimation::from_spec(inner_spec)));
                inner.step(current, now_us)
            }
            Self::Repeat {
                inner_spec,
                inner_active,
                count,
                reverse,
                completed,
                origin_val,
            } => {
                if *count == 0 {
                    return (current, true);
                }
                let origin = *origin_val.get_or_insert(current);
                let inner = inner_active
                    .get_or_insert_with(|| Box::new(ActiveAnimation::from_spec(inner_spec)));
                let (next, done) = inner.step(current, now_us);
                if !done {
                    return (next, false);
                }
                *completed += 1;
                if *count > 0 && *completed >= *count {
                    return (next, true);
                }
                if *reverse {
                    let mut reversed = ActiveAnimation::from_spec(inner_spec);
                    if let ActiveAnimation::Timing { to_val, .. } = &mut reversed {
                        if (*completed % 2) == 1 {
                            *to_val = origin;
                        }
                    }
                    *inner_active = Some(Box::new(reversed));
                } else {
                    *inner_active = Some(Box::new(ActiveAnimation::from_spec(inner_spec)));
                }
                (next, false)
            }
            Self::Sequence {
                steps,
                index,
                current_active,
            } => {
                if *index >= steps.len() {
                    return (current, true);
                }
                let active = current_active
                    .get_or_insert_with(|| Box::new(ActiveAnimation::from_spec(&steps[*index])));
                let (next, done) = active.step(current, now_us);
                if !done {
                    return (next, false);
                }
                *index += 1;
                *current_active = None;
                (next, *index >= steps.len())
            }
        }
    }
}

struct SharedValueSlot {
    value: Value,
    animation: Option<ActiveAnimation>,
}

/// Declarative or JS-backed style mapper running on the Flutter UI thread.
#[derive(Debug, Clone)]
pub struct WorkletStyleMapper {
    pub id: MapperId,
    pub page_id: u32,
    pub node_id: NodeId,
    pub deps: Vec<SharedValueId>,
    pub worklet_hash: u64,
    pub as_string: String,
    pub closure_json: String,
}

/// UI-thread synchronous Worklet event binding (`worklet:onscrollupdate`, `worklet:ongesture`).
#[derive(Debug, Clone)]
pub struct WorkletEventBinding {
    pub page_id: u32,
    pub node_id: NodeId,
    pub event_name: String,
    pub worklet_hash: u64,
    pub as_string: String,
    pub closure_json: String,
}

/// Host-supplied UI-thread JS evaluator (iOS JSCore / Desktop QuickJS or Node VM).
pub type WorkletJsEvalFn = Box<dyn Fn(u64, &str, &str) -> Option<String> + Send + Sync>;

/// Per-window UI-thread Worklet runtime owning `SharedValue`s, physics animations,
/// and `MapperRegistry` for fast-path `RenderOp` emission.
pub struct WorkletRuntime {
    next_shared_id: SharedValueId,
    next_mapper_id: MapperId,
    shared_values: HashMap<SharedValueId, SharedValueSlot>,
    mappers: HashMap<MapperId, WorkletStyleMapper>,
    event_bindings: Vec<WorkletEventBinding>,
    dirty_shared: HashSet<SharedValueId>,
    dirty_mappers: HashSet<MapperId>,
    js_evaluator: Option<WorkletJsEvalFn>,
}

impl Default for WorkletRuntime {
    fn default() -> Self {
        Self::new()
    }
}

impl WorkletRuntime {
    pub fn new() -> Self {
        Self {
            next_shared_id: 1,
            next_mapper_id: 1,
            shared_values: HashMap::new(),
            mappers: HashMap::new(),
            event_bindings: Vec::new(),
            dirty_shared: HashSet::new(),
            dirty_mappers: HashSet::new(),
            js_evaluator: None,
        }
    }

    pub fn set_js_evaluator(&mut self, eval: Option<WorkletJsEvalFn>) {
        self.js_evaluator = eval;
    }

    pub fn create_shared(&mut self, initial: Value) -> SharedValueId {
        let id = self.next_shared_id;
        self.next_shared_id = self.next_shared_id.saturating_add(1).max(1);
        self.shared_values.insert(
            id,
            SharedValueSlot {
                value: initial,
                animation: None,
            },
        );
        id
    }

    pub fn get_shared(&self, id: SharedValueId) -> Option<&Value> {
        self.shared_values.get(&id).map(|s| &s.value)
    }

    pub fn set_shared(&mut self, id: SharedValueId, next: Value) -> bool {
        let Some(slot) = self.shared_values.get_mut(&id) else {
            return false;
        };
        slot.animation = None;
        if slot.value == next {
            return false;
        }
        slot.value = next;
        self.dirty_shared.insert(id);
        true
    }

    pub fn start_animation(&mut self, id: SharedValueId, spec: WorkletAnimationSpec) -> bool {
        let Some(slot) = self.shared_values.get_mut(&id) else {
            return false;
        };
        slot.animation = Some(ActiveAnimation::from_spec(&spec));
        self.dirty_shared.insert(id);
        true
    }

    pub fn cancel_animation(&mut self, id: SharedValueId) -> bool {
        let Some(slot) = self.shared_values.get_mut(&id) else {
            return false;
        };
        slot.animation.take().is_some()
    }

    pub fn register_mapper(
        &mut self,
        page_id: u32,
        node_id: NodeId,
        deps: Vec<SharedValueId>,
        worklet_hash: u64,
        as_string: String,
        closure_json: String,
    ) -> MapperId {
        let id = self.next_mapper_id;
        self.next_mapper_id = self.next_mapper_id.saturating_add(1).max(1);
        self.mappers.insert(
            id,
            WorkletStyleMapper {
                id,
                page_id,
                node_id,
                deps,
                worklet_hash,
                as_string,
                closure_json,
            },
        );
        self.dirty_mappers.insert(id);
        id
    }

    pub fn unregister_mapper(&mut self, mapper_id: MapperId) -> bool {
        self.dirty_mappers.remove(&mapper_id);
        self.mappers.remove(&mapper_id).is_some()
    }

    pub fn clear_page_mappers(&mut self, page_id: u32) {
        let to_remove: Vec<MapperId> = self
            .mappers
            .values()
            .filter(|m| m.page_id == page_id)
            .map(|m| m.id)
            .collect();
        for id in to_remove {
            self.unregister_mapper(id);
        }
        self.event_bindings.retain(|b| b.page_id != page_id);
    }

    /// Register a synchronous UI-thread Worklet handler (`worklet:onscrollupdate` / `worklet:ongesture`).
    pub fn register_event_binding(&mut self, binding: WorkletEventBinding) {
        self.event_bindings.retain(|b| {
            !(b.page_id == binding.page_id
                && b.node_id == binding.node_id
                && b.event_name == binding.event_name)
        });
        self.event_bindings.push(binding);
    }

    /// Remove a synchronous UI-thread Worklet event binding.
    pub fn unregister_event_binding(
        &mut self,
        page_id: u32,
        node_id: NodeId,
        event_name: &str,
    ) -> bool {
        let before = self.event_bindings.len();
        self.event_bindings.retain(|b| {
            !(b.page_id == page_id && b.node_id == node_id && b.event_name == event_name)
        });
        self.event_bindings.len() != before
    }

    /// Synchronously invoke matching UI-thread Worklet event handlers and apply any
    /// returned `{"sharedUpdates": {"<id>": <value>}}` straight into `SharedValue`s.
    pub fn dispatch_ui_event(
        &mut self,
        page_id: u32,
        node_id: NodeId,
        event_name: &str,
        event_json: &str,
    ) -> bool {
        let matches: Vec<WorkletEventBinding> = self
            .event_bindings
            .iter()
            .filter(|b| b.page_id == page_id && b.node_id == node_id && b.event_name == event_name)
            .cloned()
            .collect();
        if matches.is_empty() {
            return false;
        }
        let mut mutated = false;
        for binding in matches {
            let hydrated = self.hydrate_closure_json(&binding.closure_json);
            let combined = format!(r#"{{"closure":{hydrated},"event":{event_json}}}"#);
            let result = self
                .js_evaluator
                .as_ref()
                .and_then(|eval| eval(binding.worklet_hash, &binding.as_string, &combined));
            if let Some(raw) = result {
                if let Ok(Value::Object(map)) = serde_json::from_str::<Value>(&raw) {
                    let updates = map
                        .get("sharedUpdates")
                        .or_else(|| map.get("__sharedUpdates"))
                        .and_then(Value::as_object);
                    if let Some(updates) = updates {
                        for (k, v) in updates {
                            if let Ok(sid) = k.parse::<SharedValueId>() {
                                if self.set_shared(sid, v.clone()) {
                                    mutated = true;
                                }
                            }
                        }
                    }
                }
            }
        }
        mutated
    }

    pub fn has_active_animations(&self) -> bool {
        self.shared_values.values().any(|s| s.animation.is_some())
    }

    /// Advance all UI-thread Worklet animations at VSync `now_us`, evaluate dirty mappers,
    /// and produce per-page fast-path binary `RenderOp` batches.
    pub fn tick(
        &mut self,
        now_us: u64,
        viewport: &SkylineViewport,
        node_box_lookup: impl Fn(u32, NodeId) -> (f32, f32),
    ) -> (Vec<(u32, Vec<u8>)>, bool) {
        let mut any_running = false;
        let ids: Vec<SharedValueId> = self.shared_values.keys().copied().collect();
        for id in ids {
            let Some(slot) = self.shared_values.get_mut(&id) else {
                continue;
            };
            if let Some(anim) = &mut slot.animation {
                let current = slot.value.as_f64().unwrap_or(0.0);
                let (next, finished) = anim.step(current, now_us);
                slot.value = Value::from(next);
                self.dirty_shared.insert(id);
                if finished {
                    slot.animation = None;
                } else {
                    any_running = true;
                }
            }
        }

        if !self.dirty_shared.is_empty() {
            for mapper in self.mappers.values() {
                if mapper.deps.iter().any(|d| self.dirty_shared.contains(d)) {
                    self.dirty_mappers.insert(mapper.id);
                }
            }
            self.dirty_shared.clear();
        }

        if self.dirty_mappers.is_empty() {
            return (Vec::new(), any_running);
        }

        let mut pending_ids: Vec<MapperId> = self.dirty_mappers.drain().collect();
        pending_ids.sort_unstable();

        let mut by_page: HashMap<u32, RenderOpEncoder> = HashMap::new();
        for mid in pending_ids {
            let Some(mapper) = self.mappers.get(&mid) else {
                continue;
            };
            let hydrated_closure = self.hydrate_closure_json(&mapper.closure_json);
            let style_json = if let Some(eval) = &self.js_evaluator {
                eval(mapper.worklet_hash, &mapper.as_string, &hydrated_closure)
            } else {
                evaluate_builtin_binding(&mapper.as_string, &hydrated_closure)
            };
            let Some(raw_json) = style_json else {
                continue;
            };
            let Ok(Value::Object(style_map)) = serde_json::from_str::<Value>(&raw_json) else {
                continue;
            };
            let (bw, bh) = node_box_lookup(mapper.page_id, mapper.node_id);
            let enc = by_page.entry(mapper.page_id).or_default();
            emit_style_map_render_ops(enc, mapper.node_id, &style_map, viewport, bw.max(1.0), bh.max(1.0));
        }

        let mut out = Vec::new();
        for (page_id, enc) in by_page {
            if !enc.is_empty() {
                out.push((page_id, enc.finish()));
            }
        }
        (out, any_running)
    }

    fn hydrate_closure_json(&self, raw: &str) -> String {
        let Ok(mut val) = serde_json::from_str::<Value>(raw) else {
            return raw.to_owned();
        };
        self.hydrate_value(&mut val);
        serde_json::to_string(&val).unwrap_or_else(|_| raw.to_owned())
    }

    fn hydrate_value(&self, val: &mut Value) {
        match val {
            Value::Object(map) => {
                if let Some(id) = map.get("__tinySharedId").and_then(Value::as_u64) {
                    if let Some(current) = self.shared_values.get(&(id as SharedValueId)) {
                        map.insert("value".to_owned(), current.value.clone());
                    }
                    return;
                }
                for v in map.values_mut() {
                    self.hydrate_value(v);
                }
            }
            Value::Array(items) => {
                for item in items {
                    self.hydrate_value(item);
                }
            }
            _ => {}
        }
    }
}

/// Pure-Rust fast-path binding evaluator when a mapper declares a declarative JSON
/// binding (`{"__tinyBinding": {"opacity": "x", "translateX": "tx", "scale": "s", "rotateDeg": "r"}}`)
/// without invoking a JS VM.
fn evaluate_builtin_binding(as_string: &str, hydrated_closure: &str) -> Option<String> {
    let binding_root: Value = serde_json::from_str(as_string).ok()?;
    let binding = binding_root.get("__tinyBinding")?.as_object()?;
    let closure: Value = serde_json::from_str(hydrated_closure).ok()?;
    let read_num = |key: &str| -> Option<f64> {
        let entry = closure.get(key)?;
        entry
            .get("value")
            .and_then(Value::as_f64)
            .or_else(|| entry.as_f64())
    };

    let mut style = serde_json::Map::new();
    if let Some(k) = binding.get("opacity").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            style.insert("opacity".to_owned(), Value::from(v));
        }
    }
    let mut transform_parts = Vec::new();
    if let Some(k) = binding.get("translateX").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            transform_parts.push(format!("translateX({v}px)"));
        }
    }
    if let Some(k) = binding.get("translateY").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            transform_parts.push(format!("translateY({v}px)"));
        }
    }
    if let Some(k) = binding.get("scale").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            transform_parts.push(format!("scale({v})"));
        }
    }
    if let Some(k) = binding.get("rotateDeg").and_then(Value::as_str) {
        if let Some(v) = read_num(k) {
            transform_parts.push(format!("rotate({v}deg)"));
        }
    }
    if !transform_parts.is_empty() {
        style.insert("transform".to_owned(), Value::String(transform_parts.join(" ")));
    }
    if style.is_empty() {
        None
    } else {
        serde_json::to_string(&Value::Object(style)).ok()
    }
}

fn emit_style_map_render_ops(
    enc: &mut RenderOpEncoder,
    node_id: NodeId,
    style_map: &serde_json::Map<String, Value>,
    viewport: &SkylineViewport,
    box_w: f32,
    box_h: f32,
) {
    let mq = StyleEngine::media_query_status(viewport);
    if let Some(op_val) = style_map.get("opacity") {
        let opacity = op_val
            .as_f64()
            .map(|v| v as f32)
            .or_else(|| op_val.as_str().and_then(|s| s.parse::<f32>().ok()));
        if let Some(op) = opacity {
            enc.push(&RenderOp::SetOpacity {
                node_id,
                opacity: op.clamp(0.0, 1.0),
            });
        }
    }

    if let Some(transform_str) = style_map.get("transform").and_then(Value::as_str) {
        let css = format!("transform: {transform_str};");
        let decls = parse_style_declarations(&css);
        if !decls.is_empty() {
            let mut props = float_pigment_css::property::NodeProperties::new(None);
            for meta in &decls {
                match meta {
                    float_pigment_css::sheet::PropertyMeta::Normal { property }
                    | float_pigment_css::sheet::PropertyMeta::Important { property } => {
                        props.merge_property(property, None, mq.base_font_size);
                    }
                    _ => {}
                }
            }
            let ops = resolve_transforms(props.transform_ref(), &mq, mq.base_font_size);
            let mat = compute_element_transform_matrix(
                0.0,
                0.0,
                box_w,
                box_h,
                &ops,
                (LengthOrPercent::Percent(0.5), LengthOrPercent::Percent(0.5)),
            )
            .unwrap_or([1.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
            enc.push(&RenderOp::SetTransform {
                node_id,
                matrix: mat,
            });
        }
    }

    let bg_str = style_map
        .get("backgroundColor")
        .or_else(|| style_map.get("background-color"))
        .and_then(Value::as_str);
    if let Some(bg) = bg_str {
        let css = format!("background-color: {bg};");
        let decls = parse_style_declarations(&css);
        if !decls.is_empty() {
            let mut props = float_pigment_css::property::NodeProperties::new(None);
            for meta in &decls {
                match meta {
                    float_pigment_css::sheet::PropertyMeta::Normal { property }
                    | float_pigment_css::sheet::PropertyMeta::Important { property } => {
                        props.merge_property(property, None, mq.base_font_size);
                    }
                    _ => {}
                }
            }
            let color = resolve_color(props.background_color_ref(), [0, 0, 0, 255], [0, 0, 0, 0]);
            enc.push(&RenderOp::SetBackgroundColor { node_id, color });
        }
    }
    let _ = (resolve_length_px, resolve_number);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::render_op::RenderOpDecoder;

    #[test]
    fn ui_thread_timing_and_spring_drive_fast_path_render_ops_without_js_thread() {
        let mut rt = WorkletRuntime::new();
        let sv_x = rt.create_shared(Value::from(0.0));
        let sv_op = rt.create_shared(Value::from(1.0));

        assert!(rt.start_animation(
            sv_x,
            WorkletAnimationSpec::Timing {
                to_value: 100.0,
                duration_ms: 200.0,
                bezier: Some([0.0, 0.0, 1.0, 1.0]),
            },
        ));
        assert!(rt.start_animation(
            sv_op,
            WorkletAnimationSpec::Spring {
                to_value: 0.2,
                damping: 12.0,
                mass: 1.0,
                stiffness: 180.0,
                velocity: 0.0,
                overshoot_clamping: false,
                rest_displacement: 0.01,
                rest_speed: 0.01,
            },
        ));

        let binding = r#"{"__tinyBinding":{"translateX":"x","opacity":"op"}}"#;
        let closure = format!(
            r#"{{"x":{{"__tinySharedId":{sv_x}}},"op":{{"__tinySharedId":{sv_op}}}}}"#
        );
        rt.register_mapper(1, 7, vec![sv_x, sv_op], 42, binding.into(), closure);

        let vp = SkylineViewport::default();
        let (_, running0) = rt.tick(0, &vp, |_, _| (100.0, 40.0));
        assert!(running0);

        // At 100ms (halfway of linear 200ms timing): translateX == 50px!
        let (batches, running_mid) = rt.tick(100_000, &vp, |_, _| (100.0, 40.0));
        assert!(running_mid);
        assert_eq!(batches.len(), 1);
        let ops = RenderOpDecoder::decode_all(&batches[0].1).expect("decode worklet ops");
        assert!(ops.iter().any(|op| matches!(
            op,
            RenderOp::SetTransform { node_id: 7, matrix } if (matrix[4] - 50.0).abs() < 1.0
        )));
        assert!(ops
            .iter()
            .any(|op| matches!(op, RenderOp::SetOpacity { node_id: 7, opacity } if *opacity < 1.0)));

        // Advance past completion (2s in 16ms VSync steps) -> spring & timing settle cleanly.
        let mut settled = false;
        for step in 1..=120u64 {
            let (_, running) = rt.tick(100_000 + step * 16_666, &vp, |_, _| (100.0, 40.0));
            if !running {
                settled = true;
                break;
            }
        }
        assert!(settled, "spring & timing should settle");
        assert!((rt.get_shared(sv_x).unwrap().as_f64().unwrap() - 100.0).abs() < 0.01);
        assert!((rt.get_shared(sv_op).unwrap().as_f64().unwrap() - 0.2).abs() < 0.02);
    }

    #[test]
    fn custom_js_evaluator_runs_arbitrary_worklet_mapper_on_ui_thread() {
        let mut rt = WorkletRuntime::new();
        let progress = rt.create_shared(Value::from(0.5));
        rt.set_js_evaluator(Some(Box::new(|_hash, _code, closure_json| {
            let v: Value = serde_json::from_str(closure_json).ok()?;
            let p = v["p"]["value"].as_f64()?;
            Some(format!(r##"{{"opacity":{},"backgroundColor":"#07c160"}}"##, p * 0.8))
        })));
        rt.register_mapper(
            1,
            9,
            vec![progress],
            999,
            "function _f(){return {opacity: p.value * 0.8};}".into(),
            format!(r#"{{"p":{{"__tinySharedId":{progress}}}}}"#),
        );

        let (batches, _) = rt.tick(16_666, &SkylineViewport::default(), |_, _| (50.0, 50.0));
        let ops = RenderOpDecoder::decode_all(&batches[0].1).expect("decode");
        assert!(ops.iter().any(|op| matches!(
            op,
            RenderOp::SetOpacity { node_id: 9, opacity } if (*opacity - 0.4).abs() < 0.01
        )));
        assert!(ops.iter().any(|op| matches!(
            op,
            RenderOp::SetBackgroundColor { node_id: 9, color } if *color == [7, 193, 96, 255]
        )));
    }

    #[test]
    fn synchronous_ui_event_worklet_updates_shared_value_on_scroll() {
        let mut rt = WorkletRuntime::new();
        let scroll_y = rt.create_shared(Value::from(0.0));
        rt.set_js_evaluator(Some(Box::new(move |_hash, _code, combined| {
            let v: Value = serde_json::from_str(combined).ok()?;
            let top = v["event"]["scrollTop"].as_f64()?;
            Some(format!(r#"{{"sharedUpdates":{{"{scroll_y}":{top}}}}}"#))
        })));
        rt.register_event_binding(WorkletEventBinding {
            page_id: 1,
            node_id: 5,
            event_name: "onscrollupdate".into(),
            worklet_hash: 77,
            as_string: "function(e){ scrollY.value = e.scrollTop; }".into(),
            closure_json: "{}".into(),
        });
        assert!(rt.dispatch_ui_event(1, 5, "onscrollupdate", r#"{"scrollTop":128.5}"#));
        assert_eq!(rt.get_shared(scroll_y).unwrap().as_f64().unwrap(), 128.5);
    }
}
