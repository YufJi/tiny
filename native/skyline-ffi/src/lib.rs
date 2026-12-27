//! Pure C ABI for Tiny Skyline `dart:ffi` hosts (ADR-0036).
//!
//! Shared across iOS (`DynamicLibrary.process()`), Android, and Desktop Flutter
//! Embedder (`DynamicLibrary.open(...)`). Hosts real `tiny_skyline_core::SkylinePage`
//! instances and mediates lock-free VSync `BeginFrame`, synchronous UI-thread
//! `measure_text`, incremental binary `RenderOp` commits, and host event callbacks.

use std::collections::HashMap;
use std::ffi::c_void;
use std::num::NonZeroUsize;
use std::ptr;
use std::slice;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tiny_skyline_core::{
    compile_stylesheet_bincode, validate_stylesheet_bincode, BincodeStyleSheetInput,
    ClearViewAnimationRequest, NodeId, RenderOpDecoder, SkylineFeatureFlags, SkylineOp,
    SkylinePage, SkylineViewport, StyleSheetInput, ViewAnimationRequest, WorkletAnimationSpec,
    WorkletEventBinding, WorkletRuntime, INVALID_NODE_ID,
};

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
struct RegisteredHostCallback {
    cb: SkylineHostEventCallback,
    user_data: *mut c_void,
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
struct HoverConfigPayload {
    classes: Vec<String>,
    start_time: u64,
    stay_time: u64,
    stop_propagation: bool,
}

struct SkylineFfiPage {
    page: SkylinePage,
    queued_op_batches: Vec<Vec<u8>>,
}

// SAFETY: `SkylinePage` (`float-pigment-css` `Rc` + `float-pigment-forest` pointers) is
// created, accessed, and dropped strictly while holding the registry `Mutex`.
unsafe impl Send for SkylineFfiPage {}

impl SkylineFfiPage {
    fn new(width: f32, height: f32, dpr: f32) -> Self {
        let viewport = SkylineViewport {
            width: width.max(1.0),
            height: height.max(1.0),
            pixel_ratio: if dpr > 0.0 { dpr } else { 1.0 },
            ..Default::default()
        };
        Self {
            page: SkylinePage::new(viewport, SkylineFeatureFlags::default()),
            queued_op_batches: Vec::new(),
        }
    }
}

enum PendingRouteCommand {
    Push { page_id: u32, config: Vec<u8> },
    Pop { delta: u32, animated: u8 },
}

struct SkylineFfiWindow {
    width: f32,
    height: f32,
    dpr: f32,
    dart_table: Option<SkylineDartFfiTable>,
    host_callback: Option<RegisteredHostCallback>,
    worklet: WorkletRuntime,
    pages: HashMap<u32, SkylineFfiPage>,
    page_order: Vec<u32>,
    pending_route_commands: Vec<PendingRouteCommand>,
    last_frame_timestamp_us: u64,
    events: Vec<DispatchedHostEvent>,
    sliver_requests: Vec<SliverMountRequest>,
}

impl SkylineFfiWindow {
    fn new(width: f32, height: f32, dpr: f32) -> Self {
        Self {
            width: width.max(1.0),
            height: height.max(1.0),
            dpr: if dpr > 0.0 { dpr } else { 1.0 },
            dart_table: None,
            host_callback: None,
            worklet: WorkletRuntime::new(),
            pages: HashMap::new(),
            page_order: Vec::new(),
            pending_route_commands: Vec::new(),
            last_frame_timestamp_us: 0,
            events: Vec::new(),
            sliver_requests: Vec::new(),
        }
    }
}

#[derive(Default)]
struct SkylineRuntimeRegistry {
    windows: HashMap<u32, SkylineFfiWindow>,
}

static NEXT_WINDOW_ID: AtomicU32 = AtomicU32::new(1);
static LATEST_WINDOW_ID: AtomicU32 = AtomicU32::new(0);
static REGISTRY: OnceLock<Mutex<SkylineRuntimeRegistry>> = OnceLock::new();

fn registry() -> &'static Mutex<SkylineRuntimeRegistry> {
    REGISTRY.get_or_init(|| Mutex::new(SkylineRuntimeRegistry::default()))
}

unsafe fn slice_from_raw<'a>(ptr: *const u8, len: usize) -> Result<&'a [u8], i32> {
    if len == 0 {
        return Ok(&[]);
    }
    if ptr.is_null() {
        return Err(TINY_SKYLINE_ERR_INVALID_ARG);
    }
    Ok(slice::from_raw_parts(ptr, len))
}

