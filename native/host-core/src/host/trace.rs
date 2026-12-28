//! HostCore-anchored Perfetto / Chrome Trace Event collector (ADR-0037 Phase 1).
//!
//! HostCore routes every ServiceFrame, RenderFrame, PlatformCall, and page
//! lifecycle transition, making it the single natural aggregation point for
//! cross-thread flamegraphs. When tracing is disabled (default), recording is
//! a single boolean check with zero allocations.

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

pub const DEFAULT_MAX_TRACE_EVENTS: usize = 65_536;

/// Logical execution lane rendered as a named thread row in Perfetto / Chrome Trace.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TraceLane {
    Service,
    HostCore,
    RenderWebview,
    SkylineCore,
    SkylineFlutter,
}

impl TraceLane {
    pub const ALL: [TraceLane; 5] = [
        TraceLane::Service,
        TraceLane::HostCore,
        TraceLane::RenderWebview,
        TraceLane::SkylineCore,
        TraceLane::SkylineFlutter,
    ];

    pub const fn tid(self) -> u32 {
        match self {
            TraceLane::Service => 1,
            TraceLane::HostCore => 2,
            TraceLane::RenderWebview => 3,
            TraceLane::SkylineCore => 4,
            TraceLane::SkylineFlutter => 5,
        }
    }

    pub const fn thread_name(self) -> &'static str {
        match self {
            TraceLane::Service => "service",
            TraceLane::HostCore => "host-core",
            TraceLane::RenderWebview => "render-webview",
            TraceLane::SkylineCore => "skyline-core",
            TraceLane::SkylineFlutter => "skyline-flutter",
        }
    }
}

/// Chrome Trace Event phase.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TracePhase {
    #[serde(rename = "B")]
    Begin,
    #[serde(rename = "E")]
    End,
    #[serde(rename = "X")]
    Complete,
    #[serde(rename = "i")]
    Instant,
    #[serde(rename = "s")]
    FlowStart,
    #[serde(rename = "t")]
    FlowStep,
    #[serde(rename = "f")]
    FlowEnd,
}

impl TracePhase {
    pub const fn as_str(self) -> &'static str {
        match self {
            TracePhase::Begin => "B",
            TracePhase::End => "E",
            TracePhase::Complete => "X",
            TracePhase::Instant => "i",
            TracePhase::FlowStart => "s",
            TracePhase::FlowStep => "t",
            TracePhase::FlowEnd => "f",
        }
    }

    pub const fn is_flow(self) -> bool {
        matches!(
            self,
            TracePhase::FlowStart | TracePhase::FlowStep | TracePhase::FlowEnd
        )
    }
}

/// Single trace span ingested from HostCore, Service, Render, Skyline, or Flutter.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TraceSpan {
    pub name: String,
    pub cat: String,
    pub ph: TracePhase,
    pub ts_us: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dur_us: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lane: Option<TraceLane>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flow_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub args: Option<Value>,
}

/// Bounded ring-buffer collector for cross-thread Perfetto / Chrome Trace export.
#[derive(Debug, Clone)]
pub struct TraceCollector {
    enabled: bool,
    has_session: bool,
    max_events: usize,
    categories: Option<Vec<String>>,
    events: VecDeque<TraceSpan>,
    dropped_events: u64,
    started_at_ms: u64,
}

impl Default for TraceCollector {
    fn default() -> Self {
        Self::new()
    }
}

impl TraceCollector {
    pub fn new() -> Self {
        Self {
            enabled: false,
            has_session: false,
            max_events: DEFAULT_MAX_TRACE_EVENTS,
            categories: None,
            events: VecDeque::new(),
            dropped_events: 0,
            started_at_ms: 0,
        }
    }

    #[inline]
    pub fn is_enabled(&self) -> bool {
        self.enabled
    }

    pub fn max_events(&self) -> usize {
        self.max_events
    }

    pub fn event_count(&self) -> usize {
        self.events.len()
    }

    pub fn dropped_events(&self) -> u64 {
        self.dropped_events
    }

