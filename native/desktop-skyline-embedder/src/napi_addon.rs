//! Zero-dependency Node-API (N-API v8) `.node` addon entrypoint for Node.js & Electron.
//!
//! Exposes `tiny_desktop_embedder_*`, `tiny_skyline_page_*`, `tiny_skyline_worklet_*`,
//! and `compileCssBincode` directly to `apps/devtool-desktop` (`utilityProcess`) and
//! `tools/cli` without any external N-API crate or Node/Electron V8 ABI coupling.

use std::ffi::{c_char, c_void, CString};
use std::ptr;
use std::slice;

use crate::{
    tiny_desktop_embedder_copy_latest_frame, tiny_desktop_embedder_create,
    tiny_desktop_embedder_destroy, tiny_desktop_embedder_resize,
    tiny_desktop_embedder_send_pointer, tiny_desktop_embedder_send_text_input,
    tiny_desktop_embedder_window_id,
};
use tiny_skyline_ffi::{
    tiny_skyline_abi_version, tiny_skyline_begin_frame, tiny_skyline_compile_css_bincode,
    tiny_skyline_free_buffer, tiny_skyline_page_append_bincode_stylesheet,
    tiny_skyline_page_append_source_stylesheet, tiny_skyline_page_apply_ops_json,
    tiny_skyline_page_clear_style_sheets, tiny_skyline_page_create, tiny_skyline_page_destroy,
    tiny_skyline_page_hit_test_json, tiny_skyline_page_inspect_tree_json,
    tiny_skyline_page_measure_json, tiny_skyline_page_set_texture_id,
    tiny_skyline_window_drain_events_json, tiny_skyline_window_drain_sliver_requests_json,
    tiny_skyline_worklet_cancel_animation, tiny_skyline_worklet_create_shared,
    tiny_skyline_worklet_get_shared_json, tiny_skyline_worklet_register_event_binding,
    tiny_skyline_worklet_register_mapper, tiny_skyline_worklet_set_shared_json,
    tiny_skyline_worklet_start_animation_json, tiny_skyline_worklet_unregister_event_binding,
    tiny_skyline_worklet_unregister_mapper, TINY_SKYLINE_OK,
};

#[allow(non_camel_case_types)]
pub type napi_env = *mut c_void;
#[allow(non_camel_case_types)]
pub type napi_value = *mut c_void;
#[allow(non_camel_case_types)]
pub type napi_callback_info = *mut c_void;
#[allow(non_camel_case_types)]
type napi_status = i32;
#[allow(non_camel_case_types)]
type napi_callback = unsafe extern "C" fn(env: napi_env, info: napi_callback_info) -> napi_value;

const NAPI_OK: napi_status = 0;
const NAPI_AUTO_LENGTH: usize = usize::MAX;

