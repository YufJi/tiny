//! Flutter UI-thread VSync `begin_frame`, unified `calculate_layout`, event dispatch, and Sliver mounting.

use std::time::Instant;

use tiny_skyline_core::SkylineViewport;

use crate::abi::*;
use crate::marshal::slice_from_raw;
use crate::registry::{schedule_frame_if_registered, PendingRouteCommand};
use crate::trace_api::{is_any_trace_enabled, now_epoch_us};

/// Flutter UI-thread VSync entrypoint: commits incremental `RenderOp` diffs from each
/// `SkylinePage`, advances CSS `@keyframes` animations, drains queued batches, and
/// invokes `SkylineDartFfiTable.apply_render_ops` strictly outside the registry lock.
#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_begin_frame(window_id: u32, timestamp_us: u64) -> i32 {
    let (apply_cb, push_cb, pop_cb, schedule_cb, route_cmds, drained, any_anim_running): (
        Option<_>,
        Option<_>,
        Option<_>,
        Option<_>,
        Vec<PendingRouteCommand>,
        Vec<(u32, Vec<u8>)>,
        bool,
    ) = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win_guard) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let win = &mut *win_guard;
        let (win_w, win_h, win_dpr) = (win.width, win.height, win.dpr);
        win.last_frame_timestamp_us = timestamp_us;
        let apply_cb = win.dart_table.and_then(|t| t.apply_render_ops);
        let push_cb = win.dart_table.and_then(|t| t.push_page_route);
        let pop_cb = win.dart_table.and_then(|t| t.pop_page_route);
        let schedule_cb = win.dart_table.and_then(|t| t.schedule_frame);
        let mut batches = Vec::new();
        let mut anim_running = false;
        let win_vp = SkylineViewport {
            width: win_w,
            height: win_h,
            pixel_ratio: win_dpr,
            ..Default::default()
        };
        // Never advance RenderCommitTracker diffs before Dart attaches its receiver,
        // otherwise the initial CreateNode/SetRoot batch would be consumed and dropped.
        if apply_cb.is_none() {
            let _ = win
                .worklet
                .tick(timestamp_us, &win_vp, |_, _| (win_w, win_h));
            return TINY_SKYLINE_OK;
        }
        let route_cmds = std::mem::take(&mut win.pending_route_commands);
        let trace_on = is_any_trace_enabled() && win.trace.enabled;
        for &page_id in &win.page_order {
            if let Some(entry) = win.pages.get_mut(&page_id) {
                let t0 = trace_on.then(|| (now_epoch_us(), Instant::now()));
                let committed = entry.page.commit_render_ops();
                let committed_len = committed.len();
                if !committed.is_empty() {
                    batches.push((page_id, committed));
                }
                if let Some((start_us, started)) = t0 {
                    win.trace.record_complete(
                        "skyline.render_commit",
                        "skyline",
                        start_us,
                        started.elapsed().as_secs_f64() * 1_000_000.0,
                        Some(page_id),
                        Some(serde_json::json!({ "tsroBytes": committed_len })),
                    );
                }
                let (anim_ops, still_running) = entry.page.tick_animations(timestamp_us);
                if still_running {
                    anim_running = true;
                }
                if let Some(bytes) = anim_ops {
                    batches.push((page_id, bytes));
                }
                for batch in entry.queued_op_batches.drain(..) {
                    batches.push((page_id, batch));
                }
            }
        }
        let pages = &win.pages;
        let (worklet_batches, worklet_running) =
            win.worklet.tick(timestamp_us, &win_vp, |pid, nid| {
                pages
                    .get(&pid)
                    .and_then(|entry| entry.page.node_box_size(nid))
                    .filter(|(w, h)| *w > 0.0 || *h > 0.0)
                    .unwrap_or((win_w, win_h))
            });
        if worklet_running {
            anim_running = true;
        }
        batches.extend(worklet_batches);
        (apply_cb, push_cb, pop_cb, schedule_cb, route_cmds, batches, anim_running)
    };

    for cmd in route_cmds {
        match cmd {
            PendingRouteCommand::Push { page_id, config } => {
                if let Some(cb) = push_cb {
                    cb(window_id, page_id, config.as_ptr(), config.len());
                }
            }
            PendingRouteCommand::Pop { delta, animated } => {
                if let Some(cb) = pop_cb {
                    cb(window_id, delta, animated);
                }
            }
        }
    }
    if let Some(cb) = apply_cb {
        for (page_id, batch) in &drained {
            cb(window_id, *page_id, batch.as_ptr(), batch.len());
        }
    }
    if any_anim_running {
        if let Some(sched) = schedule_cb {
            sched(window_id);
        }
    }
    TINY_SKYLINE_OK
}

