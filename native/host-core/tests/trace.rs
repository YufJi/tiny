use serde_json::{json, Value};
use tiny_host_core::{
    HostAction, HostCommand, HostConfig, HostCore, HostEvent, TraceLane, TracePhase, TraceSpan,
};

fn test_config() -> HostConfig {
    HostConfig {
        app_id: "trace-demo".to_string(),
        manifest: json!({
            "pages": [{ "path": "pages/index/index" }]
        }),
        initial_path: "pages/index/index".to_string(),
        max_page_stack: Some(10),
        initial_exit_state: None,
    }
}

fn find_command_result(actions: &[HostAction], name: &str) -> Option<Value> {
    actions.iter().find_map(|action| match action {
        HostAction::CommandResult { command, result } if command == name => Some(result.clone()),
        _ => None,
    })
}

#[test]
fn host_core_trace_records_four_lanes_and_cross_thread_ack_flow() {
    let mut core = HostCore::new(test_config());
    let _ = core.start(100);
    assert!(!core.is_tracing());

    // Start tracing
    let actions = core.handle_event(
        HostEvent::Command(HostCommand::StartTrace {
            categories: None,
            max_events: Some(1024),
        }),
        110,
    );
    assert!(core.is_tracing());
    let start_res = find_command_result(&actions, "startTrace").expect("startTrace result");
    assert_eq!(start_res["enabled"], true);
    assert_eq!(start_res["maxEvents"], 1024);

    // Service should receive runtime.traceControl { enabled: true }
    let service_trace_ctrl = actions.iter().any(|action| {
        matches!(action, HostAction::SendServiceFrame { frame } if frame.messages.iter().any(|m| {
            m.method == "traceControl" && m.payload.as_ref().and_then(|p| p["enabled"].as_bool()) == Some(true)
        }))
    });
    assert!(service_trace_ctrl, "service should receive traceControl=true");

    // Ingest spans across Service, RenderWebview, SkylineCore, and SkylineFlutter lanes
    core.handle_event(
        HostEvent::TraceSpans {
            lane: TraceLane::Service,
            spans: vec![
                TraceSpan {
                    name: "setData".to_string(),
                    cat: "service".to_string(),
                    ph: TracePhase::Complete,
                    ts_us: 110_000.0,
                    dur_us: Some(320.0),
                    lane: None,
                    flow_id: Some("ack:tok-1".to_string()),
                    page_id: Some("page-1".to_string()),
                    args: Some(json!({ "keys": 3 })),
                },
                TraceSpan {
                    name: "tree.patch".to_string(),
                    cat: "tree".to_string(),
                    ph: TracePhase::FlowStart,
                    ts_us: 110_300.0,
                    dur_us: None,
                    lane: None,
                    flow_id: Some("ack:tok-1".to_string()),
                    page_id: Some("page-1".to_string()),
                    args: None,
                },
            ],
        },
        111,
    );

    // Also ingest spans via service diagnostic.traceSpans envelope
    let diag_frame = json!({
        "protocolVersion": 1,
        "messages": [{
            "protocolVersion": 1,
            "messageId": "svc-trace-1",
            "kind": "event",
            "domain": "diagnostic",
            "method": "diagnostic.traceSpans",
            "source": "service",
            "target": "host",
            "pageId": "page-1",
            "timestamp": 112,
            "payload": {
                "lane": "render-webview",
                "spans": [{
                    "name": "applyNodeOperations",
                    "cat": "tree",
                    "ph": "X",
                    "tsUs": 111200.0,
                    "durUs": 450.0,
                    "pageId": "page-1"
                }, {
                    "name": "tree.ack",
                    "cat": "tree",
                    "ph": "f",
                    "tsUs": 111650.0,
                    "flowId": "ack:tok-1",
                    "pageId": "page-1"
                }]
            }
        }]
    })
    .to_string();
    let diag_actions = core.handle_event(HostEvent::ServiceFrame(diag_frame), 112);
    // diagnostic.traceSpans must NOT leak into normal Diagnostic actions
    assert!(!diag_actions
        .iter()
        .any(|a| matches!(a, HostAction::Diagnostic { .. })));

    core.handle_event(
        HostEvent::TraceSpans {
            lane: TraceLane::SkylineCore,
            spans: vec![TraceSpan {
                name: "skyline.layout_pass".to_string(),
                cat: "skyline".to_string(),
                ph: TracePhase::Complete,
                ts_us: 112_000.0,
                dur_us: Some(180.0),
                lane: None,
                flow_id: None,
                page_id: Some("page-1".to_string()),
                args: None,
            }],
        },
        113,
    );

    // Stop tracing and verify trailing finalFlush still lands
    let stop_actions = core.handle_event(HostEvent::Command(HostCommand::StopTrace), 115);
    assert!(!core.is_tracing());
    let stop_res = find_command_result(&stop_actions, "stopTrace").expect("stopTrace result");
    assert_eq!(stop_res["enabled"], false);

    let final_flush_frame = json!({
        "protocolVersion": 1,
        "messages": [{
            "protocolVersion": 1,
            "messageId": "svc-trace-final",
            "kind": "event",
            "domain": "diagnostic",
            "method": "diagnostic.traceSpans",
            "source": "service",
            "target": "host",
            "timestamp": 116,
            "payload": {
                "lane": "skyline-flutter",
                "finalFlush": true,
                "spans": [{
                    "name": "flutter.renderOpDecode",
                    "cat": "skyline",
                    "ph": "X",
                    "tsUs": 112200.0,
                    "durUs": 90.0
                }]
            }
        }]
    })
    .to_string();
    core.handle_event(HostEvent::ServiceFrame(final_flush_frame), 116);

    // Export Chrome Trace Event JSON
    let export_actions = core.handle_event(HostEvent::Command(HostCommand::ExportTrace), 117);
    let exported = find_command_result(&export_actions, "exportTrace").expect("exportTrace result");
    let events = exported["traceEvents"].as_array().expect("traceEvents array");

    // Verify metadata contains process_name + all 5 lanes
    let thread_names: Vec<&str> = events
        .iter()
        .filter(|e| e["ph"] == "M" && e["name"] == "thread_name")
        .filter_map(|e| e["args"]["name"].as_str())
        .collect();
    assert_eq!(
        thread_names,
        vec![
            "service",
            "host-core",
            "render-webview",
            "skyline-core",
            "skyline-flutter"
        ]
    );

    // Verify all recorded spans & flow endpoints are present
    assert!(events.iter().any(|e| e["name"] == "setData" && e["tid"] == 1));
    assert!(events
        .iter()
        .any(|e| e["name"] == "tree.patch" && e["ph"] == "s" && e["id"] == "ack:tok-1"));
    assert!(events
        .iter()
        .any(|e| e["name"] == "tree.ack" && e["ph"] == "f" && e["id"] == "ack:tok-1"));
    assert!(events
        .iter()
        .any(|e| e["name"] == "skyline.layout_pass" && e["tid"] == 4));
    assert!(events
        .iter()
        .any(|e| e["name"] == "flutter.renderOpDecode" && e["tid"] == 5));
}