extern "C" {
    fn napi_create_function(
        env: napi_env,
        utf8name: *const c_char,
        length: usize,
        cb: napi_callback,
        data: *mut c_void,
        result: *mut napi_value,
    ) -> napi_status;
    fn napi_set_named_property(
        env: napi_env,
        object: napi_value,
        utf8name: *const c_char,
        value: napi_value,
    ) -> napi_status;
    fn napi_get_cb_info(
        env: napi_env,
        cbinfo: napi_callback_info,
        argc: *mut usize,
        argv: *mut napi_value,
        this_arg: *mut napi_value,
        data: *mut *mut c_void,
    ) -> napi_status;
    fn napi_get_value_uint32(env: napi_env, value: napi_value, result: *mut u32) -> napi_status;
    fn napi_get_value_double(env: napi_env, value: napi_value, result: *mut f64) -> napi_status;
    fn napi_get_value_bool(env: napi_env, value: napi_value, result: *mut bool) -> napi_status;
    fn napi_get_value_string_utf8(
        env: napi_env,
        value: napi_value,
        buf: *mut c_char,
        bufsize: usize,
        result: *mut usize,
    ) -> napi_status;
    fn napi_get_buffer_info(
        env: napi_env,
        value: napi_value,
        data: *mut *mut c_void,
        length: *mut usize,
    ) -> napi_status;
    fn napi_get_typedarray_info(
        env: napi_env,
        typedarray: napi_value,
        ta_type: *mut i32,
        length: *mut usize,
        data: *mut *mut c_void,
        arraybuffer: *mut napi_value,
        byte_offset: *mut usize,
    ) -> napi_status;
    fn napi_is_buffer(env: napi_env, value: napi_value, result: *mut bool) -> napi_status;
    fn napi_is_array(env: napi_env, value: napi_value, result: *mut bool) -> napi_status;
    fn napi_get_array_length(env: napi_env, value: napi_value, result: *mut u32) -> napi_status;
    fn napi_get_element(
        env: napi_env,
        object: napi_value,
        index: u32,
        result: *mut napi_value,
    ) -> napi_status;
    fn napi_create_uint32(env: napi_env, value: u32, result: *mut napi_value) -> napi_status;
    fn napi_create_int32(env: napi_env, value: i32, result: *mut napi_value) -> napi_status;
    fn napi_get_boolean(env: napi_env, value: bool, result: *mut napi_value) -> napi_status;
    fn napi_create_string_utf8(
        env: napi_env,
        str_ptr: *const c_char,
        length: usize,
        result: *mut napi_value,
    ) -> napi_status;
    fn napi_create_buffer_copy(
        env: napi_env,
        length: usize,
        data: *const c_void,
        result_data: *mut *mut c_void,
        result: *mut napi_value,
    ) -> napi_status;
    fn napi_create_object(env: napi_env, result: *mut napi_value) -> napi_status;
    fn napi_get_undefined(env: napi_env, result: *mut napi_value) -> napi_status;
}

unsafe fn get_args<const N: usize>(
    env: napi_env,
    info: napi_callback_info,
) -> (usize, [napi_value; N]) {
    let mut argv = [ptr::null_mut(); N];
    let mut argc = N;
    napi_get_cb_info(
        env,
        info,
        &mut argc,
        argv.as_mut_ptr(),
        ptr::null_mut(),
        ptr::null_mut(),
    );
    (argc, argv)
}

unsafe fn arg_u32(env: napi_env, val: napi_value) -> u32 {
    let mut out = 0u32;
    if !val.is_null() {
        let _ = napi_get_value_uint32(env, val, &mut out);
    }
    out
}

unsafe fn arg_f64(env: napi_env, val: napi_value) -> f64 {
    let mut out = 0.0f64;
    if !val.is_null() {
        let _ = napi_get_value_double(env, val, &mut out);
    }
    out
}

unsafe fn arg_bool(env: napi_env, val: napi_value) -> bool {
    let mut out = false;
    if !val.is_null() {
        let _ = napi_get_value_bool(env, val, &mut out);
    }
    out
}

unsafe fn arg_string(env: napi_env, val: napi_value) -> String {
    if val.is_null() {
        return String::new();
    }
    let mut len = 0usize;
    if napi_get_value_string_utf8(env, val, ptr::null_mut(), 0, &mut len) != NAPI_OK || len == 0 {
        return String::new();
    }
    let mut buf = vec![0u8; len + 1];
    let mut copied = 0usize;
    let _ = napi_get_value_string_utf8(env, val, buf.as_mut_ptr() as *mut c_char, len + 1, &mut copied);
    buf.truncate(copied);
    String::from_utf8(buf).unwrap_or_default()
}

unsafe fn arg_bytes(env: napi_env, val: napi_value) -> Vec<u8> {
    if val.is_null() {
        return Vec::new();
    }
    let mut is_buf = false;
    if napi_is_buffer(env, val, &mut is_buf) == NAPI_OK && is_buf {
        let mut data = ptr::null_mut();
        let mut len = 0usize;
        if napi_get_buffer_info(env, val, &mut data, &mut len) == NAPI_OK
            && !data.is_null()
            && len > 0
        {
            return slice::from_raw_parts(data as *const u8, len).to_vec();
        }
        return Vec::new();
    }
    let mut ta_type = 0i32;
    let mut len = 0usize;
    let mut data = ptr::null_mut();
    if napi_get_typedarray_info(
        env,
        val,
        &mut ta_type,
        &mut len,
        &mut data,
        ptr::null_mut(),
        ptr::null_mut(),
    ) == NAPI_OK
        && !data.is_null()
        && len > 0
    {
        return slice::from_raw_parts(data as *const u8, len).to_vec();
    }
    Vec::new()
}

