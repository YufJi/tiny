//! UI-thread `WorkletRuntime`: `SharedValue` store, style mappers, and sync UI events.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use crate::ops::SkylineViewport;
use crate::render_op::{NodeId, RenderOpEncoder};
use super::physics::{ActiveAnimation, WorkletAnimationSpec};
use super::style_bridge::{emit_style_map_render_ops, evaluate_builtin_binding};

pub type SharedValueId = u32;
pub type MapperId = u32;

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
    pub fn has_event_binding(&self, page_id: u32, node_id: NodeId, event_name: &str) -> bool {
        self.event_bindings.iter().any(|b| {
            b.page_id == page_id && b.node_id == node_id && b.event_name == event_name
        })
    }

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
            let style_json = if mapper.as_string.trim_start().starts_with('{') {
                evaluate_builtin_binding(&mapper.as_string, &hydrated_closure)
            } else if let Some(eval) = &self.js_evaluator {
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
