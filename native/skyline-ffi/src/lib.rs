//! Pure C ABI shared between Rust `tiny-skyline-core`, Dart `dart:ffi`
//! (`renderers/skyline-flutter`), iOS Swift (`TinyKit`), Android JNI, and Desktop N-API.
//!
//! Organized by domain:
//! - `abi`: C ABI constants, error codes, `#[repr(C)]` structs, callback typedefs
//! - `marshal`: raw-pointer slice/UTF-8 marshaling & Rust-owned buffer allocation
//! - `registry`: per-window `Arc<Mutex<SkylineFfiWindow>>` registry
//! - `window_api`: window lifecycle, Dart table, host callback, route queue, event/sliver drain
//! - `page_api`: page lifecycle, viewport, stylesheets (source + `.fpcssb`), tree ops, CSS compiler
//! - `interaction_api`: hover, image metrics, scroll, view animations, input, external textures
//! - `query_api`: gesture axes, node IDs, hit-test, measure, computed style, inspect tree, hover config
//! - `frame_api`: Flutter VSync `begin_frame`, unified `calculate_layout`, event dispatch, Sliver mounting
//! - `worklet_api`: UI-thread Worklet `SharedValue`, physics animations, mappers, event bindings

pub mod abi;
pub mod frame_api;
pub mod interaction_api;
pub mod marshal;
pub mod page_api;
pub mod query_api;
pub mod registry;
pub mod trace_api;
pub mod window_api;
pub mod worklet_api;

pub use abi::*;
pub use frame_api::*;
pub use interaction_api::*;
pub use marshal::{tiny_skyline_alloc_zeroed, tiny_skyline_free_buffer};
pub use page_api::*;
pub use query_api::*;
pub use trace_api::*;
pub use window_api::*;
pub use worklet_api::*;

#[no_mangle]
pub extern "C" fn tiny_skyline_abi_version() -> u32 {
    TINY_SKYLINE_FFI_ABI_VERSION
}

/// Linker retention anchor for static-library hosts (iOS `DynamicLibrary.process()`).
/// References every exported `#[no_mangle]` C ABI symbol so `-dead_strip` cannot drop any entry.
#[no_mangle]
pub extern "C" fn tiny_skyline_ffi_ensure_linked() -> u32 {
    let fns: &[usize] = &[
        tiny_skyline_abi_version as *const () as usize,
        tiny_skyline_window_create as *const () as usize,
        tiny_skyline_latest_window_id as *const () as usize,
        tiny_skyline_window_destroy as *const () as usize,
        tiny_skyline_register_dart_table as *const () as usize,
        tiny_skyline_unregister_dart_table as *const () as usize,
        tiny_skyline_register_host_event_callback as *const () as usize,
        tiny_skyline_window_push_page_route as *const () as usize,
        tiny_skyline_window_pop_page_route as *const () as usize,
        tiny_skyline_window_drain_events_json as *const () as usize,
        tiny_skyline_window_drain_sliver_requests_json as *const () as usize,
        tiny_skyline_page_create as *const () as usize,
        tiny_skyline_page_destroy as *const () as usize,
        tiny_skyline_page_set_viewport as *const () as usize,
        tiny_skyline_page_set_scroll_top as *const () as usize,
        tiny_skyline_page_gesture_axes_at as *const () as usize,
        tiny_skyline_page_set_feature_flags_json as *const () as usize,
        tiny_skyline_page_clear_style_sheets as *const () as usize,
        tiny_skyline_page_append_source_stylesheet as *const () as usize,
        tiny_skyline_page_append_bincode_stylesheet as *const () as usize,
        tiny_skyline_page_apply_ops_binary as *const () as usize,
        tiny_skyline_page_enqueue_render_ops as *const () as usize,
        tiny_skyline_page_set_hover_active as *const () as usize,
        tiny_skyline_page_set_image_metrics as *const () as usize,
        tiny_skyline_page_set_image_metrics_by_str as *const () as usize,
        tiny_skyline_page_scroll_node_to as *const () as usize,
        tiny_skyline_page_scroll_node_by_str as *const () as usize,
        tiny_skyline_page_play_animation_json as *const () as usize,
        tiny_skyline_page_clear_animation_json as *const () as usize,
        tiny_skyline_page_set_input_focused as *const () as usize,
        tiny_skyline_page_set_input_value as *const () as usize,
        tiny_skyline_page_set_texture_id as *const () as usize,
        tiny_skyline_page_root_node_id as *const () as usize,
        tiny_skyline_page_node_string_id as *const () as usize,
        tiny_skyline_page_hit_test_json as *const () as usize,
        tiny_skyline_page_measure_json as *const () as usize,
        tiny_skyline_page_get_computed_style_json as *const () as usize,
        tiny_skyline_page_inspect_tree_json as *const () as usize,
        tiny_skyline_page_hover_config_json as *const () as usize,
        tiny_skyline_begin_frame as *const () as usize,
        tiny_skyline_calculate_layout as *const () as usize,
        tiny_skyline_dispatch_event as *const () as usize,
        tiny_skyline_mount_sliver_child as *const () as usize,
        tiny_skyline_unmount_sliver_child as *const () as usize,
        tiny_skyline_compile_css_bincode as *const () as usize,
        tiny_skyline_alloc_zeroed as *const () as usize,
        tiny_skyline_free_buffer as *const () as usize,
        tiny_skyline_worklet_register_eval_callback as *const () as usize,
        tiny_skyline_worklet_create_shared as *const () as usize,
        tiny_skyline_worklet_get_shared_json as *const () as usize,
        tiny_skyline_worklet_set_shared_json as *const () as usize,
        tiny_skyline_worklet_start_animation_json as *const () as usize,
        tiny_skyline_worklet_cancel_animation as *const () as usize,
        tiny_skyline_worklet_register_mapper as *const () as usize,
        tiny_skyline_worklet_unregister_mapper as *const () as usize,
        tiny_skyline_worklet_register_event_binding as *const () as usize,
        tiny_skyline_worklet_unregister_event_binding as *const () as usize,
        tiny_skyline_trace_set_enabled as *const () as usize,
        tiny_skyline_trace_drain_json as *const () as usize,
    ];
    let mut acc = TINY_SKYLINE_FFI_ABI_VERSION;
    for &addr in fns {
        acc ^= ((addr as u64) & 1) as u32;
    }
    if acc == 0 {
        TINY_SKYLINE_FFI_ABI_VERSION
    } else {
        TINY_SKYLINE_FFI_ABI_VERSION
    }
}