unsafe fn make_u32(env: napi_env, v: u32) -> napi_value {
    let mut out = ptr::null_mut();
    let _ = napi_create_uint32(env, v, &mut out);
    out
}

unsafe fn make_i32(env: napi_env, v: i32) -> napi_value {
    let mut out = ptr::null_mut();
    let _ = napi_create_int32(env, v, &mut out);
    out
}

unsafe fn make_bool(env: napi_env, v: bool) -> napi_value {
    let mut out = ptr::null_mut();
    let _ = napi_get_boolean(env, v, &mut out);
    out
}

unsafe fn make_string(env: napi_env, s: &str) -> napi_value {
    let mut out = ptr::null_mut();
    let _ = napi_create_string_utf8(env, s.as_ptr() as *const c_char, s.len(), &mut out);
    out
}

unsafe fn make_buffer(env: napi_env, bytes: &[u8]) -> napi_value {
    let mut out = ptr::null_mut();
    let _ = napi_create_buffer_copy(
        env,
        bytes.len(),
        bytes.as_ptr() as *const c_void,
        ptr::null_mut(),
        &mut out,
    );
    out
}

unsafe fn make_owned_rust_string(
    env: napi_env,
    call: impl FnOnce(*mut *mut u8, *mut usize) -> i32,
) -> napi_value {
    let mut out_ptr = ptr::null_mut();
    let mut out_len = 0usize;
    let rc = call(&mut out_ptr, &mut out_len);
    if rc != TINY_SKYLINE_OK || out_ptr.is_null() || out_len == 0 {
        return make_string(env, "null");
    }
    let slice = slice::from_raw_parts(out_ptr, out_len);
    let s = std::str::from_utf8(slice).unwrap_or("null").to_owned();
    tiny_skyline_free_buffer(out_ptr, out_len);
    make_string(env, &s)
}

unsafe fn export_fn(env: napi_env, exports: napi_value, name: &str, cb: napi_callback) {
    let cname = CString::new(name).unwrap();
    let mut fn_val = ptr::null_mut();
    if napi_create_function(env, cname.as_ptr(), NAPI_AUTO_LENGTH, cb, ptr::null_mut(), &mut fn_val)
        == NAPI_OK
    {
        let _ = napi_set_named_property(env, exports, cname.as_ptr(), fn_val);
    }
}

unsafe extern "C" fn js_abi_version(env: napi_env, _info: napi_callback_info) -> napi_value {
    make_u32(env, tiny_skyline_abi_version())
}

unsafe extern "C" fn js_compile_css_bincode(env: napi_env, info: napi_callback_info) -> napi_value {
    let (argc, argv) = get_args::<3>(env, info);
    let path = if argc > 0 { arg_string(env, argv[0]) } else { String::new() };
    let css = if argc > 1 { arg_string(env, argv[1]) } else { String::new() };
    let global_scope = if argc > 2 { u8::from(arg_bool(env, argv[2])) } else { 0 };

    let mut out_ptr = ptr::null_mut();
    let mut out_len = 0usize;
    let rc = tiny_skyline_compile_css_bincode(
        path.as_ptr(),
        path.len(),
        css.as_ptr(),
        css.len(),
        global_scope,
        &mut out_ptr,
        &mut out_len,
    );
    if rc != TINY_SKYLINE_OK || out_ptr.is_null() || out_len == 0 {
        return make_buffer(env, &[]);
    }
    let slice = slice::from_raw_parts(out_ptr, out_len);
    let buf = make_buffer(env, slice);
    tiny_skyline_free_buffer(out_ptr, out_len);
    buf
}

