//! End-to-end pure C ABI integration tests for `tiny-skyline-ffi`.

use std::collections::HashMap;
use std::ffi::c_void;
use std::ptr;
use std::slice;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};

use tiny_skyline_core::{
    encode_tsno_skyline_ops, RenderNodeKind, RenderOp, RenderOpDecoder, SkylineOp, INVALID_NODE_ID,
};
use tiny_skyline_ffi::*;

static SCHEDULE_HITS: AtomicUsize = AtomicUsize::new(0);
static MEASURE_HITS: AtomicUsize = AtomicUsize::new(0);
static HOST_EVT_HITS: AtomicUsize = AtomicUsize::new(0);
static RECEIVED_OPS: OnceLock<Mutex<HashMap<u32, Vec<RenderOp>>>> = OnceLock::new();

unsafe extern "C" fn test_apply_render_ops(
    window_id: u32,
    _page_id: u32,
    ptr: *const u8,
    len: usize,
) {
    let bytes = slice::from_raw_parts(ptr, len);
    let ops = RenderOpDecoder::decode_all(bytes).expect("decode ops in callback");
    RECEIVED_OPS
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .unwrap()
        .entry(window_id)
        .or_default()
        .extend(ops);
}

unsafe extern "C" fn test_measure_text(
    _window_id: u32,
    _page_id: u32,
    _node_id: u32,
    max_width: f32,
    _max_height: f32,
    out_width: *mut f32,
    out_height: *mut f32,
    out_baseline: *mut f32,
) {
    MEASURE_HITS.fetch_add(1, Ordering::SeqCst);
    let natural_w: f32 = 160.0;
    let w = if max_width > 0.0 {
        natural_w.min(max_width)
    } else {
        natural_w
    };
    let lines = if w > 0.0 {
        (natural_w / w).ceil().max(1.0)
    } else {
        1.0
    };
    *out_width = w;
    *out_height = lines * 20.0;
    *out_baseline = 16.0;
}

unsafe extern "C" fn test_schedule_frame(_window_id: u32) {
    SCHEDULE_HITS.fetch_add(1, Ordering::SeqCst);
}

unsafe extern "C" fn test_host_event(
    _window_id: u32,
    _page_id: u32,
    _node_id: u32,
    _event_kind: u32,
    _payload_ptr: *const u8,
    _payload_len: usize,
    _user_data: *mut c_void,
) {
    HOST_EVT_HITS.fetch_add(1, Ordering::SeqCst);
}

