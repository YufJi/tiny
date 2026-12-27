//! C ABI surface for managing `DesktopEmbedderSession` instances.

use std::collections::HashMap;
use std::ffi::{c_char, CStr};
use std::path::PathBuf;
use std::slice;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};

use crate::flutter_abi::{DynamicFlutterLibrary, FlutterPointerPhase, FlutterPointerSignalKind};
use crate::session::DesktopEmbedderSession;
use crate::{
    TINY_DESKTOP_EMBEDDER_ERR_INVALID, TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND,
    TINY_DESKTOP_EMBEDDER_OK,
};

static NEXT_SESSION_ID: AtomicU32 = AtomicU32::new(1);
static SESSIONS: OnceLock<Mutex<HashMap<u32, DesktopEmbedderSession>>> = OnceLock::new();

fn sessions() -> &'static Mutex<HashMap<u32, DesktopEmbedderSession>> {
    SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

unsafe fn opt_cstr(ptr: *const c_char) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    let s = CStr::from_ptr(ptr).to_str().ok()?;
    if s.is_empty() {
        None
    } else {
        Some(s.to_owned())
    }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_desktop_embedder_create(
    width: f32,
    height: f32,
    dpr: f32,
    shm_backing_path: *const c_char,
    engine_lib_path: *const c_char,
    flutter_assets_path: *const c_char,
    icu_data_path: *const c_char,
) -> u32 {
    let shm_path = opt_cstr(shm_backing_path).map(PathBuf::from);
    let lib_path = opt_cstr(engine_lib_path);
    let assets = opt_cstr(flutter_assets_path).unwrap_or_default();
    let icu = opt_cstr(icu_data_path).unwrap_or_default();

    let flutter_lib = match lib_path {
        Some(path) => match DynamicFlutterLibrary::load(&path) {
            Ok(lib) => Some(lib),
            Err(_) => return 0,
        },
        None => None,
    };

    let session_id = NEXT_SESSION_ID.fetch_add(1, Ordering::Relaxed);
    let Ok(session) = DesktopEmbedderSession::start_with_procs(
        session_id,
        width,
        height,
        dpr,
        shm_path,
        None,
        flutter_lib,
        &assets,
        &icu,
    ) else {
        return 0;
    };
    let Ok(mut map) = sessions().lock() else {
        return 0;
    };
    map.insert(session_id, session);
    session_id
}

#[no_mangle]
pub extern "C" fn tiny_desktop_embedder_destroy(session_id: u32) -> i32 {
    let Ok(mut map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    if map.remove(&session_id).is_some() {
        TINY_DESKTOP_EMBEDDER_OK
    } else {
        TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND
    }
}

#[no_mangle]
pub extern "C" fn tiny_desktop_embedder_window_id(session_id: u32) -> u32 {
    let Ok(map) = sessions().lock() else {
        return 0;
    };
    map.get(&session_id).map(|s| s.window_id).unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn tiny_desktop_embedder_resize(
    session_id: u32,
    width: f32,
    height: f32,
    dpr: f32,
) -> i32 {
    let Ok(mut map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    let Some(session) = map.get_mut(&session_id) else {
        return TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND;
    };
    session.resize(width, height, dpr)
}

#[no_mangle]
pub extern "C" fn tiny_desktop_embedder_send_pointer(
    session_id: u32,
    phase: u32,
    x: f64,
    y: f64,
    scroll_dx: f64,
    scroll_dy: f64,
    signal_kind: u32,
    timestamp_us: u64,
) -> i32 {
    let phase_enum = match phase {
        0 => FlutterPointerPhase::Cancel,
        1 => FlutterPointerPhase::Up,
        2 => FlutterPointerPhase::Down,
        3 => FlutterPointerPhase::Move,
        4 => FlutterPointerPhase::Add,
        5 => FlutterPointerPhase::Remove,
        _ => FlutterPointerPhase::Hover,
    };
    let signal_enum = match signal_kind {
        1 => FlutterPointerSignalKind::Scroll,
        2 => FlutterPointerSignalKind::ScrollInertiaCancel,
        3 => FlutterPointerSignalKind::Scale,
        _ => FlutterPointerSignalKind::None,
    };
    let Ok(map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    let Some(session) = map.get(&session_id) else {
        return TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND;
    };
    session.send_pointer(phase_enum, x, y, scroll_dx, scroll_dy, signal_enum, timestamp_us)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_desktop_embedder_send_text_input(
    session_id: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    if json_ptr.is_null() && json_len > 0 {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    }
    let bytes = if json_len == 0 {
        &[]
    } else {
        slice::from_raw_parts(json_ptr, json_len)
    };
    let Ok(map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    let Some(session) = map.get(&session_id) else {
        return TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND;
    };
    session.send_text_input(bytes)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_desktop_embedder_copy_latest_frame(
    session_id: u32,
    last_frame_id: u32,
    out_rgba: *mut u8,
    capacity: usize,
    out_width: *mut u32,
    out_height: *mut u32,
    out_frame_id: *mut u32,
) -> i32 {
    if out_rgba.is_null() && capacity > 0 {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    }
    let Ok(map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    let Some(session) = map.get(&session_id) else {
        return TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND;
    };
    let dst = if capacity == 0 {
        &mut []
    } else {
        slice::from_raw_parts_mut(out_rgba, capacity)
    };
    let res = session.copy_latest_frame(last_frame_id, dst);
    if !out_width.is_null() {
        *out_width = res.width;
    }
    if !out_height.is_null() {
        *out_height = res.height;
    }
    if !out_frame_id.is_null() {
        *out_frame_id = res.frame_id;
    }
    if res.updated { 1 } else { 0 }
}
