//! Host-driven interaction mutators: hover, image metrics, scroll, view animations, input, and external textures.

use tiny_skyline_core::{ClearViewAnimationRequest, ViewAnimationRequest, INVALID_NODE_ID};

use crate::abi::*;
use crate::marshal::{slice_from_raw, write_owned_bytes};
use crate::registry::schedule_frame_if_registered;

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_set_hover_active(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    active: u8,
) -> i32 {
    let Ok(id_bytes) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let changed = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.set_hover_active(id, active != 0)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_set_image_metrics(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    natural_width: f32,
    natural_height: f32,
) -> i32 {
    let changed = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(str_id) = entry.page.string_id(node_id).map(str::to_owned) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry
            .page
            .set_image_metrics(&str_id, natural_width, natural_height)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_set_image_metrics_by_str(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    natural_width: f32,
    natural_height: f32,
) -> i32 {
    let Ok(id_bytes) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let changed = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry
            .page
            .set_image_metrics(id, natural_width, natural_height)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_scroll_node_to(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    scroll_left: f32,
    scroll_top: f32,
    out_json_ptr: *mut *mut u8,
    out_json_len: *mut usize,
) -> i32 {
    let (json, needs_frame) = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let has_worklet_scroll = win.worklet.has_event_binding(page_id, node_id, "onscrollupdate");
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(str_id) = entry.page.string_id(node_id).map(str::to_owned) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let left_opt = (scroll_left.is_finite() && scroll_left >= 0.0).then_some(scroll_left);
        let top_opt = (scroll_top.is_finite() && scroll_top >= 0.0).then_some(scroll_top);
        let (ev, anim_mutated) = entry.page.scroll_node_to_ex(&str_id, left_opt, top_opt);
        let emit_ev = ev.filter(|e| {
            has_worklet_scroll
                || entry
                    .page
                    .should_dispatch_scroll_change(node_id, e.hit_upper, e.hit_lower)
        });
        let json = match emit_ev {
            Some(e) => serde_json::to_vec(&e).unwrap_or_else(|_| b"null".to_vec()),
            None => b"null".to_vec(),
        };
        (json, anim_mutated)
    };
    if needs_frame {
        schedule_frame_if_registered(window_id);
    }
    if !out_json_ptr.is_null() && !out_json_len.is_null() {
        write_owned_bytes(json, out_json_ptr, out_json_len)
    } else {
        TINY_SKYLINE_OK
    }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_play_animation_json(
    window_id: u32,
    page_id: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(json_ptr, json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(req) = serde_json::from_slice::<ViewAnimationRequest>(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let applied = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.play_view_animation(req)
    };
    if applied {
        schedule_frame_if_registered(window_id);
    }
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_clear_animation_json(
    window_id: u32,
    page_id: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(json_ptr, json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(req) = serde_json::from_slice::<ClearViewAnimationRequest>(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let changed = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.clear_view_animation(req)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_scroll_node_by_str(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    delta_x: f32,
    delta_y: f32,
    out_json_ptr: *mut *mut u8,
    out_json_len: *mut usize,
) -> i32 {
    let Ok(id_bytes) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let json = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let ev = entry.page.scroll_node_by(id, delta_x, delta_y);
        let has_anim = entry.page.has_scroll_animations();
        (serde_json::to_vec(&ev).unwrap_or_else(|_| b"null".to_vec()), has_anim)
    };
    let (json, has_anim) = json;
    if has_anim {
        schedule_frame_if_registered(window_id);
    }
    if !out_json_ptr.is_null() && !out_json_len.is_null() {
        write_owned_bytes(json, out_json_ptr, out_json_len)
    } else {
        TINY_SKYLINE_OK
    }
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_set_input_focused(
    window_id: u32,
    page_id: u32,
    node_id: u32,
) -> i32 {
    {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let target = if node_id == INVALID_NODE_ID {
            None
        } else {
            entry.page.string_id(node_id).map(str::to_owned)
        };
        entry.page.set_input_focused(target.as_deref());
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_set_input_value(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    val_ptr: *const u8,
    val_len: usize,
) -> i32 {
    let Ok(val_bytes) = slice_from_raw(val_ptr, val_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(val) = std::str::from_utf8(val_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let changed = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(str_id) = entry.page.string_id(node_id).map(str::to_owned) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.set_input_value(&str_id, val)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_set_texture_id(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    texture_id: i64,
) -> i32 {
    let Ok(id_bytes) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(str_id) = std::str::from_utf8(id_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let tex = if texture_id >= 0 { Some(texture_id) } else { None };
    let changed = {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.set_texture_id(str_id, tex)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