unsafe extern "C" fn js_create_session(env: napi_env, info: napi_callback_info) -> napi_value {
    let (argc, argv) = get_args::<7>(env, info);
    let width = if argc > 0 { arg_f64(env, argv[0]) as f32 } else { 375.0 };
    let height = if argc > 1 { arg_f64(env, argv[1]) as f32 } else { 812.0 };
    let dpr = if argc > 2 { arg_f64(env, argv[2]) as f32 } else { 2.0 };
    let shm = if argc > 3 { arg_string(env, argv[3]) } else { String::new() };
    let engine_lib = if argc > 4 { arg_string(env, argv[4]) } else { String::new() };
    let assets = if argc > 5 { arg_string(env, argv[5]) } else { String::new() };
    let icu = if argc > 6 { arg_string(env, argv[6]) } else { String::new() };

    let c_shm = CString::new(shm).ok();
    let c_lib = CString::new(engine_lib).ok();
    let c_assets = CString::new(assets).ok();
    let c_icu = CString::new(icu).ok();
    let id = tiny_desktop_embedder_create(
        width,
        height,
        dpr,
        c_shm.as_ref().map_or(ptr::null(), |s| s.as_ptr()),
        c_lib.as_ref().map_or(ptr::null(), |s| s.as_ptr()),
        c_assets.as_ref().map_or(ptr::null(), |s| s.as_ptr()),
        c_icu.as_ref().map_or(ptr::null(), |s| s.as_ptr()),
    );
    make_u32(env, id)
}

unsafe extern "C" fn js_destroy_session(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<1>(env, info);
    make_i32(env, tiny_desktop_embedder_destroy(arg_u32(env, argv[0])))
}

unsafe extern "C" fn js_window_id_of(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<1>(env, info);
    make_u32(env, tiny_desktop_embedder_window_id(arg_u32(env, argv[0])))
}

unsafe extern "C" fn js_resize_session(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<4>(env, info);
    make_i32(
        env,
        tiny_desktop_embedder_resize(
            arg_u32(env, argv[0]),
            arg_f64(env, argv[1]) as f32,
            arg_f64(env, argv[2]) as f32,
            arg_f64(env, argv[3]) as f32,
        ),
    )
}

unsafe extern "C" fn js_send_pointer(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<8>(env, info);
    make_i32(
        env,
        tiny_desktop_embedder_send_pointer(
            arg_u32(env, argv[0]),
            arg_u32(env, argv[1]),
            arg_f64(env, argv[2]),
            arg_f64(env, argv[3]),
            arg_f64(env, argv[4]),
            arg_f64(env, argv[5]),
            arg_u32(env, argv[6]),
            arg_f64(env, argv[7]) as u64,
        ),
    )
}

unsafe extern "C" fn js_send_text_input(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<2>(env, info);
    let json = arg_string(env, argv[1]);
    make_i32(
        env,
        tiny_desktop_embedder_send_text_input(arg_u32(env, argv[0]), json.as_ptr(), json.len()),
    )
}

unsafe extern "C" fn js_copy_latest_frame(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<3>(env, info);
    let session_id = arg_u32(env, argv[0]);
    let last_frame_id = arg_u32(env, argv[1]);
    let mut ta_type = 0i32;
    let mut len = 0usize;
    let mut data = ptr::null_mut();
    let _ = napi_get_typedarray_info(
        env,
        argv[2],
        &mut ta_type,
        &mut len,
        &mut data,
        ptr::null_mut(),
        ptr::null_mut(),
    );
    let mut width = 0u32;
    let mut height = 0u32;
    let mut frame_id = 0u32;
    let rc = tiny_desktop_embedder_copy_latest_frame(
        session_id,
        last_frame_id,
        data as *mut u8,
        len,
        &mut width,
        &mut height,
        &mut frame_id,
    );
    let mut obj = ptr::null_mut();
    let _ = napi_create_object(env, &mut obj);
    let set = |k: &str, v: napi_value| {
        let ck = CString::new(k).unwrap();
        let _ = napi_set_named_property(env, obj, ck.as_ptr(), v);
    };
    set("updated", make_bool(env, rc == 1));
    set("frameId", make_u32(env, frame_id));
    set("width", make_u32(env, width));
    set("height", make_u32(env, height));
    obj
}

