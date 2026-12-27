//! Read-only page queries: gesture axes, node IDs, hit-test, measure, computed style, inspect tree, and hover config.

use tiny_skyline_core::INVALID_NODE_ID;

use crate::abi::*;
use crate::marshal::{slice_from_raw, write_owned_bytes};

#[no_mangle]
pub extern "C" fn tiny_skyline_page_gesture_axes_at(
    window_id: u32,
    page_id: u32,
    x: f32,
    y: f32,
) -> u32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return 0;
    };
    let Ok(mut win) = win_arc.lock() else {
        return 0;
    };
    let Some(entry) = win.pages.get_mut(&page_id) else {
        return 0;
    };
    entry.page.gesture_axes_at(x, y)
}


#[no_mangle]
pub extern "C" fn tiny_skyline_page_root_node_id(window_id: u32, page_id: u32) -> u32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return INVALID_NODE_ID;
    };
    let Ok(win) = win_arc.lock() else {
        return INVALID_NODE_ID;
    };
    win.pages
        .get(&page_id)
        .and_then(|p| p.page.root_numeric_id())
        .unwrap_or(INVALID_NODE_ID)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_node_string_id(
    window_id: u32,
    page_id: u32,
    node_id: u32,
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
        let Some(entry) = win.pages.get(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(s) = entry.page.string_id(node_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        s.as_bytes().to_vec()
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_hit_test_json(
    window_id: u32,
    page_id: u32,
    x: f32,
    y: f32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let bytes = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let hit = entry.page.hit_test(x, y);
        serde_json::to_vec(&hit).unwrap_or_else(|_| b"null".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_measure_json(
    window_id: u32,
    page_id: u32,
    ids_json_ptr: *const u8,
    ids_json_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let Ok(ids_raw) = slice_from_raw(ids_json_ptr, ids_json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(ids) = serde_json::from_slice::<Vec<String>>(ids_raw) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let bytes = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let rects = entry.page.measure(&ids);
        serde_json::to_vec(&rects).unwrap_or_else(|_| b"{}".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_get_computed_style_json(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    props_json_ptr: *const u8,
    props_json_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let Ok(id_raw) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_raw) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(props_raw) = slice_from_raw(props_json_ptr, props_json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(props) = serde_json::from_slice::<Vec<String>>(props_raw) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let bytes = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let map = entry.page.get_computed_style(id, &props);
        serde_json::to_vec(&map).unwrap_or_else(|_| b"{}".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_inspect_tree_json(
    window_id: u32,
    page_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let bytes = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let tree = entry.page.inspect_tree();
        serde_json::to_vec(&tree).unwrap_or_else(|_| b"null".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_hover_config_json(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let Ok(id_raw) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_raw) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let bytes = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        match entry.page.hover_config(id) {
            Some((classes, start_time, stay_time, stop_propagation)) => serde_json::to_vec(
                &HoverConfigPayload {
                    classes,
                    start_time,
                    stay_time,
                    stop_propagation,
                },
            )
            .unwrap_or_else(|_| b"null".to_vec()),
            None => b"null".to_vec(),
        }
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}
