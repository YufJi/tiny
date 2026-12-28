//! WebAssembly bindings for Skyline binary stylesheet (`.fpcssb`) compilation.
//!
//! Keeps `@tiny-devkit/compiler` host-independent and cross-platform without
//! depending on desktop-only N-API addons.

use wasm_bindgen::prelude::*;

use tiny_skyline_core::compile_stylesheet_bincode;

/// Compile WXSS text into `float-pigment-css` bincode (`.fpcssb`).
#[wasm_bindgen]
pub fn compile_skyline_css_bincode(path: &str, source: &str, global_scope: bool) -> Vec<u8> {
    compile_stylesheet_bincode(path, source, global_scope).bincode
}
