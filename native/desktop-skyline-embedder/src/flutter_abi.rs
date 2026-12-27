//! Official upstream Flutter Embedder (`flutter_embedder.h`) C ABI bindings.
//!
//! Dynamically loads `libflutter_engine.{dylib,so,dll}` at runtime via OS loader
//! so Tiny builds with zero Flutter C++ engine fork and zero compile-time engine SDK dependency.

use std::ffi::{c_char, c_void, CString};
use std::ptr;

pub const FLUTTER_ENGINE_VERSION: usize = 1;

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FlutterEngineResult {
    Success = 0,
    InvalidLibraryVersion = 1,
    InvalidArguments = 2,
    InternalInconsistency = 3,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FlutterRendererType {
    OpenGL = 0,
    Software = 1,
    Metal = 2,
    Vulkan = 3,
}

pub type FlutterSoftwareSurfacePresentCallback = unsafe extern "C" fn(
    user_data: *mut c_void,
    allocation: *const c_void,
    row_bytes: usize,
    height: usize,
) -> bool;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct FlutterSoftwareRendererConfig {
    pub struct_size: usize,
    pub surface_present_callback: Option<FlutterSoftwareSurfacePresentCallback>,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub union FlutterRendererConfigUnion {
    pub software: FlutterSoftwareRendererConfig,
    // Reserved padding matching the largest official union arm (`FlutterOpenGLRendererConfig`).
    pub _pad: [usize; 16],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct FlutterRendererConfig {
    pub kind: FlutterRendererType,
    pub config: FlutterRendererConfigUnion,
}

#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct FlutterWindowMetricsEvent {
    pub struct_size: usize,
    pub width: usize,
    pub height: usize,
    pub pixel_ratio: f64,
    pub left: usize,
    pub top: usize,
    pub physical_view_inset_top: f64,
    pub physical_view_inset_right: f64,
    pub physical_view_inset_bottom: f64,
    pub physical_view_inset_left: f64,
    pub display_id: u64,
    pub view_id: i64,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FlutterPointerPhase {
    Cancel = 0,
    Up = 1,
    Down = 2,
    Move = 3,
    Add = 4,
    Remove = 5,
    Hover = 6,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FlutterPointerDeviceKind {
    Mouse = 1,
    Touch = 2,
    Stylus = 3,
    Trackpad = 4,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FlutterPointerSignalKind {
    None = 0,
    Scroll = 1,
    ScrollInertiaCancel = 2,
    Scale = 3,
}

#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct FlutterPointerEvent {
    pub struct_size: usize,
    pub phase: FlutterPointerPhase,
    pub timestamp: usize,
    pub x: f64,
    pub y: f64,
    pub device: i32,
    pub signal_kind: FlutterPointerSignalKind,
    pub scroll_delta_x: f64,
    pub scroll_delta_y: f64,
    pub device_kind: FlutterPointerDeviceKind,
    pub buttons: i64,
    pub pan_x: f64,
    pub pan_y: f64,
    pub scale: f64,
    pub rotation: f64,
    pub view_id: i64,
}

#[repr(C)]
#[derive(Debug, Clone, Copy)]
pub struct FlutterPlatformMessage {
    pub struct_size: usize,
    pub channel: *const c_char,
    pub message: *const u8,
    pub message_size: usize,
    pub response_handle: *const c_void,
}

#[repr(C)]
pub struct FlutterProjectArgs {
    pub struct_size: usize,
    pub assets_path: *const c_char,
    pub main_path_unused: *const c_char,
    pub packages_path_unused: *const c_char,
    pub icu_data_path: *const c_char,
    pub command_line_argc: i32,
    pub command_line_argv: *const *const c_char,
    pub platform_message_callback: *const c_void,
    pub vm_snapshot_data: *const u8,
    pub vm_snapshot_data_size: usize,
    pub vm_snapshot_instructions: *const u8,
    pub vm_snapshot_instructions_size: usize,
    pub isolate_snapshot_data: *const u8,
    pub isolate_snapshot_data_size: usize,
    pub isolate_snapshot_instructions: *const u8,
    pub isolate_snapshot_instructions_size: usize,
    pub root_isolate_create_callback: *const c_void,
    pub update_semantics_node_callback: *const c_void,
    pub update_semantics_custom_action_callback: *const c_void,
    pub persistent_cache_path: *const c_char,
    pub is_persistent_cache_read_only: bool,
    pub vsync_callback: *const c_void,
    pub custom_dart_entrypoint: *const c_char,
    pub custom_task_runners: *const c_void,
    pub shutdown_dart_vm_when_done: bool,
    pub compositor: *const c_void,
    pub dart_old_gen_heap_size: i64,
    pub compute_platform_resolved_locale_callback: *const c_void,
    pub dart_entrypoint_argc: i32,
    pub dart_entrypoint_argv: *const *const c_char,
    pub log_message_callback: *const c_void,
    pub log_tag: *const c_char,
    pub on_pre_engine_restart_callback: *const c_void,
    pub update_semantics_callback: *const c_void,
    pub update_semantics_callback2: *const c_void,
    pub channel_update_callback: *const c_void,
    pub view_focus_change_request_callback: *const c_void,
    pub engine_id: i64,
}

impl Default for FlutterProjectArgs {
    fn default() -> Self {
        Self {
            struct_size: std::mem::size_of::<Self>(),
            assets_path: ptr::null(),
            main_path_unused: ptr::null(),
            packages_path_unused: ptr::null(),
            icu_data_path: ptr::null(),
            command_line_argc: 0,
            command_line_argv: ptr::null(),
            platform_message_callback: ptr::null(),
            vm_snapshot_data: ptr::null(),
            vm_snapshot_data_size: 0,
            vm_snapshot_instructions: ptr::null(),
            vm_snapshot_instructions_size: 0,
            isolate_snapshot_data: ptr::null(),
            isolate_snapshot_data_size: 0,
            isolate_snapshot_instructions: ptr::null(),
            isolate_snapshot_instructions_size: 0,
            root_isolate_create_callback: ptr::null(),
            update_semantics_node_callback: ptr::null(),
            update_semantics_custom_action_callback: ptr::null(),
            persistent_cache_path: ptr::null(),
            is_persistent_cache_read_only: false,
            vsync_callback: ptr::null(),
            custom_dart_entrypoint: ptr::null(),
            custom_task_runners: ptr::null(),
            shutdown_dart_vm_when_done: true,
            compositor: ptr::null(),
            dart_old_gen_heap_size: -1,
            compute_platform_resolved_locale_callback: ptr::null(),
            dart_entrypoint_argc: 0,
            dart_entrypoint_argv: ptr::null(),
            log_message_callback: ptr::null(),
            log_tag: ptr::null(),
            on_pre_engine_restart_callback: ptr::null(),
            update_semantics_callback: ptr::null(),
            update_semantics_callback2: ptr::null(),
            channel_update_callback: ptr::null(),
            view_focus_change_request_callback: ptr::null(),
            engine_id: 0,
        }
    }
}

pub type FlutterEngineHandle = *mut c_void;

pub type FnFlutterEngineRun = unsafe extern "C" fn(
    version: usize,
    config: *const FlutterRendererConfig,
    args: *const FlutterProjectArgs,
    user_data: *mut c_void,
    engine_out: *mut FlutterEngineHandle,
) -> FlutterEngineResult;

pub type FnFlutterEngineShutdown =
    unsafe extern "C" fn(engine: FlutterEngineHandle) -> FlutterEngineResult;

pub type FnFlutterEngineSendWindowMetricsEvent = unsafe extern "C" fn(
    engine: FlutterEngineHandle,
    event: *const FlutterWindowMetricsEvent,
) -> FlutterEngineResult;

pub type FnFlutterEngineSendPointerEvent = unsafe extern "C" fn(
    engine: FlutterEngineHandle,
    events: *const FlutterPointerEvent,
    events_count: usize,
) -> FlutterEngineResult;

pub type FnFlutterEngineSendPlatformMessage = unsafe extern "C" fn(
    engine: FlutterEngineHandle,
    message: *const FlutterPlatformMessage,
) -> FlutterEngineResult;

/// Resolved function table from upstream `libflutter_engine.{dylib,so}` (or a mock in tests).
#[derive(Clone, Copy)]
pub struct FlutterEngineProcTable {
    pub run: FnFlutterEngineRun,
    pub shutdown: FnFlutterEngineShutdown,
    pub send_window_metrics: FnFlutterEngineSendWindowMetricsEvent,
    pub send_pointer_event: FnFlutterEngineSendPointerEvent,
    pub send_platform_message: FnFlutterEngineSendPlatformMessage,
}

#[cfg(unix)]
extern "C" {
    fn dlopen(filename: *const c_char, flag: i32) -> *mut c_void;
    fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    fn dlclose(handle: *mut c_void) -> i32;
}

#[cfg(unix)]
const RTLD_NOW: i32 = 2;

pub struct DynamicFlutterLibrary {
    handle: *mut c_void,
    pub procs: FlutterEngineProcTable,
}

// SAFETY: Dynamic library handle and C function pointers are process-global immutable symbols.
unsafe impl Send for DynamicFlutterLibrary {}
unsafe impl Sync for DynamicFlutterLibrary {}

impl DynamicFlutterLibrary {
    #[cfg(unix)]
    pub fn load(path: &str) -> Result<Self, String> {
        struct RawLibGuard(*mut c_void);
        impl Drop for RawLibGuard {
            fn drop(&mut self) {
                if !self.0.is_null() {
                    unsafe { dlclose(self.0) };
                }
            }
        }

        let c_path = CString::new(path).map_err(|e| e.to_string())?;
        let handle = unsafe { dlopen(c_path.as_ptr(), RTLD_NOW) };
        if handle.is_null() {
            return Err(format!("dlopen failed for Flutter embedder library: {path}"));
        }
        let mut guard = RawLibGuard(handle);
        let lookup = |name: &str| -> Result<*mut c_void, String> {
            let c_name = CString::new(name).unwrap();
            let sym = unsafe { dlsym(guard.0, c_name.as_ptr()) };
            if sym.is_null() {
                Err(format!("missing symbol `{name}` in {path}"))
            } else {
                Ok(sym)
            }
        };
        let procs = unsafe {
            FlutterEngineProcTable {
                run: std::mem::transmute::<*mut c_void, FnFlutterEngineRun>(lookup(
                    "FlutterEngineRun",
                )?),
                shutdown: std::mem::transmute::<*mut c_void, FnFlutterEngineShutdown>(lookup(
                    "FlutterEngineShutdown",
                )?),
                send_window_metrics: std::mem::transmute::<
                    *mut c_void,
                    FnFlutterEngineSendWindowMetricsEvent,
                >(lookup("FlutterEngineSendWindowMetricsEvent")?),
                send_pointer_event: std::mem::transmute::<
                    *mut c_void,
                    FnFlutterEngineSendPointerEvent,
                >(lookup("FlutterEngineSendPointerEvent")?),
                send_platform_message: std::mem::transmute::<
                    *mut c_void,
                    FnFlutterEngineSendPlatformMessage,
                >(lookup("FlutterEngineSendPlatformMessage")?),
            }
        };
        let owned_handle = guard.0;
        guard.0 = ptr::null_mut();
        Ok(Self {
            handle: owned_handle,
            procs,
        })
    }

    #[cfg(not(unix))]
    pub fn load(path: &str) -> Result<Self, String> {
        Err(format!("dynamic loader not wired for this OS yet: {path}"))
    }

    pub fn from_procs(procs: FlutterEngineProcTable) -> Self {
        Self {
            handle: ptr::null_mut(),
            procs,
        }
    }
}

impl Drop for DynamicFlutterLibrary {
    fn drop(&mut self) {
        #[cfg(unix)]
        if !self.handle.is_null() {
            unsafe {
                dlclose(self.handle);
            }
            self.handle = ptr::null_mut();
        }
    }
}