/// Execute `float-pigment-forest` layout on the Flutter UI thread, invoking Dart's synchronous
/// `SkylineDartFfiTable.measure_text` callback (`ui.ParagraphBuilder`) for every measurable leaf.
#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_calculate_layout(
    window_id: u32,
    page_id: u32,
    _root_node_id: u32,
    avail_width: f32,
    avail_height: f32,
    out_rects: *mut SkylineLayoutRect,
    capacity: usize,
) -> i32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let measure_cb = win.dart_table.and_then(|t| t.measure_text);
    let trace_on = is_any_trace_enabled() && win.trace.enabled;
    let layout_t0 = trace_on.then(|| (now_epoch_us(), Instant::now()));
    let Some(entry) = win.pages.get_mut(&page_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };

    let computed = entry.page.calculate_layout_for_dart(
        avail_width,
        avail_height,
        move |node_id, max_w, max_h| {
            if let Some(cb) = measure_cb {
                let mut out_w = 0.0f32;
                let mut out_h = 0.0f32;
                let mut out_baseline = 0.0f32;
                cb(
                    window_id,
                    page_id,
                    node_id,
                    max_w.unwrap_or(-1.0),
                    max_h.unwrap_or(-1.0),
                    &mut out_w,
                    &mut out_h,
                    &mut out_baseline,
                );
                (out_w.max(0.0), out_h.max(0.0))
            } else {
                (0.0, 0.0)
            }
        },
    );
    if let Some((start_us, started)) = layout_t0 {
        win.trace.record_complete(
            "skyline.layout_pass",
            "skyline",
            start_us,
            started.elapsed().as_secs_f64() * 1_000_000.0,
            Some(page_id),
            Some(serde_json::json!({ "rectCount": computed.len() })),
        );
    }

    if !out_rects.is_null() && capacity > 0 {
        let count = computed.len().min(capacity);
        for (idx, rect) in computed.iter().take(count).enumerate() {
            *out_rects.add(idx) = SkylineLayoutRect {
                node_id: rect.node_id,
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
            };
        }
    }
    computed.len() as i32
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_dispatch_event(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    event_kind: u32,
    payload_ptr: *const u8,
    payload_len: usize,
) -> i32 {
    let Ok(payload) = slice_from_raw(payload_ptr, payload_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let (host_cb, worklet_mutated, should_notify_host) = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        if event_kind == TINY_SKYLINE_EVT_SWIPER_CHANGE && node_id > 0 {
            if let Ok(text) = std::str::from_utf8(payload) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(text) {
                    if let Some(cur) = v.get("current").and_then(|c| c.as_u64()) {
                        if let Some(entry) = win.pages.get_mut(&page_id) {
                            entry.page.set_swiper_current_by_numeric_id(node_id, cur as u32);
                        }
                    }
                }
            }
        }
        let evt_name = match event_kind {
            TINY_SKYLINE_EVT_SCROLL => Some("onscrollupdate"),
            TINY_SKYLINE_EVT_POINTER_DOWN
            | TINY_SKYLINE_EVT_POINTER_MOVE
            | TINY_SKYLINE_EVT_POINTER_UP => Some("ongesture"),
            _ => None,
        };
        let mutated = if let Some(name) = evt_name {
            let payload_str = std::str::from_utf8(payload).unwrap_or("{}");
            win.worklet
                .dispatch_ui_event(page_id, node_id, name, payload_str)
        } else {
            false
        };
        let listener_mask = match event_kind {
            TINY_SKYLINE_EVT_SCROLL => {
                tiny_skyline_core::LISTENER_SCROLL
                    | tiny_skyline_core::LISTENER_SCROLL_UPPER
                    | tiny_skyline_core::LISTENER_SCROLL_LOWER
            }
            TINY_SKYLINE_EVT_DRAG_START => tiny_skyline_core::LISTENER_DRAG_START,
            TINY_SKYLINE_EVT_DRAGGING => tiny_skyline_core::LISTENER_DRAGGING,
            TINY_SKYLINE_EVT_DRAG_END => tiny_skyline_core::LISTENER_DRAG_END,
            TINY_SKYLINE_EVT_SCROLL_START => tiny_skyline_core::LISTENER_SCROLL_START,
            TINY_SKYLINE_EVT_SCROLL_END => tiny_skyline_core::LISTENER_SCROLL_END,
            TINY_SKYLINE_EVT_REFRESHER_PULLING => tiny_skyline_core::LISTENER_REFRESHER_PULLING,
            TINY_SKYLINE_EVT_REFRESHER_REFRESH => tiny_skyline_core::LISTENER_REFRESHER_REFRESH,
            TINY_SKYLINE_EVT_REFRESHER_RESTORE => tiny_skyline_core::LISTENER_REFRESHER_RESTORE,
            TINY_SKYLINE_EVT_REFRESHER_ABORT => tiny_skyline_core::LISTENER_REFRESHER_ABORT,
            _ => 0,
        };
        let notify_host = if listener_mask != 0 && node_id > 0 {
            win.pages
                .get(&page_id)
                .map_or(true, |entry| entry.page.should_dispatch_node_event(node_id, listener_mask))
        } else {
            true
        };
        if notify_host && win.host_callback.is_none() {
            win.events.push(DispatchedHostEvent {
                page_id,
                node_id,
                event_kind,
                payload: payload.to_vec(),
            });
        }
        (win.host_callback, mutated, notify_host)
    };
    if worklet_mutated {
        schedule_frame_if_registered(window_id);
    }
    if should_notify_host {
        if let Some(hc) = host_cb {
            (hc.cb)(
                window_id,
                page_id,
                node_id,
                event_kind,
                payload.as_ptr(),
                payload.len(),
                hc.user_data,
            );
        }
    }
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_mount_sliver_child(
    window_id: u32,
    page_id: u32,
    container_id: u32,
    index: u32,
) -> i32 {
    record_sliver_request(window_id, page_id, container_id, index, true)
}

#[no_mangle]
pub extern "C" fn tiny_skyline_unmount_sliver_child(
    window_id: u32,
    page_id: u32,
    container_id: u32,
    index: u32,
) -> i32 {
    record_sliver_request(window_id, page_id, container_id, index, false)
}

fn record_sliver_request(
    window_id: u32,
    page_id: u32,
    container_id: u32,
    index: u32,
    mounted: bool,
) -> i32 {
    let host_cb = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        if !win.pages.contains_key(&page_id) {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        }
        win.sliver_requests.push(SliverMountRequest {
            page_id,
            container_id,
            index,
            mounted,
        });
        win.host_callback
    };
    if let Some(hc) = host_cb {
        let idx_bytes = index.to_le_bytes();
        let kind = if mounted {
            TINY_SKYLINE_EVT_SLIVER_MOUNT
        } else {
            TINY_SKYLINE_EVT_SLIVER_UNMOUNT
        };
        unsafe {
            (hc.cb)(
                window_id,
                page_id,
                container_id,
                kind,
                idx_bytes.as_ptr(),
                idx_bytes.len(),
                hc.user_data,
            );
        }
    }
    TINY_SKYLINE_OK
}

