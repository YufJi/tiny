//! N-API exports for UI-thread Worklet `SharedValue`, physics animations, mappers, and event bindings.

use std::ptr;

use tiny_skyline_ffi::{
    tiny_skyline_worklet_cancel_animation, tiny_skyline_worklet_create_shared,
    tiny_skyline_worklet_get_shared_json, tiny_skyline_worklet_register_event_binding,
    tiny_skyline_worklet_register_mapper, tiny_skyline_worklet_set_shared_json,
    tiny_skyline_worklet_start_animation_json, tiny_skyline_worklet_unregister_event_binding,
    tiny_skyline_worklet_unregister_mapper,
};

use super::sys::{
    arg_f64, arg_string, arg_u32, export_fn, get_args, make_i32, make_owned_rust_string, make_u32,
    napi_callback_info, napi_env, napi_get_array_length, napi_get_element, napi_is_array,
    napi_value, NAPI_OK,
};

pub unsafe fn register(env: napi_env, exports: napi_value) {
    export_fn(env, exports, "workletCreateShared", js_worklet_create_shared);
    export_fn(
        env,
        exports,
        "workletGetSharedJson",
        js_worklet_get_shared_json,
    );
    export_fn(
        env,
        exports,
        "workletSetSharedJson",
        js_worklet_set_shared_json,
    );
    export_fn(
        env,
        exports,
        "workletStartAnimationJson",
        js_worklet_start_animation_json,
    );
    export_fn(
        env,
        exports,
        "workletCancelAnimation",
        js_worklet_cancel_animation,
    );
    export_fn(
        env,
        exports,
        "workletRegisterMapper",
        js_worklet_register_mapper,
    );
    export_fn(
        env,
        exports,
        "workletUnregisterMapper",
        js_worklet_unregister_mapper,
    );
    export_fn(
        env,
        exports,
        "workletRegisterEventBinding",
        js_worklet_register_event_binding,
    );
    export_fn(
        env,
        exports,
        "workletUnregisterEventBinding",
        js_worklet_unregister_event_binding,
    );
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
