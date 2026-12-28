//! Page lifecycle, viewport, stylesheet loading (source + `.fpcssb`), tree ops, and CSS compiler C ABI.

use std::num::NonZeroUsize;
use std::time::Instant;

use tiny_skyline_core::{
    compile_stylesheet_bincode, decode_tsno_skyline_ops, validate_stylesheet_bincode,
    BincodeStyleSheetInput, RenderOpDecoder, SkylineFeatureFlags, StyleSheetInput,
};

use crate::abi::*;
use crate::marshal::{slice_from_raw, write_owned_bytes};
use crate::registry::{schedule_frame_if_registered, SkylineFfiPage};
use crate::trace_api::{is_any_trace_enabled, now_epoch_us};

#[no_mangle]
pub extern "C" fn tiny_skyline_page_create(
    window_id: u32,
    page_id: u32,
    width: f32,
    height: f32,
    dpr: f32,
) -> i32 {
    if page_id == 0 {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    }
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let w = if width > 0.0 { width } else { win.width };
    let h = if height > 0.0 { height } else { win.height };
    let r = if dpr > 0.0 { dpr } else { win.dpr };
    if !win.pages.contains_key(&page_id) {
        win.page_order.push(page_id);
    }
    win.pages.insert(page_id, SkylineFfiPage::new(w, h, r));
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_destroy(window_id: u32, page_id: u32) -> i32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    win.page_order.retain(|&id| id != page_id);
    win.worklet.clear_page_mappers(page_id);
    if win.pages.remove(&page_id).is_some() {
        TINY_SKYLINE_OK
    } else {
        TINY_SKYLINE_ERR_NOT_FOUND
    }
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_set_viewport(
    window_id: u32,
    page_id: u32,
    width: f32,
    height: f32,
    dpr: f32,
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
        let mut vp = entry.page.viewport().clone();
        if width.is_finite() && width > 0.0 {
            vp.width = width;
        }
        if height.is_finite() && height > 0.0 {
            vp.height = height;
        }
        if dpr.is_finite() && dpr > 0.0 {
            vp.pixel_ratio = dpr;
        }
        entry.page.set_viewport(vp);
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_set_scroll_top(
    window_id: u32,
    page_id: u32,
    scroll_top: f32,
) -> i32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(entry) = win.pages.get_mut(&page_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    entry.page.set_scroll_top(scroll_top.max(0.0));
    TINY_SKYLINE_OK
}


#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_set_feature_flags_json(
    window_id: u32,
    page_id: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(json_ptr, json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(flags) = serde_json::from_slice::<SkylineFeatureFlags>(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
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
        entry.page.set_feature_flags(flags);
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_clear_style_sheets(window_id: u32, page_id: u32) -> i32 {
    let Ok(win_arc) = crate::registry::get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(entry) = win.pages.get_mut(&page_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    entry.page.clear_style_sheets();
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_append_source_stylesheet(
    window_id: u32,
    page_id: u32,
    path_ptr: *const u8,
    path_len: usize,
    content_ptr: *const u8,
    content_len: usize,
    scope_id: u32,
) -> i32 {
    let Ok(path_bytes) = slice_from_raw(path_ptr, path_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(content_bytes) = slice_from_raw(content_ptr, content_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let (Ok(path), Ok(content)) = (
        std::str::from_utf8(path_bytes),
        std::str::from_utf8(content_bytes),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };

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
        entry.page.append_style_sheet(StyleSheetInput {
            path: path.to_owned(),
            content: content.to_owned(),
            scope_id: NonZeroUsize::new(scope_id as usize).map(NonZeroUsize::get),
        });
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_append_bincode_stylesheet(
    window_id: u32,
    page_id: u32,
    path_ptr: *const u8,
    path_len: usize,
    bytes_ptr: *const u8,
    bytes_len: usize,
    scope_id: u32,
) -> i32 {
    let Ok(path_bytes) = slice_from_raw(path_ptr, path_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(path) = std::str::from_utf8(path_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(bincode) = slice_from_raw(bytes_ptr, bytes_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    if validate_stylesheet_bincode(path, bincode).is_err() {
        return TINY_SKYLINE_ERR_DECODE;
    }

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
        entry
            .page
            .append_style_sheet_bincode(BincodeStyleSheetInput {
                path: path.to_owned(),
                bincode: bincode.to_vec(),
                scope_id: NonZeroUsize::new(scope_id as usize).map(NonZeroUsize::get),
            });
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

/// Apply a zero-copy `"TSNO"` v1 binary batch directly to a Skyline page (ADR-0037 Phase 2B).
#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_apply_ops_binary(
    window_id: u32,
    page_id: u32,
    tsno_ptr: *const u8,
    tsno_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(tsno_ptr, tsno_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(ops) = decode_tsno_skyline_ops(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    {
        let Ok(win_arc) = crate::registry::get_window(window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Ok(mut win) = win_arc.lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let trace_on = is_any_trace_enabled() && win.trace.enabled;
        let t0 = trace_on.then(|| (now_epoch_us(), Instant::now()));
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.apply_ops(&ops);
        if let Some((start_us, started)) = t0 {
            win.trace.record_complete(
                "skyline.apply_ops_binary",
                "skyline",
                start_us,
                started.elapsed().as_secs_f64() * 1_000_000.0,
                Some(page_id),
                Some(serde_json::json!({ "opCount": ops.len(), "tsnoBytes": bytes.len() })),
            );
        }
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_enqueue_render_ops(
    window_id: u32,
    page_id: u32,
    ops_ptr: *const u8,
    ops_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(ops_ptr, ops_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    if RenderOpDecoder::decode_all(bytes).is_err() {
        return TINY_SKYLINE_ERR_DECODE;
    }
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
        entry.queued_op_batches.push(bytes.to_vec());
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}


#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_compile_css_bincode(
    path_ptr: *const u8,
    path_len: usize,
    src_ptr: *const u8,
    src_len: usize,
    global_scope: u8,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    if out_ptr.is_null() || out_len.is_null() {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    }
    let Ok(path_bytes) = slice_from_raw(path_ptr, path_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(src_bytes) = slice_from_raw(src_ptr, src_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let (Ok(path), Ok(source)) = (
        std::str::from_utf8(path_bytes),
        std::str::from_utf8(src_bytes),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };

    let compiled = compile_stylesheet_bincode(path, source, global_scope != 0);
    write_owned_bytes(compiled.bincode, out_ptr, out_len)
}