    pub fn categories(&self) -> Option<&[String]> {
        self.categories.as_deref()
    }

    pub fn start(
        &mut self,
        categories: Option<Vec<String>>,
        max_events: Option<usize>,
        now_ms: u64,
    ) {
        let cap = max_events.unwrap_or(DEFAULT_MAX_TRACE_EVENTS).max(1);
        self.enabled = true;
        self.has_session = true;
        self.max_events = cap;
        self.categories = categories.and_then(|list| {
            let cleaned: Vec<String> = list
                .into_iter()
                .map(|item| item.trim().to_string())
                .filter(|item| !item.is_empty())
                .collect();
            if cleaned.is_empty() {
                None
            } else {
                Some(cleaned)
            }
        });
        self.events.clear();
        self.dropped_events = 0;
        self.started_at_ms = now_ms;
    }

    pub fn stop(&mut self) {
        self.enabled = false;
    }

    #[inline]
    pub fn record(&mut self, span: TraceSpan) {
        if !self.enabled {
            return;
        }
        if let Some(allowed) = &self.categories {
            if !allowed.iter().any(|cat| cat == &span.cat) {
                return;
            }
        }
        if self.events.len() >= self.max_events {
            self.events.pop_front();
            self.dropped_events = self.dropped_events.saturating_add(1);
        }
        self.events.push_back(span);
    }

    pub fn record_batch(&mut self, default_lane: TraceLane, spans: Vec<TraceSpan>) {
        if !self.enabled {
            return;
        }
        self.push_batch(default_lane, spans);
    }

    /// Ingest a trailing flush sent by a thread right after `StopTrace`.
    pub fn record_batch_final(&mut self, default_lane: TraceLane, spans: Vec<TraceSpan>) {
        if !self.has_session {
            return;
        }
        self.push_batch(default_lane, spans);
    }

    fn push_batch(&mut self, default_lane: TraceLane, spans: Vec<TraceSpan>) {
        for mut span in spans {
            if span.lane.is_none() {
                span.lane = Some(default_lane);
            }
            if let Some(allowed) = &self.categories {
                if !allowed.iter().any(|cat| cat == &span.cat) {
                    continue;
                }
            }
            if self.events.len() >= self.max_events {
                self.events.pop_front();
                self.dropped_events = self.dropped_events.saturating_add(1);
            }
            self.events.push_back(span);
        }
    }

    /// Convenience helper for HostCore-originated instant/flow events.
    pub fn record_host_event(
        &mut self,
        name: &str,
        cat: &str,
        ph: TracePhase,
        now_ms: u64,
        page_id: Option<String>,
        flow_id: Option<String>,
        args: Option<Value>,
    ) {
        if !self.enabled {
            return;
        }
        let ts_us = (now_ms as f64) * 1000.0;
        self.record(TraceSpan {
            name: name.to_string(),
            cat: cat.to_string(),
            ph,
            ts_us,
            dur_us: None,
            lane: Some(TraceLane::HostCore),
            flow_id,
            page_id,
            args,
        });
    }

    /// Record a complete (`ph: "X"`) duration span on the `host-core` lane so both
    /// Perfetto UI and Chrome DevTools Performance render the `host-core` track cleanly.
    pub fn record_host_complete(
        &mut self,
        name: &str,
        cat: &str,
        start_ms: u64,
        dur_us: f64,
        page_id: Option<String>,
        args: Option<Value>,
    ) {
        if !self.enabled {
            return;
        }
        self.record(TraceSpan {
            name: name.to_string(),
            cat: cat.to_string(),
            ph: TracePhase::Complete,
            ts_us: (start_ms as f64) * 1000.0,
            dur_us: Some(dur_us.max(50.0)),
            lane: Some(TraceLane::HostCore),
            flow_id: None,
            page_id,
            args,
        });
    }

