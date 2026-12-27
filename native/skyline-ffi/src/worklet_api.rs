//! UI-thread Worklet C ABI (`SharedValue`, physics animations, style mappers, and sync UI event bindings).

use std::ffi::c_void;
use std::ptr;
use std::slice;

use tiny_skyline_core::{WorkletAnimationSpec, WorkletEventBinding, WorkletJsEvalFn};

use crate::abi::*;
use crate::marshal::{slice_from_raw, tiny_skyline_free_buffer, write_owned_bytes};
use crate::registry::schedule_frame_if_registered;

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_register_eval_callback(
    window_id: u32,
    callback: Option<SkylineWorkletEvalCallback>,
    user_data: *mut c_void,
) -> i32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let ud = user_data as usize;
    win.worklet.set_js_evaluator(callback.map(|cb| {
        Box::new(move |hash: u64, code: &str, closure: &str| {
            let mut out_ptr = ptr::null_mut();
            let mut out_len = 0usize;
            let rc = cb(
                hash,
                code.as_ptr(),
                code.len(),
                closure.as_ptr(),
                closure.len(),
                &mut out_ptr,
                &mut out_len,
                ud as *mut c_void,
            );
            if rc != TINY_SKYLINE_OK || out_ptr.is_null() || out_len == 0 {
                return None;
            }
            let slice = slice::from_raw_parts(out_ptr, out_len);
            let s = std::str::from_utf8(slice).ok().map(str::to_owned);
            tiny_skyline_free_buffer(out_ptr, out_len);
            s
        }) as WorkletJsEvalFn
    }));
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_create_shared(
    window_id: u32,
    initial_json_ptr: *const u8,
    initial_json_len: usize,
) -> u32 {
    let Ok(bytes) = slice_from_raw(initial_json_ptr, initial_json_len) else {
        return 0;
    };
    let initial: serde_json::Value = if bytes.is_empty() {
        serde_json::Value::from(0.0)
    } else {
        serde_json::from_slice(bytes).unwrap_or(serde_json::Value::Null)
    };
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return 0;
    };
    let Ok(mut win) = win_arc.lock() else {
        return 0;
    };
    win.worklet.create_shared(initial)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_get_shared_json(
    window_id: u32,
    shared_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let bytes = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(val) = win.worklet.get_shared(shared_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        serde_json::to_vec(val).unwrap_or_else(|_| b"null".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_set_shared_json(
    window_id: u32,
    shared_id: u32,
    value_json_ptr: *const u8,
    value_json_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(value_json_ptr, value_json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(val) = serde_json::from_slice::<serde_json::Value>(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let changed = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        win.worklet.set_shared(shared_id, val)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_start_animation_json(
    window_id: u32,
    shared_id: u32,
    spec_json_ptr: *const u8,
    spec_json_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(spec_json_ptr, spec_json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(spec) = serde_json::from_slice::<WorkletAnimationSpec>(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let ok = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        win.worklet.start_animation(shared_id, spec)
    };
    if !ok {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_worklet_cancel_animation(
    window_id: u32,
    shared_id: u32,
) -> i32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    win.worklet.cancel_animation(shared_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_register_mapper(
    window_id: u32,
    page_id: u32,
    node_str_id_ptr: *const u8,
    node_str_id_len: usize,
    deps_ptr: *const u32,
    deps_len: usize,
    worklet_hash: u64,
    as_string_ptr: *const u8,
    as_string_len: usize,
    closure_json_ptr: *const u8,
    closure_json_len: usize,
) -> u32 {
    let (Ok(node_bytes), Ok(as_bytes), Ok(closure_bytes)) = (
        slice_from_raw(node_str_id_ptr, node_str_id_len),
        slice_from_raw(as_string_ptr, as_string_len),
        slice_from_raw(closure_json_ptr, closure_json_len),
    ) else {
        return 0;
    };
    let (Ok(node_str), Ok(as_string), Ok(closure_json)) = (
        std::str::from_utf8(node_bytes),
        std::str::from_utf8(as_bytes),
        std::str::from_utf8(closure_bytes),
    ) else {
        return 0;
    };
    let deps: Vec<u32> = if deps_len == 0 || deps_ptr.is_null() {
        Vec::new()
    } else {
        slice::from_raw_parts(deps_ptr, deps_len).to_vec()
    };

    let mapper_id = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return 0;
        };
        let Ok(mut win) = win_arc.lock() else {
            return 0;
        };
        let Some(entry) = win.pages.get(&page_id) else {
            return 0;
        };
        let Some(node_id) = entry.page.numeric_id(node_str) else {
            return 0;
        };
        win.worklet.register_mapper(
            page_id,
            node_id,
            deps,
            worklet_hash,
            as_string.to_owned(),
            closure_json.to_owned(),
        )
    };
    if mapper_id != 0 {
        schedule_frame_if_registered(window_id);
    }
    mapper_id
}

#[no_mangle]
pub extern "C" fn tiny_skyline_worklet_unregister_mapper(
    window_id: u32,
    mapper_id: u32,
) -> i32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    if win.worklet.unregister_mapper(mapper_id) {
        TINY_SKYLINE_OK
    } else {
        TINY_SKYLINE_ERR_NOT_FOUND
    }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_register_event_binding(
    window_id: u32,
    page_id: u32,
    node_str_id_ptr: *const u8,
    node_str_id_len: usize,
    event_name_ptr: *const u8,
    event_name_len: usize,
    worklet_hash: u64,
    as_string_ptr: *const u8,
    as_string_len: usize,
    closure_json_ptr: *const u8,
    closure_json_len: usize,
) -> i32 {
    let (Ok(node_bytes), Ok(evt_bytes), Ok(as_bytes), Ok(closure_bytes)) = (
        slice_from_raw(node_str_id_ptr, node_str_id_len),
        slice_from_raw(event_name_ptr, event_name_len),
        slice_from_raw(as_string_ptr, as_string_len),
        slice_from_raw(closure_json_ptr, closure_json_len),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let (Ok(node_str), Ok(event_name), Ok(as_string), Ok(closure_json)) = (
        std::str::from_utf8(node_bytes),
        std::str::from_utf8(evt_bytes),
        std::str::from_utf8(as_bytes),
        std::str::from_utf8(closure_bytes),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(entry) = win.pages.get(&page_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Some(node_id) = entry.page.numeric_id(node_str) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    win.worklet.register_event_binding(WorkletEventBinding {
        page_id,
        node_id,
        event_name: event_name.to_owned(),
        worklet_hash,
        as_string: as_string.to_owned(),
        closure_json: closure_json.to_owned(),
    });
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_unregister_event_binding(
    window_id: u32,
    page_id: u32,
    node_str_id_ptr: *const u8,
    node_str_id_len: usize,
    event_name_ptr: *const u8,
    event_name_len: usize,
) -> i32 {
    let (Ok(node_bytes), Ok(evt_bytes)) = (
        slice_from_raw(node_str_id_ptr, node_str_id_len),
        slice_from_raw(event_name_ptr, event_name_len),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let (Ok(node_str), Ok(event_name)) = (
        std::str::from_utf8(node_bytes),
        std::str::from_utf8(evt_bytes),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(entry) = win.pages.get(&page_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Some(node_id) = entry.page.numeric_id(node_str) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    if win.worklet.unregister_event_binding(page_id, node_id, event_name) {
        TINY_SKYLINE_OK
    } else {
        TINY_SKYLINE_ERR_NOT_FOUND
    }
}