unsafe extern "C" fn js_create_page(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<5>(env, info);
    make_i32(
        env,
        tiny_skyline_page_create(
            arg_u32(env, argv[0]),
            arg_u32(env, argv[1]),
            arg_f64(env, argv[2]) as f32,
            arg_f64(env, argv[3]) as f32,
            arg_f64(env, argv[4]) as f32,
        ),
    )
}

unsafe extern "C" fn js_destroy_page(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<2>(env, info);
    make_i32(env, tiny_skyline_page_destroy(arg_u32(env, argv[0]), arg_u32(env, argv[1])))
}

unsafe extern "C" fn js_clear_style_sheets(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<2>(env, info);
    make_i32(
        env,
        tiny_skyline_page_clear_style_sheets(arg_u32(env, argv[0]), arg_u32(env, argv[1])),
    )
}

unsafe extern "C" fn js_append_source_stylesheet(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<5>(env, info);
    let path = arg_string(env, argv[2]);
    let content = arg_string(env, argv[3]);
    make_i32(
        env,
        tiny_skyline_page_append_source_stylesheet(
            arg_u32(env, argv[0]),
            arg_u32(env, argv[1]),
            path.as_ptr(),
            path.len(),
            content.as_ptr(),
            content.len(),
            arg_u32(env, argv[4]),
        ),
    )
}

unsafe extern "C" fn js_append_bincode_stylesheet(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<5>(env, info);
    let path = arg_string(env, argv[2]);
    let bytes = arg_bytes(env, argv[3]);
    make_i32(
        env,
        tiny_skyline_page_append_bincode_stylesheet(
            arg_u32(env, argv[0]),
            arg_u32(env, argv[1]),
            path.as_ptr(),
            path.len(),
            bytes.as_ptr(),
            bytes.len(),
            arg_u32(env, argv[4]),
        ),
    )
}

unsafe extern "C" fn js_apply_ops_json(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<3>(env, info);
    let ops = arg_string(env, argv[2]);
    make_i32(
        env,
        tiny_skyline_page_apply_ops_json(
            arg_u32(env, argv[0]),
            arg_u32(env, argv[1]),
            ops.as_ptr(),
            ops.len(),
        ),
    )
}

unsafe extern "C" fn js_measure_json(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<3>(env, info);
    let win_id = arg_u32(env, argv[0]);
    let page_id = arg_u32(env, argv[1]);
    let ids = arg_string(env, argv[2]);
    make_owned_rust_string(env, |out_ptr, out_len| {
        tiny_skyline_page_measure_json(win_id, page_id, ids.as_ptr(), ids.len(), out_ptr, out_len)
    })
}

unsafe extern "C" fn js_hit_test_json(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<4>(env, info);
    let win_id = arg_u32(env, argv[0]);
    let page_id = arg_u32(env, argv[1]);
    let x = arg_f64(env, argv[2]) as f32;
    let y = arg_f64(env, argv[3]) as f32;
    make_owned_rust_string(env, |out_ptr, out_len| {
        tiny_skyline_page_hit_test_json(win_id, page_id, x, y, out_ptr, out_len)
    })
}

unsafe extern "C" fn js_inspect_tree_json(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<2>(env, info);
    let win_id = arg_u32(env, argv[0]);
    let page_id = arg_u32(env, argv[1]);
    make_owned_rust_string(env, |out_ptr, out_len| {
        tiny_skyline_page_inspect_tree_json(win_id, page_id, out_ptr, out_len)
    })
}

unsafe extern "C" fn js_begin_frame(env: napi_env, info: napi_callback_info) -> napi_value {
    let (_, argv) = get_args::<2>(env, info);
    make_i32(
        env,
        tiny_skyline_begin_frame(arg_u32(env, argv[0]), arg_f64(env, argv[1]) as u64),
    )
}

unsafe extern "C" fn js_worklet_create_shared(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<2>(env, info);
    let init = arg_string(env, argv[1]);
    make_u32(
        env,
        tiny_skyline_worklet_create_shared(arg_u32(env, argv[0]), init.as_ptr(), init.len()),
    )
}

