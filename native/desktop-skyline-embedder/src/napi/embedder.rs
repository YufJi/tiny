//! N-API exports for embedder sessions, shared frame copying, CSS bincode compilation, and event drains.

use std::ffi::CString;
use std::ptr;
use std::slice;

use tiny_skyline_ffi::{
    tiny_skyline_abi_version, tiny_skyline_compile_css_bincode, tiny_skyline_free_buffer,
    tiny_skyline_window_drain_events_json, tiny_skyline_window_drain_sliver_requests_json,
    TINY_SKYLINE_OK,
};

use crate::{
    tiny_desktop_embedder_copy_latest_frame, tiny_desktop_embedder_create,
    tiny_desktop_embedder_destroy, tiny_desktop_embedder_resize,
    tiny_desktop_embedder_send_pointer, tiny_desktop_embedder_send_text_input,
    tiny_desktop_embedder_window_id,
};

use super::sys::{
    arg_bool, arg_f64, arg_string, arg_u32, export_fn, get_args, is_byte_typedarray, make_bool,
    make_buffer, make_i32, make_owned_rust_string, make_u32, napi_callback_info,
    napi_create_object, napi_env, napi_get_typedarray_info, napi_set_named_property, napi_value,
    NAPI_OK,
};

pub unsafe fn register(env: napi_env, exports: napi_value) {
    export_fn(env, exports, "abiVersion", js_abi_version);
    export_fn(env, exports, "compileCssBincode", js_compile_css_bincode);
    export_fn(env, exports, "createSession", js_create_session);
    export_fn(env, exports, "destroySession", js_destroy_session);
    export_fn(env, exports, "windowIdOf", js_window_id_of);
    export_fn(env, exports, "resizeSession", js_resize_session);
    export_fn(env, exports, "sendPointer", js_send_pointer);
    export_fn(env, exports, "sendTextInput", js_send_text_input);
    export_fn(env, exports, "copyLatestFrame", js_copy_latest_frame);
    export_fn(env, exports, "drainEventsJson", js_drain_events_json);
    export_fn(
        env,
        exports,
        "drainSliverRequestsJson",
        js_drain_sliver_requests_json,
    );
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
    let (argc, argv) = get_args::<3>(env, info);
    let session_id = arg_u32(env, argv[0]);
    let last_frame_id = arg_u32(env, argv[1]);
    let mut ta_type = -1i32;
    let mut len = 0usize;
    let mut data = ptr::null_mut();
    let valid_dst = argc >= 3
        && !argv[2].is_null()
        && napi_get_typedarray_info(
            env,
            argv[2],
            &mut ta_type,
            &mut len,
            &mut data,
            ptr::null_mut(),
            ptr::null_mut(),
        ) == NAPI_OK
        && is_byte_typedarray(ta_type)
        && (!data.is_null() || len == 0);

    let mut width = 0u32;
    let mut height = 0u32;
    let mut frame_id = 0u32;
    let rc = if valid_dst {
        tiny_desktop_embedder_copy_latest_frame(
            session_id,
            last_frame_id,
            data as *mut u8,
            len,
            &mut width,
            &mut height,
            &mut frame_id,
        )
    } else {
        0
    };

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

unsafe extern "C" fn js_drain_events_json(env: napi_env, info: napi_callback_info) -> napi_value {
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
