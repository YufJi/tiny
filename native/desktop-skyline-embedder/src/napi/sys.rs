//! Raw N-API v8 `extern "C"` bindings and safe argument/value conversion helpers.

use std::ffi::{c_char, c_void, CString};
use std::ptr;
use std::slice;

use tiny_skyline_ffi::{tiny_skyline_free_buffer, TINY_SKYLINE_OK};

#[allow(non_camel_case_types)]
pub type napi_env = *mut c_void;
#[allow(non_camel_case_types)]
pub type napi_value = *mut c_void;
#[allow(non_camel_case_types)]
pub type napi_callback_info = *mut c_void;
#[allow(non_camel_case_types)]
pub type napi_status = i32;
#[allow(non_camel_case_types)]
pub type napi_callback = unsafe extern "C" fn(env: napi_env, info: napi_callback_info) -> napi_value;

pub const NAPI_OK: napi_status = 0;
pub const NAPI_AUTO_LENGTH: usize = usize::MAX;

// Node-API `napi_typedarray_type` discriminants.
pub const NAPI_INT8_ARRAY: i32 = 0;
pub const NAPI_UINT8_ARRAY: i32 = 1;
pub const NAPI_UINT8_CLAMPED_ARRAY: i32 = 2;

pub fn typedarray_element_size(ta_type: i32) -> Option<usize> {
    match ta_type {
        0 | 1 | 2 => Some(1),  // Int8 / Uint8 / Uint8Clamped
        3 | 4 => Some(2),      // Int16 / Uint16
        5 | 6 | 7 => Some(4),  // Int32 / Uint32 / Float32
        8 | 9 | 10 => Some(8), // Float64 / BigInt64 / BigUint64
        _ => None,
    }
}

pub fn is_byte_typedarray(ta_type: i32) -> bool {
    matches!(
        ta_type,
        NAPI_INT8_ARRAY | NAPI_UINT8_ARRAY | NAPI_UINT8_CLAMPED_ARRAY
    )
}

extern "C" {
    pub fn napi_create_function(
        env: napi_env,
        utf8name: *const c_char,
        length: usize,
        cb: napi_callback,
        data: *mut c_void,
        result: *mut napi_value,
    ) -> napi_status;
    pub fn napi_set_named_property(
        env: napi_env,
        object: napi_value,
        utf8name: *const c_char,
        value: napi_value,
    ) -> napi_status;
    pub fn napi_get_cb_info(
        env: napi_env,
        cbinfo: napi_callback_info,
        argc: *mut usize,
        argv: *mut napi_value,
        this_arg: *mut napi_value,
        data: *mut *mut c_void,
    ) -> napi_status;
    pub fn napi_get_value_uint32(
        env: napi_env,
        value: napi_value,
        result: *mut u32,
    ) -> napi_status;
    pub fn napi_get_value_double(
        env: napi_env,
        value: napi_value,
        result: *mut f64,
    ) -> napi_status;
    pub fn napi_get_value_bool(
        env: napi_env,
        value: napi_value,
        result: *mut bool,
    ) -> napi_status;
    pub fn napi_get_value_string_utf8(
        env: napi_env,
        value: napi_value,
        buf: *mut c_char,
        bufsize: usize,
        result: *mut usize,
    ) -> napi_status;
    pub fn napi_get_buffer_info(
        env: napi_env,
        value: napi_value,
        data: *mut *mut c_void,
        length: *mut usize,
    ) -> napi_status;
    pub fn napi_get_typedarray_info(
        env: napi_env,
        typedarray: napi_value,
        ta_type: *mut i32,
        length: *mut usize,
        data: *mut *mut c_void,
        arraybuffer: *mut napi_value,
        byte_offset: *mut usize,
    ) -> napi_status;
    pub fn napi_is_buffer(env: napi_env, value: napi_value, result: *mut bool) -> napi_status;
    pub fn napi_is_array(env: napi_env, value: napi_value, result: *mut bool) -> napi_status;
    pub fn napi_get_array_length(
        env: napi_env,
        value: napi_value,
        result: *mut u32,
    ) -> napi_status;
    pub fn napi_get_element(
        env: napi_env,
        object: napi_value,
        index: u32,
        result: *mut napi_value,
    ) -> napi_status;
    pub fn napi_create_uint32(env: napi_env, value: u32, result: *mut napi_value) -> napi_status;
    pub fn napi_create_int32(env: napi_env, value: i32, result: *mut napi_value) -> napi_status;
    pub fn napi_get_boolean(env: napi_env, value: bool, result: *mut napi_value) -> napi_status;
    pub fn napi_create_string_utf8(
        env: napi_env,
        str_ptr: *const c_char,
        length: usize,
        result: *mut napi_value,
    ) -> napi_status;
    pub fn napi_create_buffer_copy(
        env: napi_env,
        length: usize,
        data: *const c_void,
        result_data: *mut *mut c_void,
        result: *mut napi_value,
    ) -> napi_status;
    pub fn napi_create_object(env: napi_env, result: *mut napi_value) -> napi_status;
    pub fn napi_get_undefined(env: napi_env, result: *mut napi_value) -> napi_status;
}