unsafe extern "C" fn js_worklet_get_shared_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<2>(env, info);
    let win_id = arg_u32(env, argv[0]);
    let shared_id = arg_u32(env, argv[1]);
    make_owned_rust_string(env, |out_ptr, out_len| {
        tiny_skyline_worklet_get_shared_json(win_id, shared_id, out_ptr, out_len)
    })
}

unsafe extern "C" fn js_worklet_set_shared_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<3>(env, info);
    let val = arg_string(env, argv[2]);
    make_i32(
        env,
        tiny_skyline_worklet_set_shared_json(
            arg_u32(env, argv[0]),
            arg_u32(env, argv[1]),
            val.as_ptr(),
            val.len(),
        ),
    )
}

unsafe extern "C" fn js_worklet_start_animation_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<3>(env, info);
    let spec = arg_string(env, argv[2]);
    make_i32(
        env,
        tiny_skyline_worklet_start_animation_json(
            arg_u32(env, argv[0]),
            arg_u32(env, argv[1]),
            spec.as_ptr(),
            spec.len(),
        ),
    )
}

unsafe extern "C" fn js_worklet_cancel_animation(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<2>(env, info);
    make_i32(
        env,
        tiny_skyline_worklet_cancel_animation(arg_u32(env, argv[0]), arg_u32(env, argv[1])),
    )
}

unsafe extern "C" fn js_worklet_register_mapper(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<7>(env, info);
    let win_id = arg_u32(env, argv[0]);
    let page_id = arg_u32(env, argv[1]);
    let node_str = arg_string(env, argv[2]);
    let mut deps = Vec::new();
    let mut is_arr = false;
    if napi_is_array(env, argv[3], &mut is_arr) == NAPI_OK && is_arr {
        let mut len = 0u32;
        if napi_get_array_length(env, argv[3], &mut len) == NAPI_OK {
            for idx in 0..len {
                let mut el = ptr::null_mut();
                if napi_get_element(env, argv[3], idx, &mut el) == NAPI_OK {
                    deps.push(arg_u32(env, el));
                }
            }
        }
    }
    let hash = arg_f64(env, argv[4]) as u64;
    let as_string = arg_string(env, argv[5]);
    let closure_json = arg_string(env, argv[6]);
    let id = tiny_skyline_worklet_register_mapper(
        win_id,
        page_id,
        node_str.as_ptr(),
        node_str.len(),
        deps.as_ptr(),
        deps.len(),
        hash,
        as_string.as_ptr(),
        as_string.len(),
        closure_json.as_ptr(),
        closure_json.len(),
    );
    make_u32(env, id)
}

unsafe extern "C" fn js_worklet_unregister_mapper(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<2>(env, info);
    make_i32(
        env,
        tiny_skyline_worklet_unregister_mapper(arg_u32(env, argv[0]), arg_u32(env, argv[1])),
    )
}

unsafe extern "C" fn js_set_texture_id(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<4>(env, info);
    let node_str = arg_string(env, argv[2]);
    let tex_id = arg_f64(env, argv[3]) as i64;
    make_i32(
        env,
        tiny_skyline_page_set_texture_id(
            arg_u32(env, argv[0]),
            arg_u32(env, argv[1]),
            node_str.as_ptr(),
            node_str.len(),
            tex_id,
        ),
    )
}

unsafe extern "C" fn js_worklet_register_event_binding(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<7>(env, info);
    let win_id = arg_u32(env, argv[0]);
    let page_id = arg_u32(env, argv[1]);
    let node_str = arg_string(env, argv[2]);
    let event_name = arg_string(env, argv[3]);
    let hash = arg_f64(env, argv[4]) as u64;
    let as_string = arg_string(env, argv[5]);
    let closure_json = arg_string(env, argv[6]);
    make_i32(
        env,
        tiny_skyline_worklet_register_event_binding(
            win_id,
            page_id,
            node_str.as_ptr(),
            node_str.len(),
            event_name.as_ptr(),
            event_name.len(),
            hash,
            as_string.as_ptr(),
            as_string.len(),
            closure_json.as_ptr(),
            closure_json.len(),
        ),
    )
}