    /// Export recorded spans in Chrome Trace Event JSON format (Perfetto-compatible).
    pub fn export_chrome_trace_json(&self) -> Value {
        let mut trace_events = Vec::with_capacity(self.events.len() + TraceLane::ALL.len() + 1);

        // Process and lane thread metadata so Perfetto renders named lanes in order.
        trace_events.push(json!({
            "name": "process_name",
            "ph": "M",
            "pid": 1,
            "tid": 0,
            "args": { "name": "Tiny Engine" }
        }));
        for lane in TraceLane::ALL {
            trace_events.push(json!({
                "name": "thread_name",
                "ph": "M",
                "pid": 1,
                "tid": lane.tid(),
                "args": { "name": lane.thread_name() }
            }));
        }

        // Normalize timestamps relative to the trace recording start so viewers
        // (Perfetto UI & Chrome DevTools Performance) display a clean 0..duration timeline
        // instead of stretching from 1970 epoch (0..1.8e12 ms) if any span lacks epoch time.
        let started_us = (self.started_at_ms as f64) * 1000.0;
        let min_valid_us = self
            .events
            .iter()
            .map(|s| s.ts_us)
            .filter(|ts| ts.is_finite() && *ts > 0.0 && (started_us <= 0.0 || (*ts - started_us).abs() < 86_400_000_000.0))
            .fold(f64::INFINITY, f64::min);
        let origin_us = if min_valid_us.is_finite() {
            min_valid_us
        } else if started_us > 0.0 {
            started_us
        } else {
            0.0
        };

        for span in &self.events {
            if !span.ts_us.is_finite() {
                continue;
            }
            // Drop spans whose clock domain is completely disjoint (> 24h away from recording start).
            if origin_us > 1_000_000_000_000.0 && (span.ts_us - origin_us).abs() > 86_400_000_000.0 {
                continue;
            }
            let normalized_ts_us = (span.ts_us - origin_us).max(0.0);
            let lane = span.lane.unwrap_or(TraceLane::HostCore);
            let mut obj = serde_json::Map::new();
            obj.insert("name".to_string(), Value::String(span.name.clone()));
            obj.insert("cat".to_string(), Value::String(span.cat.clone()));
            obj.insert(
                "ph".to_string(),
                Value::String(span.ph.as_str().to_string()),
            );
            obj.insert("pid".to_string(), json!(1));
            obj.insert("tid".to_string(), json!(lane.tid()));
            obj.insert("ts".to_string(), json!(normalized_ts_us));

            if let Some(dur) = span.dur_us {
                if span.ph == TracePhase::Complete {
                    obj.insert("dur".to_string(), json!(dur.max(0.0)));
                }
            }
            if span.ph == TracePhase::Instant {
                obj.insert("s".to_string(), Value::String("t".to_string()));
            }
            if span.ph.is_flow() {
                if let Some(flow_id) = &span.flow_id {
                    obj.insert("id".to_string(), Value::String(flow_id.clone()));
                }
                obj.insert("bp".to_string(), Value::String("e".to_string()));
            }

            let mut args_map = match &span.args {
                Some(Value::Object(map)) => map.clone(),
                Some(other) => {
                    let mut m = serde_json::Map::new();
                    m.insert("value".to_string(), other.clone());
                    m
                }
                None => serde_json::Map::new(),
            };
            if let Some(page_id) = &span.page_id {
                args_map
                    .entry("pageId".to_string())
                    .or_insert_with(|| Value::String(page_id.clone()));
            }
            if !span.ph.is_flow() {
                if let Some(flow_id) = &span.flow_id {
                    args_map
                        .entry("flowId".to_string())
                        .or_insert_with(|| Value::String(flow_id.clone()));
                }
            }
            if !args_map.is_empty() {
                obj.insert("args".to_string(), Value::Object(args_map));
            }
            trace_events.push(Value::Object(obj));
        }

        json!({
            "displayTimeUnit": "ms",
            "traceEvents": trace_events,
            "metadata": {
                "format": "chrome-trace-event",
                "engine": "tiny-host-core",
                "enabled": self.enabled,
                "startedAtMs": self.started_at_ms,
                "eventCount": self.events.len(),
                "droppedEvents": self.dropped_events,
                "maxEvents": self.max_events,
                "lanes": TraceLane::ALL.iter().map(|l| json!({
                    "name": l.thread_name(),
                    "tid": l.tid(),
                })).collect::<Vec<_>>(),
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disabled_collector_drops_without_allocating_events() {
        let mut collector = TraceCollector::new();
        assert!(!collector.is_enabled());
        collector.record(TraceSpan {
            name: "setData".to_string(),
            cat: "service".to_string(),
            ph: TracePhase::Complete,
            ts_us: 1000.0,
            dur_us: Some(250.0),
            lane: Some(TraceLane::Service),
            flow_id: None,
            page_id: Some("page-1".to_string()),
            args: None,
        });
        assert_eq!(collector.event_count(), 0);
        assert_eq!(collector.dropped_events(), 0);
    }

    #[test]
    fn ring_buffer_evicts_oldest_and_counts_drops() {
        let mut collector = TraceCollector::new();
        collector.start(None, Some(2), 10);
        for i in 0..4 {
            collector.record(TraceSpan {
                name: format!("op-{i}"),
                cat: "tree".to_string(),
                ph: TracePhase::Instant,
                ts_us: (i as f64) * 100.0,
                dur_us: None,
                lane: Some(TraceLane::HostCore),
                flow_id: None,
                page_id: None,
                args: None,
            });
        }
        assert_eq!(collector.event_count(), 2);
        assert_eq!(collector.dropped_events(), 2);

        let exported = collector.export_chrome_trace_json();
        let events = exported["traceEvents"].as_array().unwrap();
        let names: Vec<&str> = events
            .iter()
            .filter(|e| e["ph"] != "M")
            .filter_map(|e| e["name"].as_str())
            .collect();
        assert_eq!(names, vec!["op-2", "op-3"]);
    }

    #[test]
    fn category_filter_and_cross_thread_flow_export() {
        let mut collector = TraceCollector::new();
        collector.start(Some(vec!["tree".to_string()]), None, 100);
        collector.record(TraceSpan {
            name: "ignored".to_string(),
            cat: "network".to_string(),
            ph: TracePhase::Instant,
            ts_us: 100_000.0,
            dur_us: None,
            lane: Some(TraceLane::Service),
            flow_id: None,
            page_id: None,
            args: None,
        });
        collector.record_batch(
            TraceLane::Service,
            vec![TraceSpan {
                name: "tree.patch".to_string(),
                cat: "tree".to_string(),
                ph: TracePhase::FlowStart,
                ts_us: 100_100.0,
                dur_us: None,
                lane: None,
                flow_id: Some("ack-1".to_string()),
                page_id: Some("page-1".to_string()),
                args: None,
            }],
        );
        collector.record_batch(
            TraceLane::RenderWebview,
            vec![TraceSpan {
                name: "tree.patch".to_string(),
                cat: "tree".to_string(),
                ph: TracePhase::FlowEnd,
                ts_us: 100_900.0,
                dur_us: None,
                lane: None,
                flow_id: Some("ack-1".to_string()),
                page_id: Some("page-1".to_string()),
                args: None,
            }],
        );

        assert_eq!(collector.event_count(), 2);
        let exported = collector.export_chrome_trace_json();
        let trace_events = exported["traceEvents"].as_array().unwrap();
        // 1 process_name + 5 thread_name + 2 recorded spans
        assert_eq!(trace_events.len(), 8);
        let flow_start = &trace_events[6];
        let flow_end = &trace_events[7];
        assert_eq!(flow_start["ph"], "s");
        assert_eq!(flow_start["id"], "ack-1");
        assert_eq!(flow_start["bp"], "e");
        assert_eq!(flow_start["tid"], TraceLane::Service.tid());
        assert_eq!(flow_end["ph"], "f");
        assert_eq!(flow_end["id"], "ack-1");
        assert_eq!(flow_end["tid"], TraceLane::RenderWebview.tid());
    }
}