#[test]
fn real_skyline_page_end_to_end_ffi_pipeline() {
    assert_eq!(tiny_skyline_ffi_ensure_linked(), TINY_SKYLINE_FFI_ABI_VERSION);

    let win_id = tiny_skyline_window_create(375.0, 812.0, 2.0);
    assert_eq!(tiny_skyline_latest_window_id(), win_id);

    let table = SkylineDartFfiTable {
        abi_version: TINY_SKYLINE_FFI_ABI_VERSION,
        apply_render_ops: Some(test_apply_render_ops),
        measure_text: Some(test_measure_text),
        schedule_frame: Some(test_schedule_frame),
        ..Default::default()
    };
    assert_eq!(
        unsafe { tiny_skyline_register_dart_table(win_id, &table) },
        TINY_SKYLINE_OK
    );
    assert_eq!(
        unsafe {
            tiny_skyline_register_host_event_callback(
                win_id,
                Some(test_host_event),
                ptr::null_mut(),
            )
        },
        TINY_SKYLINE_OK
    );

    assert_eq!(
        tiny_skyline_page_create(win_id, 1, 375.0, 812.0, 2.0),
        TINY_SKYLINE_OK
    );

    // Compile `.fpcssb` bincode and attach to page.
    let path = b"pages/index/index.wxss";
    let css = b".card { width: 200rpx; padding: 10px; background-color: #07c160; }";
    let mut out_ptr = ptr::null_mut();
    let mut out_len = 0usize;
    assert_eq!(
        unsafe {
            tiny_skyline_compile_css_bincode(
                path.as_ptr(),
                path.len(),
                css.as_ptr(),
                css.len(),
                0,
                &mut out_ptr,
                &mut out_len,
            )
        },
        TINY_SKYLINE_OK
    );
    assert_eq!(
        unsafe {
            tiny_skyline_page_append_bincode_stylesheet(
                win_id, 1, path.as_ptr(), path.len(), out_ptr, out_len, 1,
            )
        },
        TINY_SKYLINE_OK
    );
    unsafe { tiny_skyline_free_buffer(out_ptr, out_len) };

    // Apply binary TSNO SkylineOps (as sent by glass-easel Composed backend).
    let tsno = encode_tsno_skyline_ops(&[
        SkylineOp::CreateElement {
            id: "root".to_string(),
            tag: "page".to_string(),
            styling_name: Some("page".to_string()),
        },
        SkylineOp::SetStyleScope {
            id: "root".to_string(),
            style_scope: 1,
            extra_style_scope: None,
            host_style_scope: None,
        },
        SkylineOp::SetRoot { id: "root".to_string() },
        SkylineOp::CreateElement {
            id: "card".to_string(),
            tag: "view".to_string(),
            styling_name: Some("view".to_string()),
        },
        SkylineOp::SetStyleScope {
            id: "card".to_string(),
            style_scope: 1,
            extra_style_scope: None,
            host_style_scope: None,
        },
        SkylineOp::AddClass {
            id: "card".to_string(),
            value: "card".to_string(),
            scope: Some(1),
        },
        SkylineOp::CreateText {
            id: "t1".to_string(),
            text: "Unified Skia Layout".to_string(),
        },
        SkylineOp::AppendChild {
            parent: "card".to_string(),
            child: "t1".to_string(),
        },
        SkylineOp::AppendChild {
            parent: "root".to_string(),
            child: "card".to_string(),
        },
    ]);
    let prev_sched = SCHEDULE_HITS.load(Ordering::SeqCst);
    assert_eq!(
        unsafe { tiny_skyline_page_apply_ops_binary(win_id, 1, tsno.as_ptr(), tsno.len()) },
        TINY_SKYLINE_OK
    );
    assert!(SCHEDULE_HITS.load(Ordering::SeqCst) > prev_sched);

    // VSync begin_frame commits incremental binary RenderOps to Dart.
    assert_eq!(unsafe { tiny_skyline_begin_frame(win_id, 16_666) }, TINY_SKYLINE_OK);
    let ops = RECEIVED_OPS
        .get()
        .unwrap()
        .lock()
        .unwrap()
        .get(&win_id)
        .cloned()
        .unwrap_or_default();
    assert!(ops
        .iter()
        .any(|op| matches!(op, RenderOp::CreateNode { kind: RenderNodeKind::Text, .. })));
    assert!(ops.iter().any(
        |op| matches!(op, RenderOp::SetBackgroundColor { color, .. } if color == &[7, 193, 96, 255])
    ));

    // Dart performLayout triggers float-pigment-forest + synchronous Dart measure_text.
    let prev_measure = MEASURE_HITS.load(Ordering::SeqCst);
    let root_id = tiny_skyline_page_root_node_id(win_id, 1);
    assert_ne!(root_id, INVALID_NODE_ID);
    let mut rects = [SkylineLayoutRect::default(); 8];
    let count = unsafe {
        tiny_skyline_calculate_layout(
            win_id,
            1,
            root_id,
            375.0,
            -1.0,
            rects.as_mut_ptr(),
            rects.len(),
        )
    };
    assert_eq!(count, 3);
    assert!(MEASURE_HITS.load(Ordering::SeqCst) > prev_measure);

    // Card width = 200rpx on 375px = 100px; padding = 10 -> inner = 80px ->
    // text natural 160px wraps to 2 lines = 40px -> card height = 10 + 40 + 10 = 60px!
    let card_rect = rects[1];
    assert!((card_rect.width - 100.0).abs() < 0.5, "card_w={}", card_rect.width);
    assert!((card_rect.height - 60.0).abs() < 0.5, "card_h={}", card_rect.height);

    // Verify hit_test & host event callback delivery.
    let mut hit_ptr = ptr::null_mut();
    let mut hit_len = 0usize;
    assert_eq!(
        unsafe { tiny_skyline_page_hit_test_json(win_id, 1, 20.0, 20.0, &mut hit_ptr, &mut hit_len) },
        TINY_SKYLINE_OK
    );
    let hit_str = unsafe { std::str::from_utf8(slice::from_raw_parts(hit_ptr, hit_len)).unwrap() };
    assert!(hit_str.contains("\"targetId\":\"card\""), "hit={hit_str}");
    unsafe { tiny_skyline_free_buffer(hit_ptr, hit_len) };

    let prev_host = HOST_EVT_HITS.load(Ordering::SeqCst);
    let ev = br#"{"x":20,"y":20}"#;
    assert_eq!(
        unsafe {
            tiny_skyline_dispatch_event(
                win_id,
                1,
                card_rect.node_id,
                TINY_SKYLINE_EVT_TAP,
                ev.as_ptr(),
                ev.len(),
            )
        },
        TINY_SKYLINE_OK
    );
    assert_eq!(HOST_EVT_HITS.load(Ordering::SeqCst), prev_host + 1);

    assert_eq!(tiny_skyline_window_destroy(win_id), TINY_SKYLINE_OK);
}