unsafe extern "C" fn js_worklet_unregister_event_binding(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<4>(env, info);
    let node_str = arg_string(env, argv[2]);
    let event_name = arg_string(env, argv[3]);
    make_i32(
        env,
        tiny_skyline_worklet_unregister_event_binding(
            arg_u32(env, argv[0]),
            arg_u32(env, argv[1]),
            node_str.as_ptr(),
            node_str.len(),
            event_name.as_ptr(),
            event_name.len(),
        ),
    )
}

unsafe extern "C" fn js_drain_events_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<1>(env, info);
    let win_id = arg_u32(env, argv[0]);
    make_owned_rust_string(env, |out_ptr, out_len| {
        tiny_skyline_window_drain_events_json(win_id, out_ptr, out_len)
    })
}

unsafe extern "C" fn js_drain_sliver_requests_json(
    env: napi_env,
    info: napi_callback_info,
) -> napi_value {
    let (_, argv) = get_args::<1>(env, info);
    let win_id = arg_u32(env, argv[0]);
    make_owned_rust_string(env, |out_ptr, out_len| {
        tiny_skyline_window_drain_sliver_requests_json(win_id, out_ptr, out_len)
    })
}

#[no_mangle]
pub unsafe extern "C" fn napi_register_module_v1(
    env: napi_env,
    exports: napi_value,
) -> napi_value {
    if exports.is_null() {
        let mut undef = ptr::null_mut();
        let _ = napi_get_undefined(env, &mut undef);
        return undef;
    }
    export_fn(env, exports, "abiVersion", js_abi_version);
    export_fn(env, exports, "compileCssBincode", js_compile_css_bincode);
    export_fn(env, exports, "createSession", js_create_session);
    export_fn(env, exports, "destroySession", js_destroy_session);
    export_fn(env, exports, "windowIdOf", js_window_id_of);
    export_fn(env, exports, "resizeSession", js_resize_session);
    export_fn(env, exports, "sendPointer", js_send_pointer);
    export_fn(env, exports, "sendTextInput", js_send_text_input);
    export_fn(env, exports, "copyLatestFrame", js_copy_latest_frame);
    export_fn(env, exports, "createPage", js_create_page);
    export_fn(env, exports, "destroyPage", js_destroy_page);
    export_fn(env, exports, "clearStyleSheets", js_clear_style_sheets);
    export_fn(env, exports, "appendSourceStylesheet", js_append_source_stylesheet);
    export_fn(env, exports, "appendBincodeStylesheet", js_append_bincode_stylesheet);
    export_fn(env, exports, "applyOpsJson", js_apply_ops_json);
    export_fn(env, exports, "measureJson", js_measure_json);
    export_fn(env, exports, "hitTestJson", js_hit_test_json);
    export_fn(env, exports, "inspectTreeJson", js_inspect_tree_json);
    export_fn(env, exports, "beginFrame", js_begin_frame);
    export_fn(env, exports, "workletCreateShared", js_worklet_create_shared);
    export_fn(env, exports, "workletGetSharedJson", js_worklet_get_shared_json);
    export_fn(env, exports, "workletSetSharedJson", js_worklet_set_shared_json);
    export_fn(env, exports, "workletStartAnimationJson", js_worklet_start_animation_json);
    export_fn(env, exports, "workletCancelAnimation", js_worklet_cancel_animation);
    export_fn(env, exports, "workletRegisterMapper", js_worklet_register_mapper);
    export_fn(env, exports, "workletUnregisterMapper", js_worklet_unregister_mapper);
    export_fn(env, exports, "setTextureId", js_set_texture_id);
    export_fn(env, exports, "workletRegisterEventBinding", js_worklet_register_event_binding);
    export_fn(env, exports, "workletUnregisterEventBinding", js_worklet_unregister_event_binding);
    export_fn(env, exports, "drainEventsJson", js_drain_events_json);
    export_fn(env, exports, "drainSliverRequestsJson", js_drain_sliver_requests_json);
    exports
}