unsafe fn write_owned_bytes(bytes: Vec<u8>, out_ptr: *mut *mut u8, out_len: *mut usize) -> i32 {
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

fn schedule_frame_if_registered(window_id: u32) {
    let cb = registry()
        .lock()
        .ok()
        .and_then(|reg| reg.windows.get(&window_id)?.dart_table?.schedule_frame);
    if let Some(f) = cb {
        unsafe { f(window_id) };
    }
}

#[no_mangle]
pub extern "C" fn tiny_skyline_abi_version() -> u32 {
    TINY_SKYLINE_FFI_ABI_VERSION
}

/// Linker retention anchor for static-library hosts (iOS `DynamicLibrary.process()`).
#[no_mangle]
pub extern "C" fn tiny_skyline_ffi_ensure_linked() -> u32 {
    let fns: [usize; 17] = [
        tiny_skyline_abi_version as *const () as usize,
        tiny_skyline_window_create as *const () as usize,
        tiny_skyline_window_destroy as *const () as usize,
        tiny_skyline_latest_window_id as *const () as usize,
        tiny_skyline_register_dart_table as *const () as usize,
        tiny_skyline_unregister_dart_table as *const () as usize,
        tiny_skyline_page_create as *const () as usize,
        tiny_skyline_page_set_scroll_top as *const () as usize,
        tiny_skyline_page_gesture_axes_at as *const () as usize,
        tiny_skyline_begin_frame as *const () as usize,
        tiny_skyline_calculate_layout as *const () as usize,
        tiny_skyline_dispatch_event as *const () as usize,
        tiny_skyline_mount_sliver_child as *const () as usize,
        tiny_skyline_unmount_sliver_child as *const () as usize,
        tiny_skyline_compile_css_bincode as *const () as usize,
        tiny_skyline_alloc_zeroed as *const () as usize,
        tiny_skyline_free_buffer as *const () as usize,
    ];
    let mut acc = TINY_SKYLINE_FFI_ABI_VERSION;
    for addr in fns {
        acc ^= ((addr as u64) & 1) as u32;
    }
    if acc == 0 {
        TINY_SKYLINE_FFI_ABI_VERSION
    } else {
        TINY_SKYLINE_FFI_ABI_VERSION
    }
}

#[no_mangle]
pub extern "C" fn tiny_skyline_window_create(width: f32, height: f32, dpr: f32) -> u32 {
    let window_id = NEXT_WINDOW_ID.fetch_add(1, Ordering::Relaxed);
    let Ok(mut reg) = registry().lock() else {
        return 0;
    };
    reg.windows
        .insert(window_id, SkylineFfiWindow::new(width, height, dpr));
    LATEST_WINDOW_ID.store(window_id, Ordering::Release);
    window_id
}

#[no_mangle]
pub extern "C" fn tiny_skyline_latest_window_id() -> u32 {
    LATEST_WINDOW_ID.load(Ordering::Acquire)
}

#[no_mangle]
pub extern "C" fn tiny_skyline_window_destroy(window_id: u32) -> i32 {
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    if reg.windows.remove(&window_id).is_some() {
        TINY_SKYLINE_OK
    } else {
        TINY_SKYLINE_ERR_NOT_FOUND
    }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_register_dart_table(
    window_id: u32,
    table: *const SkylineDartFfiTable,
) -> i32 {
    if table.is_null() {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    }
    let copied = *table;
    if copied.abi_version != TINY_SKYLINE_FFI_ABI_VERSION {
        return TINY_SKYLINE_ERR_ABI_MISMATCH;
    }
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    win.dart_table = Some(copied);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_unregister_dart_table(window_id: u32) -> i32 {
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    win.dart_table = None;
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_register_host_event_callback(
    window_id: u32,
    callback: Option<SkylineHostEventCallback>,
    user_data: *mut c_void,
) -> i32 {
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    win.host_callback = callback.map(|cb| RegisteredHostCallback { cb, user_data });
    TINY_SKYLINE_OK
}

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
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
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
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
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
pub unsafe extern "C" fn tiny_skyline_window_push_page_route(
    window_id: u32,
    page_id: u32,
    config_ptr: *const u8,
    config_len: usize,
) -> i32 {
    let Ok(cfg) = slice_from_raw(config_ptr, config_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let cfg_owned = cfg.to_vec();
    // Never call isolate-local Dart callbacks directly from host/main threads;
    // enqueue the route command and wake Dart via the thread-safe listener `schedule_frame`.
    {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        if !win.pages.contains_key(&page_id) {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        }
        win.pending_route_commands.push(PendingRouteCommand::Push {
            page_id,
            config: cfg_owned,
        });
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_window_pop_page_route(
    window_id: u32,
    delta: u32,
    animated: u8,
) -> i32 {
    {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        win.pending_route_commands.push(PendingRouteCommand::Pop {
            delta: delta.max(1),
            animated,
        });
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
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
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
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
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Some(entry) = win.pages.get_mut(&page_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    entry.page.set_scroll_top(scroll_top.max(0.0));
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_gesture_axes_at(
    window_id: u32,
    page_id: u32,
    x: f32,
    y: f32,
) -> u32 {
    let Ok(mut reg) = registry().lock() else {
        return 0;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return 0;
    };
    let Some(entry) = win.pages.get_mut(&page_id) else {
        return 0;
    };
    entry.page.gesture_axes_at(x, y)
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
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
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
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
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
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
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
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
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

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_apply_ops_json(
    window_id: u32,
    page_id: u32,
    ops_ptr: *const u8,
    ops_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(ops_ptr, ops_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let ops: Vec<SkylineOp> = match serde_json::from_slice::<Vec<SkylineOp>>(bytes) {
        Ok(parsed) => parsed,
        Err(_) => {
            // Filter out non-Skyline glass-easel NodeOperation variants cleanly instead
            // of rejecting the entire batch.
            let Ok(values) = serde_json::from_slice::<Vec<serde_json::Value>>(bytes) else {
                return TINY_SKYLINE_ERR_DECODE;
            };
            values
                .into_iter()
                .filter_map(|v| serde_json::from_value::<SkylineOp>(v).ok())
                .collect()
        }
    };
    {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.apply_ops(&ops);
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
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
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
pub unsafe extern "C" fn tiny_skyline_page_set_hover_active(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    active: u8,
) -> i32 {
    let Ok(id_bytes) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let changed = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.set_hover_active(id, active != 0)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_set_image_metrics(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    natural_width: f32,
    natural_height: f32,
) -> i32 {
    let changed = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(str_id) = entry.page.string_id(node_id).map(str::to_owned) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry
            .page
            .set_image_metrics(&str_id, natural_width, natural_height)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_set_image_metrics_by_str(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    natural_width: f32,
    natural_height: f32,
) -> i32 {
    let Ok(id_bytes) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let changed = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry
            .page
            .set_image_metrics(id, natural_width, natural_height)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_scroll_node_to(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    scroll_left: f32,
    scroll_top: f32,
    out_json_ptr: *mut *mut u8,
    out_json_len: *mut usize,
) -> i32 {
    let (json, needs_frame) = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(str_id) = entry.page.string_id(node_id).map(str::to_owned) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let left_opt = (scroll_left.is_finite() && scroll_left >= 0.0).then_some(scroll_left);
        let top_opt = (scroll_top.is_finite() && scroll_top >= 0.0).then_some(scroll_top);
        let ev = entry.page.scroll_node_to(&str_id, left_opt, top_opt);
        let needs_frame = entry.page.has_scroll_animations();
        (serde_json::to_vec(&ev).unwrap_or_else(|_| b"null".to_vec()), needs_frame)
    };
    if needs_frame {
        schedule_frame_if_registered(window_id);
    }
    if !out_json_ptr.is_null() && !out_json_len.is_null() {
        write_owned_bytes(json, out_json_ptr, out_json_len)
    } else {
        TINY_SKYLINE_OK
    }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_play_animation_json(
    window_id: u32,
    page_id: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(json_ptr, json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(req) = serde_json::from_slice::<ViewAnimationRequest>(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let applied = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.play_view_animation(req)
    };
    if applied {
        schedule_frame_if_registered(window_id);
    }
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_clear_animation_json(
    window_id: u32,
    page_id: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(json_ptr, json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(req) = serde_json::from_slice::<ClearViewAnimationRequest>(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let changed = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.clear_view_animation(req)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_scroll_node_by_str(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    delta_x: f32,
    delta_y: f32,
    out_json_ptr: *mut *mut u8,
    out_json_len: *mut usize,
) -> i32 {
    let Ok(id_bytes) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let json = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let ev = entry.page.scroll_node_by(id, delta_x, delta_y);
        serde_json::to_vec(&ev).unwrap_or_else(|_| b"null".to_vec())
    };
    if !out_json_ptr.is_null() && !out_json_len.is_null() {
        write_owned_bytes(json, out_json_ptr, out_json_len)
    } else {
        TINY_SKYLINE_OK
    }
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_set_input_focused(
    window_id: u32,
    page_id: u32,
    node_id: u32,
) -> i32 {
    {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let target = if node_id == INVALID_NODE_ID {
            None
        } else {
            entry.page.string_id(node_id).map(str::to_owned)
        };
        entry.page.set_input_focused(target.as_deref());
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_set_input_value(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    val_ptr: *const u8,
    val_len: usize,
) -> i32 {
    let Ok(val_bytes) = slice_from_raw(val_ptr, val_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(val) = std::str::from_utf8(val_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let changed = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(str_id) = entry.page.string_id(node_id).map(str::to_owned) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.set_input_value(&str_id, val)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_set_texture_id(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    texture_id: i64,
) -> i32 {
    let Ok(id_bytes) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(str_id) = std::str::from_utf8(id_bytes) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let tex = if texture_id >= 0 { Some(texture_id) } else { None };
    let changed = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        entry.page.set_texture_id(str_id, tex)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    if changed { 1 } else { 0 }
}

#[no_mangle]
pub extern "C" fn tiny_skyline_page_root_node_id(window_id: u32, page_id: u32) -> u32 {
    let Ok(reg) = registry().lock() else {
        return INVALID_NODE_ID;
    };
    reg.windows
        .get(&window_id)
        .and_then(|w| w.pages.get(&page_id))
        .and_then(|p| p.page.root_numeric_id())
        .unwrap_or(INVALID_NODE_ID)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_node_string_id(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let bytes = {
        let Ok(reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(s) = entry.page.string_id(node_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        s.as_bytes().to_vec()
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_hit_test_json(
    window_id: u32,
    page_id: u32,
    x: f32,
    y: f32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let bytes = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let hit = entry.page.hit_test(x, y);
        serde_json::to_vec(&hit).unwrap_or_else(|_| b"null".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_measure_json(
    window_id: u32,
    page_id: u32,
    ids_json_ptr: *const u8,
    ids_json_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let Ok(ids_raw) = slice_from_raw(ids_json_ptr, ids_json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(ids) = serde_json::from_slice::<Vec<String>>(ids_raw) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let bytes = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let rects = entry.page.measure(&ids);
        serde_json::to_vec(&rects).unwrap_or_else(|_| b"{}".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_get_computed_style_json(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    props_json_ptr: *const u8,
    props_json_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let Ok(id_raw) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_raw) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(props_raw) = slice_from_raw(props_json_ptr, props_json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(props) = serde_json::from_slice::<Vec<String>>(props_raw) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let bytes = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let map = entry.page.get_computed_style(id, &props);
        serde_json::to_vec(&map).unwrap_or_else(|_| b"{}".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_inspect_tree_json(
    window_id: u32,
    page_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let bytes = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get_mut(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let tree = entry.page.inspect_tree();
        serde_json::to_vec(&tree).unwrap_or_else(|_| b"null".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_page_hover_config_json(
    window_id: u32,
    page_id: u32,
    id_ptr: *const u8,
    id_len: usize,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let Ok(id_raw) = slice_from_raw(id_ptr, id_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(id) = std::str::from_utf8(id_raw) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let bytes = {
        let Ok(reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(entry) = win.pages.get(&page_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        match entry.page.hover_config(id) {
            Some((classes, start_time, stay_time, stop_propagation)) => serde_json::to_vec(
                &HoverConfigPayload {
                    classes,
                    start_time,
                    stay_time,
                    stop_propagation,
                },
            )
            .unwrap_or_else(|_| b"null".to_vec()),
            None => b"null".to_vec(),
        }
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

/// Flutter UI-thread VSync entrypoint: commits incremental `RenderOp` diffs from each
/// `SkylinePage`, advances CSS `@keyframes` animations, drains queued batches, and
/// invokes `SkylineDartFfiTable.apply_render_ops` strictly outside the registry lock.
#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_begin_frame(window_id: u32, timestamp_us: u64) -> i32 {
    let (apply_cb, push_cb, pop_cb, schedule_cb, route_cmds, drained, any_anim_running): (
        Option<_>,
        Option<_>,
        Option<_>,
        Option<_>,
        Vec<PendingRouteCommand>,
        Vec<(u32, Vec<u8>)>,
        bool,
    ) = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        win.last_frame_timestamp_us = timestamp_us;
        let apply_cb = win.dart_table.and_then(|t| t.apply_render_ops);
        let push_cb = win.dart_table.and_then(|t| t.push_page_route);
        let pop_cb = win.dart_table.and_then(|t| t.pop_page_route);
        let schedule_cb = win.dart_table.and_then(|t| t.schedule_frame);
        let mut batches = Vec::new();
        let mut anim_running = false;
        // Never advance RenderCommitTracker diffs before Dart attaches its receiver,
        // otherwise the initial CreateNode/SetRoot batch would be consumed and dropped.
        if apply_cb.is_none() {
            let win_vp = SkylineViewport {
                width: win.width,
                height: win.height,
                pixel_ratio: win.dpr,
                ..Default::default()
            };
            let _ = win
                .worklet
                .tick(timestamp_us, &win_vp, |_, _| (win.width, win.height));
            return TINY_SKYLINE_OK;
        }
        let route_cmds = std::mem::take(&mut win.pending_route_commands);
        for &page_id in &win.page_order {
            if let Some(entry) = win.pages.get_mut(&page_id) {
                let committed = entry.page.commit_render_ops();
                if !committed.is_empty() {
                    batches.push((page_id, committed));
                }
                let (anim_ops, still_running) = entry.page.tick_animations(timestamp_us);
                if still_running {
                    anim_running = true;
                }
                if let Some(bytes) = anim_ops {
                    batches.push((page_id, bytes));
                }
                for batch in entry.queued_op_batches.drain(..) {
                    batches.push((page_id, batch));
                }
            }
        }
        let win_vp = SkylineViewport {
            width: win.width,
            height: win.height,
            pixel_ratio: win.dpr,
            ..Default::default()
        };
        let (worklet_batches, worklet_running) = win.worklet.tick(timestamp_us, &win_vp, |_, _| {
            (win.width, win.height)
        });
        if worklet_running {
            anim_running = true;
        }
        batches.extend(worklet_batches);
        (apply_cb, push_cb, pop_cb, schedule_cb, route_cmds, batches, anim_running)
    };

    for cmd in route_cmds {
        match cmd {
            PendingRouteCommand::Push { page_id, config } => {
                if let Some(cb) = push_cb {
                    cb(window_id, page_id, config.as_ptr(), config.len());
                }
            }
            PendingRouteCommand::Pop { delta, animated } => {
                if let Some(cb) = pop_cb {
                    cb(window_id, delta, animated);
                }
            }
        }
    }
    if let Some(cb) = apply_cb {
        for (page_id, batch) in &drained {
            cb(window_id, *page_id, batch.as_ptr(), batch.len());
        }
    }
    if any_anim_running {
        if let Some(sched) = schedule_cb {
            sched(window_id);
        }
    }
    TINY_SKYLINE_OK
}

/// Execute `float-pigment-forest` layout on the Flutter UI thread, invoking Dart's synchronous
/// `SkylineDartFfiTable.measure_text` callback (`ui.ParagraphBuilder`) for every measurable leaf.
#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_calculate_layout(
    window_id: u32,
    page_id: u32,
    _root_node_id: u32,
    avail_width: f32,
    avail_height: f32,
    out_rects: *mut SkylineLayoutRect,
    capacity: usize,
) -> i32 {
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let measure_cb = win.dart_table.and_then(|t| t.measure_text);
    let Some(entry) = win.pages.get_mut(&page_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };

    let computed = entry.page.calculate_layout_for_dart(
        avail_width,
        avail_height,
        move |node_id, max_w, max_h| {
            if let Some(cb) = measure_cb {
                let mut out_w = 0.0f32;
                let mut out_h = 0.0f32;
                let mut out_baseline = 0.0f32;
                cb(
                    window_id,
                    page_id,
                    node_id,
                    max_w.unwrap_or(-1.0),
                    max_h.unwrap_or(-1.0),
                    &mut out_w,
                    &mut out_h,
                    &mut out_baseline,
                );
                (out_w.max(0.0), out_h.max(0.0))
            } else {
                (0.0, 0.0)
            }
        },
    );

    if !out_rects.is_null() && capacity > 0 {
        let count = computed.len().min(capacity);
        for (idx, rect) in computed.iter().take(count).enumerate() {
            *out_rects.add(idx) = SkylineLayoutRect {
                node_id: rect.node_id,
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
            };
        }
    }
    computed.len() as i32
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_dispatch_event(
    window_id: u32,
    page_id: u32,
    node_id: u32,
    event_kind: u32,
    payload_ptr: *const u8,
    payload_len: usize,
) -> i32 {
    let Ok(payload) = slice_from_raw(payload_ptr, payload_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let (host_cb, worklet_mutated) = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        win.events.push(DispatchedHostEvent {
            page_id,
            node_id,
            event_kind,
            payload: payload.to_vec(),
        });
        if event_kind == TINY_SKYLINE_EVT_SWIPER_CHANGE && node_id > 0 {
            if let Ok(text) = std::str::from_utf8(payload) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(text) {
                    if let Some(cur) = v.get("current").and_then(|c| c.as_u64()) {
                        if let Some(entry) = win.pages.get_mut(&page_id) {
                            entry.page.set_swiper_current_by_numeric_id(node_id, cur as u32);
                        }
                    }
                }
            }
        }
        let evt_name = match event_kind {
            TINY_SKYLINE_EVT_SCROLL => Some("onscrollupdate"),
            TINY_SKYLINE_EVT_POINTER_DOWN
            | TINY_SKYLINE_EVT_POINTER_MOVE
            | TINY_SKYLINE_EVT_POINTER_UP => Some("ongesture"),
            _ => None,
        };
        let mutated = if let Some(name) = evt_name {
            let payload_str = std::str::from_utf8(payload).unwrap_or("{}");
            win.worklet
                .dispatch_ui_event(page_id, node_id, name, payload_str)
        } else {
            false
        };
        (win.host_callback, mutated)
    };
    if worklet_mutated {
        schedule_frame_if_registered(window_id);
    }
    if let Some(hc) = host_cb {
        (hc.cb)(
            window_id,
            page_id,
            node_id,
            event_kind,
            payload.as_ptr(),
            payload.len(),
            hc.user_data,
        );
    }
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_mount_sliver_child(
    window_id: u32,
    page_id: u32,
    container_id: u32,
    index: u32,
) -> i32 {
    record_sliver_request(window_id, page_id, container_id, index, true)
}

#[no_mangle]
pub extern "C" fn tiny_skyline_unmount_sliver_child(
    window_id: u32,
    page_id: u32,
    container_id: u32,
    index: u32,
) -> i32 {
    record_sliver_request(window_id, page_id, container_id, index, false)
}

fn record_sliver_request(
    window_id: u32,
    page_id: u32,
    container_id: u32,
    index: u32,
    mounted: bool,
) -> i32 {
    let host_cb = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        if !win.pages.contains_key(&page_id) {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        }
        win.sliver_requests.push(SliverMountRequest {
            page_id,
            container_id,
            index,
            mounted,
        });
        win.host_callback
    };
    if let Some(hc) = host_cb {
        let idx_bytes = index.to_le_bytes();
        let kind = if mounted {
            TINY_SKYLINE_EVT_SLIVER_MOUNT
        } else {
            TINY_SKYLINE_EVT_SLIVER_UNMOUNT
        };
        unsafe {
            (hc.cb)(
                window_id,
                page_id,
                container_id,
                kind,
                idx_bytes.as_ptr(),
                idx_bytes.len(),
                hc.user_data,
            );
        }
    }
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

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_register_eval_callback(
    window_id: u32,
    callback: Option<SkylineWorkletEvalCallback>,
    user_data: *mut c_void,
) -> i32 {
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let ud = user_data as usize;
    win.worklet.set_js_evaluator(callback.map(|cb| {
        Box::new(move |hash: u64, code: &str, closure: &str| {
            let mut out_ptr = ptr::null_mut();
            let mut out_len = 0usize;
            let rc = cb(
                hash,
                code.as_ptr(),
                code.len(),
                closure.as_ptr(),
                closure.len(),
                &mut out_ptr,
                &mut out_len,
                ud as *mut c_void,
            );
            if rc != TINY_SKYLINE_OK || out_ptr.is_null() || out_len == 0 {
                return None;
            }
            let slice = slice::from_raw_parts(out_ptr, out_len);
            let s = std::str::from_utf8(slice).ok().map(str::to_owned);
            tiny_skyline_free_buffer(out_ptr, out_len);
            s
        }) as tiny_skyline_core::WorkletJsEvalFn
    }));
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_create_shared(
    window_id: u32,
    initial_json_ptr: *const u8,
    initial_json_len: usize,
) -> u32 {
    let Ok(bytes) = slice_from_raw(initial_json_ptr, initial_json_len) else {
        return 0;
    };
    let initial: serde_json::Value = if bytes.is_empty() {
        serde_json::Value::from(0.0)
    } else {
        serde_json::from_slice(bytes).unwrap_or(serde_json::Value::Null)
    };
    let Ok(mut reg) = registry().lock() else {
        return 0;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return 0;
    };
    win.worklet.create_shared(initial)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_get_shared_json(
    window_id: u32,
    shared_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let bytes = {
        let Ok(reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let Some(val) = win.worklet.get_shared(shared_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        serde_json::to_vec(val).unwrap_or_else(|_| b"null".to_vec())
    };
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_set_shared_json(
    window_id: u32,
    shared_id: u32,
    value_json_ptr: *const u8,
    value_json_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(value_json_ptr, value_json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(val) = serde_json::from_slice::<serde_json::Value>(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let changed = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        win.worklet.set_shared(shared_id, val)
    };
    if changed {
        schedule_frame_if_registered(window_id);
    }
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_start_animation_json(
    window_id: u32,
    shared_id: u32,
    spec_json_ptr: *const u8,
    spec_json_len: usize,
) -> i32 {
    let Ok(bytes) = slice_from_raw(spec_json_ptr, spec_json_len) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(spec) = serde_json::from_slice::<WorkletAnimationSpec>(bytes) else {
        return TINY_SKYLINE_ERR_DECODE;
    };
    let ok = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        win.worklet.start_animation(shared_id, spec)
    };
    if !ok {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    }
    schedule_frame_if_registered(window_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub extern "C" fn tiny_skyline_worklet_cancel_animation(
    window_id: u32,
    shared_id: u32,
) -> i32 {
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    win.worklet.cancel_animation(shared_id);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_register_mapper(
    window_id: u32,
    page_id: u32,
    node_str_id_ptr: *const u8,
    node_str_id_len: usize,
    deps_ptr: *const u32,
    deps_len: usize,
    worklet_hash: u64,
    as_string_ptr: *const u8,
    as_string_len: usize,
    closure_json_ptr: *const u8,
    closure_json_len: usize,
) -> u32 {
    let (Ok(node_bytes), Ok(as_bytes), Ok(closure_bytes)) = (
        slice_from_raw(node_str_id_ptr, node_str_id_len),
        slice_from_raw(as_string_ptr, as_string_len),
        slice_from_raw(closure_json_ptr, closure_json_len),
    ) else {
        return 0;
    };
    let (Ok(node_str), Ok(as_string), Ok(closure_json)) = (
        std::str::from_utf8(node_bytes),
        std::str::from_utf8(as_bytes),
        std::str::from_utf8(closure_bytes),
    ) else {
        return 0;
    };
    let deps: Vec<u32> = if deps_len == 0 || deps_ptr.is_null() {
        Vec::new()
    } else {
        slice::from_raw_parts(deps_ptr, deps_len).to_vec()
    };

    let mapper_id = {
        let Ok(mut reg) = registry().lock() else {
            return 0;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return 0;
        };
        let Some(entry) = win.pages.get(&page_id) else {
            return 0;
        };
        let Some(node_id) = entry.page.numeric_id(node_str) else {
            return 0;
        };
        win.worklet.register_mapper(
            page_id,
            node_id,
            deps,
            worklet_hash,
            as_string.to_owned(),
            closure_json.to_owned(),
        )
    };
    if mapper_id != 0 {
        schedule_frame_if_registered(window_id);
    }
    mapper_id
}

#[no_mangle]
pub extern "C" fn tiny_skyline_worklet_unregister_mapper(
    window_id: u32,
    mapper_id: u32,
) -> i32 {
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    if win.worklet.unregister_mapper(mapper_id) {
        TINY_SKYLINE_OK
    } else {
        TINY_SKYLINE_ERR_NOT_FOUND
    }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_register_event_binding(
    window_id: u32,
    page_id: u32,
    node_str_id_ptr: *const u8,
    node_str_id_len: usize,
    event_name_ptr: *const u8,
    event_name_len: usize,
    worklet_hash: u64,
    as_string_ptr: *const u8,
    as_string_len: usize,
    closure_json_ptr: *const u8,
    closure_json_len: usize,
) -> i32 {
    let (Ok(node_bytes), Ok(evt_bytes), Ok(as_bytes), Ok(closure_bytes)) = (
        slice_from_raw(node_str_id_ptr, node_str_id_len),
        slice_from_raw(event_name_ptr, event_name_len),
        slice_from_raw(as_string_ptr, as_string_len),
        slice_from_raw(closure_json_ptr, closure_json_len),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let (Ok(node_str), Ok(event_name), Ok(as_string), Ok(closure_json)) = (
        std::str::from_utf8(node_bytes),
        std::str::from_utf8(evt_bytes),
        std::str::from_utf8(as_bytes),
        std::str::from_utf8(closure_bytes),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Some(entry) = win.pages.get(&page_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Some(node_id) = entry.page.numeric_id(node_str) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    win.worklet.register_event_binding(WorkletEventBinding {
        page_id,
        node_id,
        event_name: event_name.to_owned(),
        worklet_hash,
        as_string: as_string.to_owned(),
        closure_json: closure_json.to_owned(),
    });
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_worklet_unregister_event_binding(
    window_id: u32,
    page_id: u32,
    node_str_id_ptr: *const u8,
    node_str_id_len: usize,
    event_name_ptr: *const u8,
    event_name_len: usize,
) -> i32 {
    let (Ok(node_bytes), Ok(evt_bytes)) = (
        slice_from_raw(node_str_id_ptr, node_str_id_len),
        slice_from_raw(event_name_ptr, event_name_len),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let (Ok(node_str), Ok(event_name)) = (
        std::str::from_utf8(node_bytes),
        std::str::from_utf8(evt_bytes),
    ) else {
        return TINY_SKYLINE_ERR_INVALID_ARG;
    };
    let Ok(mut reg) = registry().lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let Some(win) = reg.windows.get_mut(&window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Some(entry) = win.pages.get(&page_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Some(node_id) = entry.page.numeric_id(node_str) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    if win.worklet.unregister_event_binding(page_id, node_id, event_name) {
        TINY_SKYLINE_OK
    } else {
        TINY_SKYLINE_ERR_NOT_FOUND
    }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_window_drain_events_json(
    window_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let items: Vec<serde_json::Value> = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let drained = std::mem::take(&mut win.events);
        drained
            .into_iter()
            .map(|ev| {
                let node_str = win
                    .pages
                    .get(&ev.page_id)
                    .and_then(|p| p.page.string_id(ev.node_id))
                    .unwrap_or("")
                    .to_owned();
                let payload_val = serde_json::from_slice::<serde_json::Value>(&ev.payload)
                    .unwrap_or_else(|_| {
                        serde_json::Value::String(String::from_utf8_lossy(&ev.payload).into_owned())
                    });
                serde_json::json!({
                    "pageId": ev.page_id,
                    "nodeId": ev.node_id,
                    "nodeStrId": node_str,
                    "eventKind": ev.event_kind,
                    "payload": payload_val,
                })
            })
            .collect()
    };
    let bytes = serde_json::to_vec(&items).unwrap_or_else(|_| b"[]".to_vec());
    write_owned_bytes(bytes, out_ptr, out_len)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_window_drain_sliver_requests_json(
    window_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let items: Vec<serde_json::Value> = {
        let Ok(mut reg) = registry().lock() else {
            return TINY_SKYLINE_ERR_LOCK;
        };
        let Some(win) = reg.windows.get_mut(&window_id) else {
            return TINY_SKYLINE_ERR_NOT_FOUND;
        };
        let drained = std::mem::take(&mut win.sliver_requests);
        drained
            .into_iter()
            .map(|req| {
                let container_str = win
                    .pages
                    .get(&req.page_id)
                    .and_then(|p| p.page.string_id(req.container_id))
                    .unwrap_or("")
                    .to_owned();
                serde_json::json!({
                    "pageId": req.page_id,
                    "containerId": req.container_id,
                    "containerStrId": container_str,
                    "index": req.index,
                    "mounted": req.mounted,
                })
            })
            .collect()
    };
    let bytes = serde_json::to_vec(&items).unwrap_or_else(|_| b"[]".to_vec());
    write_owned_bytes(bytes, out_ptr, out_len)
}

pub fn drain_dispatched_events(window_id: u32) -> Vec<DispatchedHostEvent> {
    let Ok(mut reg) = registry().lock() else {
        return Vec::new();
    };
    reg.windows
        .get_mut(&window_id)
        .map(|w| std::mem::take(&mut w.events))
        .unwrap_or_default()
}

pub fn drain_sliver_requests(window_id: u32) -> Vec<SliverMountRequest> {
    let Ok(mut reg) = registry().lock() else {
        return Vec::new();
    };
    reg.windows
        .get_mut(&window_id)
        .map(|w| std::mem::take(&mut w.sliver_requests))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;
    use tiny_skyline_core::{RenderNodeKind, RenderOp};

    static SCHEDULE_HITS: AtomicUsize = AtomicUsize::new(0);
    static MEASURE_HITS: AtomicUsize = AtomicUsize::new(0);
    static HOST_EVT_HITS: AtomicUsize = AtomicUsize::new(0);
    static RECEIVED_OPS: OnceLock<Mutex<HashMap<u32, Vec<RenderOp>>>> = OnceLock::new();

    unsafe extern "C" fn test_apply_render_ops(
        window_id: u32,
        _page_id: u32,
        ptr: *const u8,
        len: usize,
    ) {
        let bytes = slice::from_raw_parts(ptr, len);
        let ops = RenderOpDecoder::decode_all(bytes).expect("decode ops in callback");
        RECEIVED_OPS
            .get_or_init(|| Mutex::new(HashMap::new()))
            .lock()
            .unwrap()
            .entry(window_id)
            .or_default()
            .extend(ops);
    }

    unsafe extern "C" fn test_measure_text(
        _window_id: u32,
        _page_id: u32,
        _node_id: u32,
        max_width: f32,
        _max_height: f32,
        out_width: *mut f32,
        out_height: *mut f32,
        out_baseline: *mut f32,
    ) {
        MEASURE_HITS.fetch_add(1, Ordering::SeqCst);
        let natural_w: f32 = 160.0;
        let w = if max_width > 0.0 {
            natural_w.min(max_width)
        } else {
            natural_w
        };
        let lines = if w > 0.0 {
            (natural_w / w).ceil().max(1.0)
        } else {
            1.0
        };
        *out_width = w;
        *out_height = lines * 20.0;
        *out_baseline = 16.0;
    }

    unsafe extern "C" fn test_schedule_frame(_window_id: u32) {
        SCHEDULE_HITS.fetch_add(1, Ordering::SeqCst);
    }

    unsafe extern "C" fn test_host_event(
        _window_id: u32,
        _page_id: u32,
        _node_id: u32,
        _event_kind: u32,
        _payload_ptr: *const u8,
        _payload_len: usize,
        _user_data: *mut c_void,
    ) {
        HOST_EVT_HITS.fetch_add(1, Ordering::SeqCst);
    }

    #[test]
    fn real_skyline_page_end_to_end_ffi_pipeline() {
        assert_eq!(tiny_skyline_ffi_ensure_linked(), TINY_SKYLINE_FFI_ABI_VERSION);

        let win_id = tiny_skyline_window_create(375.0, 812.0, 2.0);
        assert_eq!(tiny_skyline_latest_window_id(), win_id);

        let table = SkylineDartFfiTable {
            abi_version: TINY_SKYLINE_FFI_ABI_VERSION,
            apply_render_ops: Some(test_apply_render_ops),
            measure_text: Some(test_measure_text),
            schedule_frame: Some(test_schedule_frame),
            ..Default::default()
        };
        assert_eq!(
            unsafe { tiny_skyline_register_dart_table(win_id, &table) },
            TINY_SKYLINE_OK
        );
        assert_eq!(
            unsafe {
                tiny_skyline_register_host_event_callback(
                    win_id,
                    Some(test_host_event),
                    ptr::null_mut(),
                )
            },
            TINY_SKYLINE_OK
        );

        assert_eq!(
            tiny_skyline_page_create(win_id, 1, 375.0, 812.0, 2.0),
            TINY_SKYLINE_OK
        );

        // Compile `.fpcssb` bincode and attach to page.
        let path = b"pages/index/index.wxss";
        let css = b".card { width: 200rpx; padding: 10px; background-color: #07c160; }";
        let mut out_ptr = ptr::null_mut();
        let mut out_len = 0usize;
        assert_eq!(
            unsafe {
                tiny_skyline_compile_css_bincode(
                    path.as_ptr(),
                    path.len(),
                    css.as_ptr(),
                    css.len(),
                    0,
                    &mut out_ptr,
                    &mut out_len,
                )
            },
            TINY_SKYLINE_OK
        );
        assert_eq!(
            unsafe {
                tiny_skyline_page_append_bincode_stylesheet(
                    win_id, 1, path.as_ptr(), path.len(), out_ptr, out_len, 1,
                )
            },
            TINY_SKYLINE_OK
        );
        unsafe { tiny_skyline_free_buffer(out_ptr, out_len) };

        // Apply SkylineOps (as sent by glass-easel Composed backend).
        let ops_json = br#"[
            {"op":"createElement","id":"root","tag":"page","stylingName":"page"},
            {"op":"setStyleScope","id":"root","styleScope":1},
            {"op":"setRoot","id":"root"},
            {"op":"createElement","id":"card","tag":"view","stylingName":"view"},
            {"op":"setStyleScope","id":"card","styleScope":1},
            {"op":"addClass","id":"card","value":"card","scope":1},
            {"op":"createText","id":"t1","text":"Unified Skia Layout"},
            {"op":"appendChild","parent":"card","child":"t1"},
            {"op":"appendChild","parent":"root","child":"card"}
        ]"#;
        let prev_sched = SCHEDULE_HITS.load(Ordering::SeqCst);
        assert_eq!(
            unsafe {
                tiny_skyline_page_apply_ops_json(win_id, 1, ops_json.as_ptr(), ops_json.len())
            },
            TINY_SKYLINE_OK
        );
        assert!(SCHEDULE_HITS.load(Ordering::SeqCst) > prev_sched);

        // VSync begin_frame commits incremental binary RenderOps to Dart.
        assert_eq!(unsafe { tiny_skyline_begin_frame(win_id, 16_666) }, TINY_SKYLINE_OK);
        let ops = RECEIVED_OPS
            .get()
            .unwrap()
            .lock()
            .unwrap()
            .get(&win_id)
            .cloned()
            .unwrap_or_default();
        assert!(ops
            .iter()
            .any(|op| matches!(op, RenderOp::CreateNode { kind: RenderNodeKind::Text, .. })));
        assert!(ops.iter().any(
            |op| matches!(op, RenderOp::SetBackgroundColor { color, .. } if *color == [7, 193, 96, 255])
        ));

        // Dart performLayout triggers float-pigment-forest + synchronous Dart measure_text.
        let prev_measure = MEASURE_HITS.load(Ordering::SeqCst);
        let root_id = tiny_skyline_page_root_node_id(win_id, 1);
        assert_ne!(root_id, INVALID_NODE_ID);
        let mut rects = [SkylineLayoutRect::default(); 8];
        let count = unsafe {
            tiny_skyline_calculate_layout(
                win_id,
                1,
                root_id,
                375.0,
                -1.0,
                rects.as_mut_ptr(),
                rects.len(),
            )
        };
        assert_eq!(count, 3);
        assert!(MEASURE_HITS.load(Ordering::SeqCst) > prev_measure);

        // Card width = 200rpx on 375px = 100px; padding = 10 -> inner = 80px ->
        // text natural 160px wraps to 2 lines = 40px -> card height = 10 + 40 + 10 = 60px!
        let card_rect = rects[1];
        assert!((card_rect.width - 100.0).abs() < 0.5, "card_w={}", card_rect.width);
        assert!((card_rect.height - 60.0).abs() < 0.5, "card_h={}", card_rect.height);

        // Verify hit_test & host event callback delivery.
        let mut hit_ptr = ptr::null_mut();
        let mut hit_len = 0usize;
        assert_eq!(
            unsafe { tiny_skyline_page_hit_test_json(win_id, 1, 20.0, 20.0, &mut hit_ptr, &mut hit_len) },
            TINY_SKYLINE_OK
        );
        let hit_str = unsafe { std::str::from_utf8(slice::from_raw_parts(hit_ptr, hit_len)).unwrap() };
        assert!(hit_str.contains("\"targetId\":\"card\""), "hit={hit_str}");
        unsafe { tiny_skyline_free_buffer(hit_ptr, hit_len) };

        let prev_host = HOST_EVT_HITS.load(Ordering::SeqCst);
        let ev = br#"{"x":20,"y":20}"#;
        assert_eq!(
            unsafe {
                tiny_skyline_dispatch_event(
                    win_id,
                    1,
                    card_rect.node_id,
                    TINY_SKYLINE_EVT_TAP,
                    ev.as_ptr(),
                    ev.len(),
                )
            },
            TINY_SKYLINE_OK
        );
        assert_eq!(HOST_EVT_HITS.load(Ordering::SeqCst), prev_host + 1);

        assert_eq!(tiny_skyline_window_destroy(win_id), TINY_SKYLINE_OK);
    }

    unsafe extern "C" fn test_worklet_scroll_eval(
        _hash: u64,
        _code_ptr: *const u8,
        _code_len: usize,
        closure_ptr: *const u8,
        closure_len: usize,
        out_ptr: *mut *mut u8,
        out_len: *mut usize,
        _user_data: *mut c_void,
    ) -> i32 {
        let input = std::str::from_utf8(slice::from_raw_parts(closure_ptr, closure_len)).unwrap_or("{}");
        let parsed: serde_json::Value = serde_json::from_str(input).unwrap_or(serde_json::Value::Null);
        let resp = if let Some(evt) = parsed.get("event") {
            let scroll_top = evt.get("scrollTop").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let sid = parsed
                .get("closure")
                .and_then(|c| c.get("sv"))
                .and_then(|s| s.get("__tinySharedId"))
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            format!(r#"{{"sharedUpdates":{{"{sid}":{scroll_top}}}}}"#)
        } else {
            let v = parsed
                .get("sv")
                .and_then(|s| s.get("value"))
                .and_then(|n| n.as_f64())
                .unwrap_or(0.0);
            format!(r#"{{"transform":"translateY({v}px)"}}"#)
        };
        let bytes = resp.into_bytes();
        let buf = tiny_skyline_alloc_zeroed(bytes.len());
        ptr::copy_nonoverlapping(bytes.as_ptr(), buf, bytes.len());
        *out_ptr = buf;
        *out_len = bytes.len();
        TINY_SKYLINE_OK
    }

    #[test]
    fn phase2_3_texture_sliver_and_worklet_event_closure() {
        let win_id = tiny_skyline_window_create(375.0, 812.0, 2.0);
        let table = SkylineDartFfiTable {
            abi_version: TINY_SKYLINE_FFI_ABI_VERSION,
            apply_render_ops: Some(test_apply_render_ops),
            measure_text: Some(test_measure_text),
            schedule_frame: Some(test_schedule_frame),
            ..Default::default()
        };
        assert_eq!(unsafe { tiny_skyline_register_dart_table(win_id, &table) }, TINY_SKYLINE_OK);
        assert_eq!(tiny_skyline_page_create(win_id, 1, 375.0, 812.0, 2.0), TINY_SKYLINE_OK);

        let ops_json = r#"[
          {"op":"createElement","id":"root","tag":"view"},
          {"op":"createElement","id":"cv","tag":"canvas"},
          {"op":"createElement","id":"lb","tag":"list-builder"},
          {"op":"appendChild","parent":"root","child":"cv"},
          {"op":"appendChild","parent":"root","child":"lb"},
          {"op":"setRoot","id":"root"}
        ]"#;
        assert_eq!(
            unsafe { tiny_skyline_page_apply_ops_json(win_id, 1, ops_json.as_ptr(), ops_json.len()) },
            TINY_SKYLINE_OK
        );

        // 1. Bind FlutterTexture to <canvas> node -> emits RenderOp::SetTextureId
        RECEIVED_OPS.get_or_init(|| Mutex::new(HashMap::new())).lock().unwrap().remove(&win_id);
        assert_eq!(
            unsafe { tiny_skyline_page_set_texture_id(win_id, 1, b"cv".as_ptr(), 2, 77) },
            1
        );
        assert_eq!(unsafe { tiny_skyline_begin_frame(win_id, 1000) }, TINY_SKYLINE_OK);
        assert!(RECEIVED_OPS.get().unwrap().lock().unwrap().get(&win_id).into_iter().flatten().any(
            |op| matches!(op, RenderOp::SetTextureId { texture_id: 77, .. })
        ));

        // 2. Sliver mount/unmount -> drainable as JSON with containerStrId
        let lb_num = {
            let reg = registry().lock().unwrap();
            reg.windows.get(&win_id).unwrap().pages.get(&1).unwrap().page.numeric_id("lb").unwrap()
        };
        assert_eq!(tiny_skyline_mount_sliver_child(win_id, 1, lb_num, 3), TINY_SKYLINE_OK);
        let mut sliver_ptr = ptr::null_mut();
        let mut sliver_len = 0usize;
        assert_eq!(
            unsafe { tiny_skyline_window_drain_sliver_requests_json(win_id, &mut sliver_ptr, &mut sliver_len) },
            TINY_SKYLINE_OK
        );
        let sliver_json = unsafe {
            std::str::from_utf8(slice::from_raw_parts(sliver_ptr, sliver_len)).unwrap().to_owned()
        };
        unsafe { tiny_skyline_free_buffer(sliver_ptr, sliver_len) };
        assert!(sliver_json.contains(r#""containerStrId":"lb""#), "sliver={sliver_json}");
        assert!(sliver_json.contains(r#""index":3"#), "sliver={sliver_json}");

        // 3. UI-thread Worklet event binding: SCROLL -> updates SharedValue -> mapper emits SetTransform
        assert_eq!(
            unsafe { tiny_skyline_worklet_register_eval_callback(win_id, Some(test_worklet_scroll_eval), ptr::null_mut()) },
            TINY_SKYLINE_OK
        );
        let sid = unsafe { tiny_skyline_worklet_create_shared(win_id, b"0".as_ptr(), 1) };
        assert!(sid > 0);
        let closure = format!(r#"{{"sv":{{"__tinySharedId":{sid}}}}}"#);
        let mapper_id = unsafe {
            tiny_skyline_worklet_register_mapper(
                win_id, 1, b"cv".as_ptr(), 2, &sid, 1, 9001,
                b"fn".as_ptr(), 2, closure.as_ptr(), closure.len(),
            )
        };
        assert!(mapper_id > 0);
        assert_eq!(
            unsafe {
                tiny_skyline_worklet_register_event_binding(
                    win_id, 1, b"lb".as_ptr(), 2,
                    b"onscrollupdate".as_ptr(), 14,
                    9002, b"fn".as_ptr(), 2, closure.as_ptr(), closure.len(),
                )
            },
            TINY_SKYLINE_OK
        );
        // Drain initial frame
        assert_eq!(unsafe { tiny_skyline_begin_frame(win_id, 2000) }, TINY_SKYLINE_OK);
        RECEIVED_OPS.get().unwrap().lock().unwrap().remove(&win_id);

        let scroll_payload = br#"{"scrollTop":64.5}"#;
        assert_eq!(
            unsafe {
                tiny_skyline_dispatch_event(
                    win_id, 1, lb_num, TINY_SKYLINE_EVT_SCROLL,
                    scroll_payload.as_ptr(), scroll_payload.len(),
                )
            },
            TINY_SKYLINE_OK
        );
        assert_eq!(unsafe { tiny_skyline_begin_frame(win_id, 3000) }, TINY_SKYLINE_OK);
        let ops_map = RECEIVED_OPS.get().unwrap().lock().unwrap();
        let ops = ops_map.get(&win_id).cloned().unwrap_or_default();
        assert!(
            ops.iter().any(|op| matches!(op, RenderOp::SetTransform { matrix, .. } if (matrix[5] - 64.5).abs() < 0.1)),
            "expected fast-path SetTransform(ty=64.5), got: {:?}",
            ops
        );
        drop(ops_map);

        assert_eq!(tiny_skyline_window_destroy(win_id), TINY_SKYLINE_OK);
    }
}