unsafe extern "C" fn test_worklet_scroll_eval(
    _hash: u64,
    _code_ptr: *const u8,
    _code_len: usize,
    closure_ptr: *const u8,
    closure_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
    _user_data: *mut c_void,
) -> i32 {
    let input = std::str::from_utf8(slice::from_raw_parts(closure_ptr, closure_len)).unwrap_or("{}");
    let parsed: serde_json::Value = serde_json::from_str(input).unwrap_or(serde_json::Value::Null);
    let resp = if let Some(evt) = parsed.get("event") {
        let scroll_top = evt.get("scrollTop").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let sid = parsed
            .get("closure")
            .and_then(|c| c.get("sv"))
            .and_then(|s| s.get("__tinySharedId"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0);
        format!(r#"{{"sharedUpdates":{{"{sid}":{scroll_top}}}}}"#)
    } else {
        let v = parsed
            .get("sv")
            .and_then(|s| s.get("value"))
            .and_then(|n| n.as_f64())
            .unwrap_or(0.0);
        format!(r#"{{"transform":"translateY({v}px)"}}"#)
    };
    let bytes = resp.into_bytes();
    let buf = tiny_skyline_alloc_zeroed(bytes.len());
    ptr::copy_nonoverlapping(bytes.as_ptr(), buf, bytes.len());
    *out_ptr = buf;
    *out_len = bytes.len();
    TINY_SKYLINE_OK
}

#[test]
fn phase2_3_texture_sliver_and_worklet_event_closure() {
    let win_id = tiny_skyline_window_create(375.0, 812.0, 2.0);
    let table = SkylineDartFfiTable {
        abi_version: TINY_SKYLINE_FFI_ABI_VERSION,
        apply_render_ops: Some(test_apply_render_ops),
        measure_text: Some(test_measure_text),
        schedule_frame: Some(test_schedule_frame),
        ..Default::default()
    };
    assert_eq!(unsafe { tiny_skyline_register_dart_table(win_id, &table) }, TINY_SKYLINE_OK);
    assert_eq!(tiny_skyline_page_create(win_id, 1, 375.0, 812.0, 2.0), TINY_SKYLINE_OK);

    let tsno = encode_tsno_skyline_ops(&[
        SkylineOp::CreateElement {
            id: "root".to_string(),
            tag: "view".to_string(),
            styling_name: None,
        },
        SkylineOp::CreateElement {
            id: "cv".to_string(),
            tag: "canvas".to_string(),
            styling_name: None,
        },
        SkylineOp::CreateElement {
            id: "lb".to_string(),
            tag: "list-builder".to_string(),
            styling_name: None,
        },
        SkylineOp::AppendChild {
            parent: "root".to_string(),
            child: "cv".to_string(),
        },
        SkylineOp::AppendChild {
            parent: "root".to_string(),
            child: "lb".to_string(),
        },
        SkylineOp::SetRoot { id: "root".to_string() },
    ]);
    assert_eq!(
        unsafe { tiny_skyline_page_apply_ops_binary(win_id, 1, tsno.as_ptr(), tsno.len()) },
        TINY_SKYLINE_OK
    );

    // 1. Bind FlutterTexture to <canvas> node -> emits RenderOp::SetTextureId
    RECEIVED_OPS.get_or_init(|| Mutex::new(HashMap::new())).lock().unwrap().remove(&win_id);
    assert_eq!(
        unsafe { tiny_skyline_page_set_texture_id(win_id, 1, b"cv".as_ptr(), 2, 77) },
        1
    );
    assert_eq!(unsafe { tiny_skyline_begin_frame(win_id, 1000) }, TINY_SKYLINE_OK);
    assert!(RECEIVED_OPS.get().unwrap().lock().unwrap().get(&win_id).into_iter().flatten().any(
        |op| matches!(op, RenderOp::SetTextureId { texture_id: 77, .. })
    ));

    // 2. Sliver mount/unmount -> drainable as JSON with containerStrId
    let lb_num = {
        let ops_map = RECEIVED_OPS.get().unwrap().lock().unwrap();
        let created_ids: Vec<u32> = ops_map
            .get(&win_id)
            .into_iter()
            .flatten()
            .filter_map(|op| match op {
                RenderOp::CreateNode { node_id, .. } => Some(*node_id),
                _ => None,
            })
            .collect();
        drop(ops_map);
        created_ids
            .into_iter()
            .find(|&nid| {
                let mut p = ptr::null_mut();
                let mut l = 0usize;
                let rc = unsafe { tiny_skyline_page_node_string_id(win_id, 1, nid, &mut p, &mut l) };
                if rc != TINY_SKYLINE_OK || p.is_null() {
                    return false;
                }
                let matched = unsafe { slice::from_raw_parts(p, l) } == b"lb";
                unsafe { tiny_skyline_free_buffer(p, l) };
                matched
            })
            .expect("numeric id for list-builder node `lb`")
    };
    assert_eq!(tiny_skyline_mount_sliver_child(win_id, 1, lb_num, 3), TINY_SKYLINE_OK);
    let mut sliver_ptr = ptr::null_mut();
    let mut sliver_len = 0usize;
    assert_eq!(
        unsafe { tiny_skyline_window_drain_sliver_requests_json(win_id, &mut sliver_ptr, &mut sliver_len) },
        TINY_SKYLINE_OK
    );
    let sliver_json = unsafe {
        std::str::from_utf8(slice::from_raw_parts(sliver_ptr, sliver_len)).unwrap().to_owned()
    };
    unsafe { tiny_skyline_free_buffer(sliver_ptr, sliver_len) };
    assert!(sliver_json.contains(r#""containerStrId":"lb""#), "sliver={sliver_json}");
    assert!(sliver_json.contains(r#""index":3"#), "sliver={sliver_json}");

    // 3. UI-thread Worklet event binding: SCROLL -> updates SharedValue -> mapper emits SetTransform
    assert_eq!(
        unsafe { tiny_skyline_worklet_register_eval_callback(win_id, Some(test_worklet_scroll_eval), ptr::null_mut()) },
        TINY_SKYLINE_OK
    );
    let sid = unsafe { tiny_skyline_worklet_create_shared(win_id, b"0".as_ptr(), 1) };
    assert!(sid > 0);
    let closure = format!(r#"{{"sv":{{"__tinySharedId":{sid}}}}}"#);
    let mapper_id = unsafe {
        tiny_skyline_worklet_register_mapper(
            win_id, 1, b"cv".as_ptr(), 2, &sid, 1, 9001,
            b"fn".as_ptr(), 2, closure.as_ptr(), closure.len(),
        )
    };
    assert!(mapper_id > 0);
    assert_eq!(
        unsafe {
            tiny_skyline_worklet_register_event_binding(
                win_id, 1, b"lb".as_ptr(), 2,
                b"onscrollupdate".as_ptr(), 14,
                9002, b"fn".as_ptr(), 2, closure.as_ptr(), closure.len(),
            )
        },
        TINY_SKYLINE_OK
    );
    // Drain initial frame
    assert_eq!(unsafe { tiny_skyline_begin_frame(win_id, 2000) }, TINY_SKYLINE_OK);
    RECEIVED_OPS.get().unwrap().lock().unwrap().remove(&win_id);

    let scroll_payload = br#"{"scrollTop":64.5}"#;
    assert_eq!(
        unsafe {
            tiny_skyline_dispatch_event(
                win_id, 1, lb_num, TINY_SKYLINE_EVT_SCROLL,
                scroll_payload.as_ptr(), scroll_payload.len(),
            )
        },
        TINY_SKYLINE_OK
    );
    assert_eq!(unsafe { tiny_skyline_begin_frame(win_id, 3000) }, TINY_SKYLINE_OK);
    let ops_map = RECEIVED_OPS.get().unwrap().lock().unwrap();
    let ops = ops_map.get(&win_id).cloned().unwrap_or_default();
    assert!(
        ops.iter().any(|op| matches!(op, RenderOp::SetTransform { matrix, .. } if (matrix[5] - 64.5).abs() < 0.1)),
        "expected fast-path SetTransform(ty=64.5), got: {:?}",
        ops
    );
    drop(ops_map);

    assert_eq!(tiny_skyline_window_destroy(win_id), TINY_SKYLINE_OK);
}

#[test]
fn set_listener_stats_filters_unheard_scroll_and_dragging_events() {
    let win_id = tiny_skyline_window_create(375.0, 667.0, 2.0);
    assert!(win_id > 0);
    assert_eq!(tiny_skyline_page_create(win_id, 1, 375.0, 667.0, 2.0), TINY_SKYLINE_OK);
    let table = SkylineDartFfiTable {
        abi_version: TINY_SKYLINE_FFI_ABI_VERSION,
        apply_render_ops: Some(test_apply_render_ops),
        measure_text: Some(test_measure_text),
        schedule_frame: Some(test_schedule_frame),
        ..Default::default()
    };
    assert_eq!(unsafe { tiny_skyline_register_dart_table(win_id, &table) }, TINY_SKYLINE_OK);
    assert_eq!(
        unsafe { tiny_skyline_register_host_event_callback(win_id, Some(test_host_event), ptr::null_mut()) },
        TINY_SKYLINE_OK
    );

    let css = b".sv{width:375px;height:200px;} .item{width:375px;height:600px;}";
    assert_eq!(
        unsafe {
            tiny_skyline_page_append_source_stylesheet(
                win_id, 1, b"s.wxss".as_ptr(), 6, css.as_ptr(), css.len(), 0,
            )
        },
        TINY_SKYLINE_OK
    );
    let tsno = encode_tsno_skyline_ops(&[
        SkylineOp::CreateElement { id: "root".into(), tag: "page".into(), styling_name: Some("page".into()) },
        SkylineOp::SetRoot { id: "root".into() },
        SkylineOp::CreateElement { id: "sv".into(), tag: "scroll-view".into(), styling_name: Some("scroll-view".into()) },
        SkylineOp::AddClass { id: "sv".into(), value: "sv".into(), scope: None },
        SkylineOp::SetAttribute { id: "sv".into(), name: "scroll-y".into(), value: serde_json::json!(true) },
        SkylineOp::SetAttribute { id: "sv".into(), name: "lower-threshold".into(), value: serde_json::json!(50) },
        // Only bind scrolltolower (NOT scroll, NOT dragging, NOT dragstart/scrollend).
        SkylineOp::SetListenerStats { id: "sv".into(), event: "scrolltolower".into(), capture: false, mut_level: 0 },
        SkylineOp::CreateElement { id: "item".into(), tag: "view".into(), styling_name: Some("view".into()) },
        SkylineOp::AddClass { id: "item".into(), value: "item".into(), scope: None },
        SkylineOp::AppendChild { parent: "sv".into(), child: "item".into() },
        SkylineOp::AppendChild { parent: "root".into(), child: "sv".into() },
    ]);
    assert_eq!(
        unsafe { tiny_skyline_page_apply_ops_binary(win_id, 1, tsno.as_ptr(), tsno.len()) },
        TINY_SKYLINE_OK
    );
    assert_eq!(unsafe { tiny_skyline_begin_frame(win_id, 1000) }, TINY_SKYLINE_OK);
    let root_id = tiny_skyline_page_root_node_id(win_id, 1);
    let mut rects = [SkylineLayoutRect::default(); 8];
    let count = unsafe { tiny_skyline_calculate_layout(win_id, 1, root_id, 375.0, 667.0, rects.as_mut_ptr(), rects.len()) };
    assert_eq!(count, 3);
    let sv_num = rects[1].node_id;

    // 1. Mid-list scroll (scrollTop=100, max=400): neither scroll nor lower threshold -> returns "null"!
    let mut json_ptr = ptr::null_mut();
    let mut json_len = 0usize;
    assert_eq!(
        unsafe { tiny_skyline_page_scroll_node_to(win_id, 1, sv_num, 0.0, 100.0, &mut json_ptr, &mut json_len) },
        TINY_SKYLINE_OK
    );
    let mid_json = unsafe { std::str::from_utf8(slice::from_raw_parts(json_ptr, json_len)).unwrap() };
    assert_eq!(mid_json, "null", "mid-list scroll without bindscroll must skip JSON emission");
    unsafe { tiny_skyline_free_buffer(json_ptr, json_len) };

    // 2. Unheard dragging/dragstart/scrollend events MUST be dropped before host_callback!
    let hits_before = HOST_EVT_HITS.load(Ordering::SeqCst);
    let drag_payload = br#"{"scrollLeft":0,"scrollTop":100,"deltaX":0,"deltaY":-10}"#;
    for kind in [TINY_SKYLINE_EVT_DRAG_START, TINY_SKYLINE_EVT_DRAGGING, TINY_SKYLINE_EVT_DRAG_END, TINY_SKYLINE_EVT_SCROLL_START, TINY_SKYLINE_EVT_SCROLL_END] {
        assert_eq!(
            unsafe { tiny_skyline_dispatch_event(win_id, 1, sv_num, kind, drag_payload.as_ptr(), drag_payload.len()) },
            TINY_SKYLINE_OK
        );
    }
    assert_eq!(HOST_EVT_HITS.load(Ordering::SeqCst), hits_before, "unheard scroll lifecycle events must not wake host");

    // 3. Scroll into lower-threshold (scrollTop=380 >= 400-50): hitLower=true -> emits JSON & dispatches!
    json_ptr = ptr::null_mut();
    json_len = 0;
    assert_eq!(
        unsafe { tiny_skyline_page_scroll_node_to(win_id, 1, sv_num, 0.0, 380.0, &mut json_ptr, &mut json_len) },
        TINY_SKYLINE_OK
    );
    let low_json = unsafe { std::str::from_utf8(slice::from_raw_parts(json_ptr, json_len)).unwrap().to_owned() };
    unsafe { tiny_skyline_free_buffer(json_ptr, json_len) };
    assert!(low_json.contains("\"hitLower\":true"), "crossing lower threshold must emit hitLower: {low_json}");

    let hits_before_low = HOST_EVT_HITS.load(Ordering::SeqCst);
    assert_eq!(
        unsafe { tiny_skyline_dispatch_event(win_id, 1, sv_num, TINY_SKYLINE_EVT_SCROLL, low_json.as_ptr(), low_json.len()) },
        TINY_SKYLINE_OK
    );
    assert_eq!(HOST_EVT_HITS.load(Ordering::SeqCst), hits_before_low + 1, "bound scrolltolower must reach host");

    assert_eq!(tiny_skyline_window_destroy(win_id), TINY_SKYLINE_OK);
}
