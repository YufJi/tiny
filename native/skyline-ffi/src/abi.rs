//! Pure C ABI constants, error codes, `#[repr(C)]` structs, and callback typedefs.

use std::ffi::c_void;

use serde::Serialize;
use tiny_skyline_core::NodeId;

pub const TINY_SKYLINE_FFI_ABI_VERSION: u32 = 1;

pub const TINY_SKYLINE_OK: i32 = 0;
pub const TINY_SKYLINE_ERR_INVALID_ARG: i32 = -1;
pub const TINY_SKYLINE_ERR_NOT_FOUND: i32 = -2;
pub const TINY_SKYLINE_ERR_ABI_MISMATCH: i32 = -3;
pub const TINY_SKYLINE_ERR_DECODE: i32 = -4;
pub const TINY_SKYLINE_ERR_LOCK: i32 = -5;

pub const TINY_SKYLINE_EVT_POINTER_DOWN: u32 = 1;
pub const TINY_SKYLINE_EVT_POINTER_MOVE: u32 = 2;
pub const TINY_SKYLINE_EVT_POINTER_UP: u32 = 3;
pub const TINY_SKYLINE_EVT_POINTER_CANCEL: u32 = 4;
pub const TINY_SKYLINE_EVT_TAP: u32 = 5;
pub const TINY_SKYLINE_EVT_SCROLL: u32 = 6;
pub const TINY_SKYLINE_EVT_INPUT_CHANGE: u32 = 7;
pub const TINY_SKYLINE_EVT_INPUT_FOCUS: u32 = 8;
pub const TINY_SKYLINE_EVT_INPUT_BLUR: u32 = 9;
pub const TINY_SKYLINE_EVT_IMAGE_LOAD: u32 = 10;
pub const TINY_SKYLINE_EVT_IMAGE_ERROR: u32 = 11;
pub const TINY_SKYLINE_EVT_ENGINE_READY: u32 = 12;
pub const TINY_SKYLINE_EVT_SLIVER_MOUNT: u32 = 13;
pub const TINY_SKYLINE_EVT_SLIVER_UNMOUNT: u32 = 14;
pub const TINY_SKYLINE_EVT_NAVIGATE_BACK: u32 = 15;
pub const TINY_SKYLINE_EVT_SWIPER_CHANGE: u32 = 16;
pub const TINY_SKYLINE_EVT_SHEET_SIZE_CHANGE: u32 = 17;
pub const TINY_SKYLINE_EVT_REFRESHER_REFRESH: u32 = 18;
pub const TINY_SKYLINE_EVT_SNAPSHOT_READY: u32 = 19;
pub const TINY_SKYLINE_EVT_REFRESHER_PULLING: u32 = 20;
pub const TINY_SKYLINE_EVT_REFRESHER_RESTORE: u32 = 21;
pub const TINY_SKYLINE_EVT_REFRESHER_ABORT: u32 = 22;
pub const TINY_SKYLINE_EVT_SCROLL_START: u32 = 23;
pub const TINY_SKYLINE_EVT_SCROLL_END: u32 = 24;
pub const TINY_SKYLINE_EVT_DRAG_START: u32 = 25;
pub const TINY_SKYLINE_EVT_DRAGGING: u32 = 26;
pub const TINY_SKYLINE_EVT_DRAG_END: u32 = 27;
pub const TINY_SKYLINE_EVT_INPUT_CONFIRM: u32 = 28;
pub const TINY_SKYLINE_EVT_PAGE_SCROLL: u32 = 29;
pub const TINY_SKYLINE_EVT_PAGE_REACH_BOTTOM: u32 = 30;
pub const TINY_SKYLINE_EVT_PAGE_PULL_DOWN_REFRESH: u32 = 31;
pub const TINY_SKYLINE_EVT_PAGE_SCROLL_DONE: u32 = 32;

/// Bidirectional callback table registered by Dart's UI isolate once per `SkylineWindow`.
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct SkylineDartFfiTable {
    pub abi_version: u32,
    pub apply_render_ops:
        Option<unsafe extern "C" fn(window_id: u32, page_id: u32, ptr: *const u8, len: usize)>,
    pub measure_text: Option<
        unsafe extern "C" fn(
            window_id: u32,
            page_id: u32,
            node_id: u32,
            max_width: f32,
            max_height: f32,
            out_width: *mut f32,
            out_height: *mut f32,
            out_baseline: *mut f32,
        ),
    >,
    pub push_page_route: Option<
        unsafe extern "C" fn(
            window_id: u32,
            page_id: u32,
            config_ptr: *const u8,
            config_len: usize,
        ),
    >,
    pub pop_page_route:
        Option<unsafe extern "C" fn(window_id: u32, delta: u32, animated: u8)>,
    pub set_inspector_highlight: Option<
        unsafe extern "C" fn(window_id: u32, page_id: u32, node_id: u32, visible: u8),
    >,
    pub take_snapshot: Option<
        unsafe extern "C" fn(window_id: u32, page_id: u32, node_id: u32, request_id: u64),
    >,
    pub schedule_frame: Option<unsafe extern "C" fn(window_id: u32)>,
}

// SAFETY: Function pointers inside `SkylineDartFfiTable` are registered on the Flutter UI
// isolate and invoked strictly from UI-thread FFI entrypoints.
unsafe impl Send for SkylineDartFfiTable {}
unsafe impl Sync for SkylineDartFfiTable {}

/// Computed box geometry written back to Flutter `RenderSkylineBox.performLayout`.
#[repr(C)]
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct SkylineLayoutRect {
    pub node_id: u32,
    pub left: f32,
    pub top: f32,
    pub width: f32,
    pub height: f32,
}

pub type SkylineHostEventCallback = unsafe extern "C" fn(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    event_kind: u32,
    payload_ptr: *const u8,
    payload_len: usize,
    user_data: *mut c_void,
);

pub type SkylineWorkletEvalCallback = unsafe extern "C" fn(
    worklet_hash: u64,
    code_ptr: *const u8,
    code_len: usize,
    closure_ptr: *const u8,
    closure_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
    user_data: *mut c_void,
) -> i32;

#[derive(Clone, Copy)]
pub(crate) struct RegisteredHostCallback {
    pub(crate) cb: SkylineHostEventCallback,
    pub(crate) user_data: *mut c_void,
}

// SAFETY: Host event callback and opaque user_data are managed by the native host
// and cleared before host destruction.
unsafe impl Send for RegisteredHostCallback {}
unsafe impl Sync for RegisteredHostCallback {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DispatchedHostEvent {
    pub page_id: u32,
    pub node_id: NodeId,
    pub event_kind: u32,
    pub payload: Vec<u8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SliverMountRequest {
    pub page_id: u32,
    pub container_id: NodeId,
    pub index: u32,
    pub mounted: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HoverConfigPayload {
    pub(crate) classes: Vec<String>,
    pub(crate) start_time: u64,
    pub(crate) stay_time: u64,
    pub(crate) stop_propagation: bool,
}