pub unsafe fn get_args<const N: usize>(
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

pub unsafe fn arg_u32(env: napi_env, val: napi_value) -> u32 {
    let mut out = 0u32;
    if !val.is_null() {
        let _ = napi_get_value_uint32(env, val, &mut out);
    }
    out
}

pub unsafe fn arg_f64(env: napi_env, val: napi_value) -> f64 {
    let mut out = 0.0f64;
    if !val.is_null() {
        let _ = napi_get_value_double(env, val, &mut out);
    }
    out
}

pub unsafe fn arg_bool(env: napi_env, val: napi_value) -> bool {
    let mut out = false;
    if !val.is_null() {
        let _ = napi_get_value_bool(env, val, &mut out);
    }
    out
}

pub unsafe fn arg_string(env: napi_env, val: napi_value) -> String {
    if val.is_null() {
        return String::new();
    }
    let mut len = 0usize;
    if napi_get_value_string_utf8(env, val, ptr::null_mut(), 0, &mut len) != NAPI_OK || len == 0 {
        return String::new();
    }
    let mut buf = vec![0u8; len + 1];
    let mut copied = 0usize;
    let _ = napi_get_value_string_utf8(
        env,
        val,
        buf.as_mut_ptr() as *mut c_char,
        len + 1,
        &mut copied,
    );
    buf.truncate(copied);
    String::from_utf8(buf).unwrap_or_default()
}

pub unsafe fn arg_bytes(env: napi_env, val: napi_value) -> Vec<u8> {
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
    let mut ta_type = -1i32;
    let mut elem_count = 0usize;
    let mut data = ptr::null_mut();
    if napi_get_typedarray_info(
        env,
        val,
        &mut ta_type,
        &mut elem_count,
        &mut data,
        ptr::null_mut(),
        ptr::null_mut(),
    ) == NAPI_OK
        && !data.is_null()
        && elem_count > 0
    {
        if let Some(byte_len) = typedarray_element_size(ta_type)
            .and_then(|elem_size| elem_count.checked_mul(elem_size))
        {
            return slice::from_raw_parts(data as *const u8, byte_len).to_vec();
        }
    }
    Vec::new()
}

pub unsafe fn make_u32(env: napi_env, v: u32) -> napi_value {
    let mut out = ptr::null_mut();
    let _ = napi_create_uint32(env, v, &mut out);
    out
}

pub unsafe fn make_i32(env: napi_env, v: i32) -> napi_value {
    let mut out = ptr::null_mut();
    let _ = napi_create_int32(env, v, &mut out);
    out
}

pub unsafe fn make_bool(env: napi_env, v: bool) -> napi_value {
    let mut out = ptr::null_mut();
    let _ = napi_get_boolean(env, v, &mut out);
    out
}

pub unsafe fn make_string(env: napi_env, s: &str) -> napi_value {
    let mut out = ptr::null_mut();
    let _ = napi_create_string_utf8(env, s.as_ptr() as *const c_char, s.len(), &mut out);
    out
}

pub unsafe fn make_buffer(env: napi_env, bytes: &[u8]) -> napi_value {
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

pub unsafe fn make_owned_rust_string(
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

pub unsafe fn export_fn(env: napi_env, exports: napi_value, name: &str, cb: napi_callback) {
    let cname = CString::new(name).unwrap();
    let mut fn_val = ptr::null_mut();
    if napi_create_function(
        env,
        cname.as_ptr(),
        NAPI_AUTO_LENGTH,
        cb,
        ptr::null_mut(),
        &mut fn_val,
    ) == NAPI_OK
    {
        let _ = napi_set_named_property(env, exports, cname.as_ptr(), fn_val);
    }
}
