//! Safe raw-pointer slice reading and Rust-owned buffer allocation helpers for C FFI.

use std::ptr;
use std::slice;

use crate::abi::{TINY_SKYLINE_ERR_INVALID_ARG, TINY_SKYLINE_OK};

pub(crate) unsafe fn slice_from_raw<'a>(ptr: *const u8, len: usize) -> Result<&'a [u8], i32> {
    if len == 0 {
        return Ok(&[]);
    }
    if ptr.is_null() {
        return Err(TINY_SKYLINE_ERR_INVALID_ARG);
    }
    Ok(slice::from_raw_parts(ptr, len))
}

pub(crate) unsafe fn write_owned_bytes(bytes: Vec<u8>, out_ptr: *mut *mut u8, out_len: *mut usize) -> i32 {
    if out_ptr.is_null() || out_len.is_null() {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    }
    if bytes.is_empty() {
        *out_ptr = ptr::null_mut();
        *out_len = 0;
        return TINY_SKYLINE_OK;
    }
    let mut boxed = bytes.into_boxed_slice();
    let len = boxed.len();
    let p = boxed.as_mut_ptr();
    std::mem::forget(boxed);
    *out_ptr = p;
    *out_len = len;
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_free_buffer(ptr: *mut u8, len: usize) {
    if !ptr.is_null() && len > 0 {
        let slice_ptr = ptr::slice_from_raw_parts_mut(ptr, len);
        drop(Box::from_raw(slice_ptr));
    }
}

#[no_mangle]
pub extern "C" fn tiny_skyline_alloc_zeroed(len: usize) -> *mut u8 {
    if len == 0 {
        return ptr::null_mut();
    }
    let mut boxed = vec![0u8; len].into_boxed_slice();
    let p = boxed.as_mut_ptr();
    std::mem::forget(boxed);
    p
}
