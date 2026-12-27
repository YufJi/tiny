//! Zero-dependency Node-API (N-API v8) `.node` addon entrypoint for Node.js & Electron.
//!
//! Exposes `tiny_desktop_embedder_*`, `tiny_skyline_page_*`, `tiny_skyline_worklet_*`,
//! and `compileCssBincode` directly to `apps/devtool-desktop` (`utilityProcess`) and
//! `tools/cli` without any external N-API crate or Node/Electron V8 ABI coupling.

mod embedder;
mod page;
mod sys;
mod worklet;

use std::ptr;

use sys::{napi_env, napi_get_undefined, napi_value};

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
    embedder::register(env, exports);
    page::register(env, exports);
    worklet::register(env, exports);
    exports
}
