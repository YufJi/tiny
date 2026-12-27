//! Window lifecycle, Dart FFI table registration, route command queue, and event/sliver drain APIs.

use std::ffi::c_void;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

use crate::abi::*;
use crate::marshal::{slice_from_raw, write_owned_bytes};
use crate::registry::{
    schedule_frame_if_registered, windows_map, with_window, PendingRouteCommand,
    SkylineFfiWindow, LATEST_WINDOW_ID, NEXT_WINDOW_ID,
};

#[no_mangle]
pub extern "C" fn tiny_skyline_window_create(width: f32, height: f32, dpr: f32) -> u32 {
    let window_id = NEXT_WINDOW_ID.fetch_add(1, Ordering::Relaxed);
    let Ok(mut map) = windows_map().write() else {
        return 0;
    };
    map.insert(
        window_id,
        Arc::new(Mutex::new(SkylineFfiWindow::new(width, height, dpr))),
    );
    LATEST_WINDOW_ID.store(window_id, Ordering::Release);
    window_id
}

#[no_mangle]
pub extern "C" fn tiny_skyline_latest_window_id() -> u32 {
    LATEST_WINDOW_ID.load(Ordering::Acquire)
}

#[no_mangle]
pub extern "C" fn tiny_skyline_window_destroy(window_id: u32) -> i32 {
    let Ok(mut map) = windows_map().write() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    if map.remove(&window_id).is_some() {
        if LATEST_WINDOW_ID.load(Ordering::Acquire) == window_id {
            let next_latest = map.keys().copied().max().unwrap_or(0);
            LATEST_WINDOW_ID.store(next_latest, Ordering::Release);
        }
        TINY_SKYLINE_OK
    } else {
        TINY_SKYLINE_ERR_NOT_FOUND
    }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_register_dart_table(
    window_id: u32,
    table: *const SkylineDartFfiTable,
) -> i32 {
    if table.is_null() {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    }
    let copied = *table;
    if copied.abi_version != TINY_SKYLINE_FFI_ABI_VERSION {
        return TINY_SKYLINE_ERR_ABI_MISMATCH;
    }
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    win.dart_table = Some(copied);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_unregister_dart_table(window_id: u32) -> i32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    win.dart_table = None;
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_register_host_event_callback(
    window_id: u32,
    callback: Option<SkylineHostEventCallback>,
    user_data: *mut c_void,
) -> i32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    win.host_callback = callback.map(|cb| RegisteredHostCallback { cb, user_data });
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_window_push_page_route(
    window_id: u32,
    page_id: u32,
    config_ptr: *const u8,
    config_len: usize,
) -> i32 {
    let Ok(cfg) = slice_from_raw(config_ptr, config_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let cfg_owned = cfg.to_vec();
    // Never call isolate-local Dart callbacks directly from host/main threads;
    // enqueue the route command and wake Dart via the thread-safe listener `schedule_frame`.
    {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        if !win.pages.contains_key(&page_id) {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        }
        win.pending_route_commands.push(PendingRouteCommand::Push {
            page_id,
            config: cfg_owned,
        });
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_window_pop_page_route(
    window_id: u32,
    delta: u32,
    animated: u8,
) -> i32 {
    {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        win.pending_route_commands.push(PendingRouteCommand::Pop {
            delta: delta.max(1),
            animated,
        });
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}


#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_window_drain_events_json(
    window_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let items: Vec<serde_json::Value> = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let drained = std::mem::take(&mut win.events);
        drained
            .into_iter()
            .map(|ev| {
                let node_str = win
                    .pages
                    .get(&ev.page_id)
                    .and_then(|p| p.page.string_id(ev.node_id))
                    .unwrap_or("")
                    .to_owned();
                let payload_val = serde_json::from_slice::<serde_json::Value>(&ev.payload)
                    .unwrap_or_else(|_| {
                        serde_json::Value::String(String::from_utf8_lossy(&ev.payload).into_owned())
                    });
                serde_json::json!({
                    "pageId": ev.page_id,
                    "nodeId": ev.node_id,
                    "nodeStrId": node_str,
                    "eventKind": ev.event_kind,
                    "payload": payload_val,
                })
            })
            .collect()
    };
    let bytes = serde_json::to_vec(&items).unwrap_or_else(|_| b"[]".to_vec());
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_window_drain_sliver_requests_json(
    window_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let items: Vec<serde_json::Value> = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let drained = std::mem::take(&mut win.sliver_requests);
        drained
            .into_iter()
            .map(|req| {
                let container_str = win
                    .pages
                    .get(&req.page_id)
                    .and_then(|p| p.page.string_id(req.container_id))
                    .unwrap_or("")
                    .to_owned();
                serde_json::json!({
                    "pageId": req.page_id,
                    "containerId": req.container_id,
                    "containerStrId": container_str,
                    "index": req.index,
                    "mounted": req.mounted,
                })
            })
            .collect()
    };
    let bytes = serde_json::to_vec(&items).unwrap_or_else(|_| b"[]".to_vec());
    write_owned_bytes(bytes, out_ptr, out_len)
}


pub fn drain_dispatched_events(window_id: u32) -> Vec<DispatchedHostEvent> {
    with_window(window_id, |win| std::mem::take(&mut win.events)).unwrap_or_default()
}

pub fn drain_sliver_requests(window_id: u32) -> Vec<SliverMountRequest> {
    with_window(window_id, |win| std::mem::take(&mut win.sliver_requests)).unwrap_or_default()
}
