//! Headless Flutter Embedder (`flutter_embedder.h`) + double-buffered shared memory
//! transport for Tiny Desktop DevTools (ADR-0036 Phase 4).

pub mod flutter_abi;
#[cfg(not(test))]
pub mod napi_addon;
pub mod shared_frame;

use std::collections::HashMap;
use std::ffi::{c_char, c_void, CStr, CString};
use std::path::PathBuf;
use std::ptr;
use std::slice;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

use flutter_abi::{
    DynamicFlutterLibrary, FlutterEngineHandle, FlutterEngineProcTable, FlutterEngineResult,
    FlutterPlatformMessage, FlutterPointerDeviceKind, FlutterPointerEvent, FlutterPointerPhase,
    FlutterPointerSignalKind, FlutterProjectArgs, FlutterRendererConfig,
    FlutterRendererConfigUnion, FlutterRendererType, FlutterSoftwareRendererConfig,
    FlutterWindowMetricsEvent, FLUTTER_ENGINE_VERSION,
};
use shared_frame::{FrameCopyResult, SharedFrameBuffer};

// Ensure `tiny_skyline_*` symbols are linked into the same desktop cdylib so Dart AOT
// loaded inside the Flutter embedder resolves them via `DynamicLibrary.process()`.
pub extern crate tiny_skyline_ffi;

pub const TINY_DESKTOP_EMBEDDER_OK: i32 = 0;
pub const TINY_DESKTOP_EMBEDDER_ERR_INVALID: i32 = -1;
pub const TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND: i32 = -2;
pub const TINY_DESKTOP_EMBEDDER_ERR_LOAD: i32 = -3;
pub const TINY_DESKTOP_EMBEDDER_ERR_ENGINE: i32 = -4;

struct PresentContext {
    frame_buffer: Arc<SharedFrameBuffer>,
    width_px: AtomicU32,
    height_px: AtomicU32,
}

unsafe extern "C" fn software_surface_present_trampoline(
    user_data: *mut c_void,
    allocation: *const c_void,
    row_bytes: usize,
    height: usize,
) -> bool {
    if user_data.is_null() || allocation.is_null() || row_bytes == 0 || height == 0 {
        return false;
    }
    let ctx = &*(user_data as *const PresentContext);
    let width_px = ctx.width_px.load(Ordering::Acquire);
    let effective_w = if width_px > 0 && (width_px as usize) * 4 <= row_bytes {
        width_px
    } else {
        (row_bytes / 4) as u32
    };
    let bytes = slice::from_raw_parts(allocation as *const u8, row_bytes * height);
    if std::env::var_os("TINY_SKYLINE_DEBUG").is_some() {
        let nz = bytes.iter().filter(|&&b| b != 0).count();
        eprintln!(
            "[embedder-present] row_bytes={} height={} effective_w={} non_zero_bytes={} head={:?}",
            row_bytes,
            height,
            effective_w,
            nz,
            &bytes[..bytes.len().min(16)]
        );
    }
    ctx.frame_buffer
        .publish_rgba(bytes, effective_w, height as u32, row_bytes);
    true
}

pub struct DesktopEmbedderSession {
    pub session_id: u32,
    pub window_id: u32,
    pub width: f32,
    pub height: f32,
    pub dpr: f32,
    pub frame_buffer: Arc<SharedFrameBuffer>,
    present_ctx: *mut PresentContext,
    flutter_lib: Option<DynamicFlutterLibrary>,
    flutter_engine: FlutterEngineHandle,
}

// SAFETY: `DesktopEmbedderSession` lives behind the global session registry Mutex.
unsafe impl Send for DesktopEmbedderSession {}

impl DesktopEmbedderSession {
    pub fn start_with_procs(
        session_id: u32,
        width: f32,
        height: f32,
        dpr: f32,
        shm_backing_path: Option<PathBuf>,
        procs: Option<FlutterEngineProcTable>,
        flutter_lib: Option<DynamicFlutterLibrary>,
        assets_path: &str,
        icu_path: &str,
    ) -> Result<Self, i32> {
        let _ = tiny_skyline_ffi::tiny_skyline_ffi_ensure_linked();
        let window_id = tiny_skyline_ffi::tiny_skyline_window_create(width, height, dpr);
        if window_id == 0 {
            return Err(TINY_DESKTOP_EMBEDDER_ERR_ENGINE);
        }

        let phys_w = (width.max(1.0) * dpr.max(1.0)).ceil() as u32;
        let phys_h = (height.max(1.0) * dpr.max(1.0)).ceil() as u32;
        let frame_buffer = Arc::new(SharedFrameBuffer::new(
            phys_w.max(1024),
            phys_h.max(1024),
            shm_backing_path,
        ));
        let present_ctx = Box::into_raw(Box::new(PresentContext {
            frame_buffer: Arc::clone(&frame_buffer),
            width_px: AtomicU32::new(phys_w),
            height_px: AtomicU32::new(phys_h),
        }));

        let effective_lib = match (flutter_lib, procs) {
            (Some(lib), _) => Some(lib),
            (None, Some(p)) => Some(DynamicFlutterLibrary::from_procs(p)),
            (None, None) => None,
        };

        let mut engine_handle: FlutterEngineHandle = ptr::null_mut();
        if let Some(lib) = &effective_lib {
            let c_assets = CString::new(assets_path).unwrap_or_else(|_| CString::new("").unwrap());
            let c_icu = CString::new(icu_path).unwrap_or_else(|_| CString::new("").unwrap());
            let c_entry = CString::new("skylineLiveMain").unwrap();
            let prog_arg = CString::new("tiny_skyline").unwrap();
            let route_arg = CString::new(format!("--route=/window/{window_id}")).unwrap();
            let argv_ptrs = [prog_arg.as_ptr(), route_arg.as_ptr()];

            let renderer = FlutterRendererConfig {
                kind: FlutterRendererType::Software,
                config: FlutterRendererConfigUnion {
                    software: FlutterSoftwareRendererConfig {
                        struct_size: std::mem::size_of::<FlutterSoftwareRendererConfig>(),
                        surface_present_callback: Some(software_surface_present_trampoline),
                    },
                },
            };
            let args = FlutterProjectArgs {
                assets_path: c_assets.as_ptr(),
                icu_data_path: c_icu.as_ptr(),
                custom_dart_entrypoint: c_entry.as_ptr(),
                command_line_argc: argv_ptrs.len() as i32,
                command_line_argv: argv_ptrs.as_ptr(),
                ..Default::default()
            };

            let res = unsafe {
                (lib.procs.run)(
                    FLUTTER_ENGINE_VERSION,
                    &renderer,
                    &args,
                    present_ctx as *mut c_void,
                    &mut engine_handle,
                )
            };
            if res != FlutterEngineResult::Success {
                tiny_skyline_ffi::tiny_skyline_window_destroy(window_id);
                unsafe { drop(Box::from_raw(present_ctx)) };
                return Err(TINY_DESKTOP_EMBEDDER_ERR_ENGINE);
            }

            let metrics = FlutterWindowMetricsEvent {
                struct_size: std::mem::size_of::<FlutterWindowMetricsEvent>(),
                width: phys_w as usize,
                height: phys_h as usize,
                pixel_ratio: dpr.max(1.0) as f64,
                left: 0,
                top: 0,
                physical_view_inset_top: 0.0,
                physical_view_inset_right: 0.0,
                physical_view_inset_bottom: 0.0,
                physical_view_inset_left: 0.0,
                display_id: 0,
                view_id: 0,
            };
            unsafe {
                let _ = (lib.procs.send_window_metrics)(engine_handle, &metrics);
            }
        }

        Ok(Self {
            session_id,
            window_id,
            width,
            height,
            dpr,
            frame_buffer,
            present_ctx,
            flutter_lib: effective_lib,
            flutter_engine: engine_handle,
        })
    }

    pub fn resize(&mut self, width: f32, height: f32, dpr: f32) -> i32 {
        self.width = width.max(1.0);
        self.height = height.max(1.0);
        self.dpr = if dpr > 0.0 { dpr } else { 1.0 };
        let phys_w = (self.width * self.dpr).ceil() as u32;
        let phys_h = (self.height * self.dpr).ceil() as u32;
        unsafe {
            (*self.present_ctx).width_px.store(phys_w, Ordering::Release);
            (*self.present_ctx).height_px.store(phys_h, Ordering::Release);
        }
        if let Some(lib) = &self.flutter_lib {
            if !self.flutter_engine.is_null() {
                let metrics = FlutterWindowMetricsEvent {
                    struct_size: std::mem::size_of::<FlutterWindowMetricsEvent>(),
                    width: phys_w as usize,
                    height: phys_h as usize,
                    pixel_ratio: self.dpr as f64,
                    left: 0,
                    top: 0,
                    physical_view_inset_top: 0.0,
                    physical_view_inset_right: 0.0,
                    physical_view_inset_bottom: 0.0,
                    physical_view_inset_left: 0.0,
                    display_id: 0,
                    view_id: 0,
                };
                unsafe {
                    let _ = (lib.procs.send_window_metrics)(self.flutter_engine, &metrics);
                }
            }
        }
        TINY_DESKTOP_EMBEDDER_OK
    }

    pub fn send_pointer(
        &self,
        phase: FlutterPointerPhase,
        x: f64,
        y: f64,
        scroll_dx: f64,
        scroll_dy: f64,
        signal_kind: FlutterPointerSignalKind,
        timestamp_us: u64,
    ) -> i32 {
        if let Some(lib) = &self.flutter_lib {
            if !self.flutter_engine.is_null() {
                let ev = FlutterPointerEvent {
                    struct_size: std::mem::size_of::<FlutterPointerEvent>(),
                    phase,
                    timestamp: timestamp_us as usize,
                    x: x * (self.dpr as f64),
                    y: y * (self.dpr as f64),
                    device: 0,
                    signal_kind,
                    scroll_delta_x: scroll_dx * (self.dpr as f64),
                    scroll_delta_y: scroll_dy * (self.dpr as f64),
                    device_kind: FlutterPointerDeviceKind::Mouse,
                    buttons: if matches!(phase, FlutterPointerPhase::Down | FlutterPointerPhase::Move) {
                        1
                    } else {
                        0
                    },
                    pan_x: 0.0,
                    pan_y: 0.0,
                    scale: 1.0,
                    rotation: 0.0,
                    view_id: 0,
                };
                let res = unsafe { (lib.procs.send_pointer_event)(self.flutter_engine, &ev, 1) };
                if res != FlutterEngineResult::Success {
                    return TINY_DESKTOP_EMBEDDER_ERR_ENGINE;
                }
            }
        }
        TINY_DESKTOP_EMBEDDER_OK
    }

    pub fn send_text_input(&self, json_bytes: &[u8]) -> i32 {
        if let Some(lib) = &self.flutter_lib {
            if !self.flutter_engine.is_null() {
                let channel = CString::new("flutter/textinput").unwrap();
                let msg = FlutterPlatformMessage {
                    struct_size: std::mem::size_of::<FlutterPlatformMessage>(),
                    channel: channel.as_ptr(),
                    message: json_bytes.as_ptr(),
                    message_size: json_bytes.len(),
                    response_handle: ptr::null(),
                };
                let res = unsafe { (lib.procs.send_platform_message)(self.flutter_engine, &msg) };
                if res != FlutterEngineResult::Success {
                    return TINY_DESKTOP_EMBEDDER_ERR_ENGINE;
                }
            }
        }
        TINY_DESKTOP_EMBEDDER_OK
    }

    pub fn copy_latest_frame(&self, last_frame_id: u32, dst: &mut [u8]) -> FrameCopyResult {
        self.frame_buffer.copy_latest_frame(last_frame_id, dst)
    }
}

impl Drop for DesktopEmbedderSession {
    fn drop(&mut self) {
        if let Some(lib) = &self.flutter_lib {
            if !self.flutter_engine.is_null() {
                unsafe {
                    let _ = (lib.procs.shutdown)(self.flutter_engine);
                }
                self.flutter_engine = ptr::null_mut();
            }
        }
        tiny_skyline_ffi::tiny_skyline_window_destroy(self.window_id);
        if !self.present_ctx.is_null() {
            unsafe {
                drop(Box::from_raw(self.present_ctx));
            }
            self.present_ctx = ptr::null_mut();
        }
    }
}

static NEXT_SESSION_ID: AtomicU32 = AtomicU32::new(1);
static SESSIONS: OnceLock<Mutex<HashMap<u32, DesktopEmbedderSession>>> = OnceLock::new();

fn sessions() -> &'static Mutex<HashMap<u32, DesktopEmbedderSession>> {
    SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

unsafe fn opt_cstr(ptr: *const c_char) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    let s = CStr::from_ptr(ptr).to_str().ok()?;
    if s.is_empty() {
        None
    } else {
        Some(s.to_owned())
    }
}

#[no_mangle]
pub unsafe extern "C" fn tiny_desktop_embedder_create(
    width: f32,
    height: f32,
    dpr: f32,
    shm_backing_path: *const c_char,
    engine_lib_path: *const c_char,
    flutter_assets_path: *const c_char,
    icu_data_path: *const c_char,
) -> u32 {
    let shm_path = opt_cstr(shm_backing_path).map(PathBuf::from);
    let lib_path = opt_cstr(engine_lib_path);
    let assets = opt_cstr(flutter_assets_path).unwrap_or_default();
    let icu = opt_cstr(icu_data_path).unwrap_or_default();

    let flutter_lib = match lib_path {
        Some(path) => match DynamicFlutterLibrary::load(&path) {
            Ok(lib) => Some(lib),
            Err(_) => return 0,
        },
        None => None,
    };

    let session_id = NEXT_SESSION_ID.fetch_add(1, Ordering::Relaxed);
    let Ok(session) = DesktopEmbedderSession::start_with_procs(
        session_id,
        width,
        height,
        dpr,
        shm_path,
        None,
        flutter_lib,
        &assets,
        &icu,
    ) else {
        return 0;
    };
    let Ok(mut map) = sessions().lock() else {
        return 0;
    };
    map.insert(session_id, session);
    session_id
}

#[no_mangle]
pub extern "C" fn tiny_desktop_embedder_destroy(session_id: u32) -> i32 {
    let Ok(mut map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    if map.remove(&session_id).is_some() {
        TINY_DESKTOP_EMBEDDER_OK
    } else {
        TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND
    }
}

#[no_mangle]
pub extern "C" fn tiny_desktop_embedder_window_id(session_id: u32) -> u32 {
    let Ok(map) = sessions().lock() else {
        return 0;
    };
    map.get(&session_id).map(|s| s.window_id).unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn tiny_desktop_embedder_resize(
    session_id: u32,
    width: f32,
    height: f32,
    dpr: f32,
) -> i32 {
    let Ok(mut map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    let Some(session) = map.get_mut(&session_id) else {
        return TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND;
    };
    session.resize(width, height, dpr)
}

#[no_mangle]
pub extern "C" fn tiny_desktop_embedder_send_pointer(
    session_id: u32,
    phase: u32,
    x: f64,
    y: f64,
    scroll_dx: f64,
    scroll_dy: f64,
    signal_kind: u32,
    timestamp_us: u64,
) -> i32 {
    let phase_enum = match phase {
        0 => FlutterPointerPhase::Cancel,
        1 => FlutterPointerPhase::Up,
        2 => FlutterPointerPhase::Down,
        3 => FlutterPointerPhase::Move,
        4 => FlutterPointerPhase::Add,
        5 => FlutterPointerPhase::Remove,
        _ => FlutterPointerPhase::Hover,
    };
    let signal_enum = match signal_kind {
        1 => FlutterPointerSignalKind::Scroll,
        2 => FlutterPointerSignalKind::ScrollInertiaCancel,
        3 => FlutterPointerSignalKind::Scale,
        _ => FlutterPointerSignalKind::None,
    };
    let Ok(map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    let Some(session) = map.get(&session_id) else {
        return TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND;
    };
    session.send_pointer(phase_enum, x, y, scroll_dx, scroll_dy, signal_enum, timestamp_us)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_desktop_embedder_send_text_input(
    session_id: u32,
    json_ptr: *const u8,
    json_len: usize,
) -> i32 {
    if json_ptr.is_null() && json_len > 0 {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    }
    let bytes = if json_len == 0 {
        &[]
    } else {
        slice::from_raw_parts(json_ptr, json_len)
    };
    let Ok(map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    let Some(session) = map.get(&session_id) else {
        return TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND;
    };
    session.send_text_input(bytes)
}

#[no_mangle]
pub unsafe extern "C" fn tiny_desktop_embedder_copy_latest_frame(
    session_id: u32,
    last_frame_id: u32,
    out_rgba: *mut u8,
    capacity: usize,
    out_width: *mut u32,
    out_height: *mut u32,
    out_frame_id: *mut u32,
) -> i32 {
    if out_rgba.is_null() && capacity > 0 {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    }
    let Ok(map) = sessions().lock() else {
        return TINY_DESKTOP_EMBEDDER_ERR_INVALID;
    };
    let Some(session) = map.get(&session_id) else {
        return TINY_DESKTOP_EMBEDDER_ERR_NOT_FOUND;
    };
    let dst = if capacity == 0 {
        &mut []
    } else {
        slice::from_raw_parts_mut(out_rgba, capacity)
    };
    let res = session.copy_latest_frame(last_frame_id, dst);
    if !out_width.is_null() {
        *out_width = res.width;
    }
    if !out_height.is_null() {
        *out_height = res.height;
    }
    if !out_frame_id.is_null() {
        *out_frame_id = res.frame_id;
    }
    if res.updated { 1 } else { 0 }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    static MOCK_PRESENT_PTR: OnceLock<Mutex<usize>> = OnceLock::new();
    static MOCK_USER_DATA: OnceLock<Mutex<usize>> = OnceLock::new();
    static MOCK_POINTER_COUNT: AtomicUsize = AtomicUsize::new(0);
    static MOCK_TEXT_INPUT_COUNT: AtomicUsize = AtomicUsize::new(0);

    unsafe extern "C" fn mock_run(
        _version: usize,
        config: *const FlutterRendererConfig,
        _args: *const FlutterProjectArgs,
        user_data: *mut c_void,
        engine_out: *mut FlutterEngineHandle,
    ) -> FlutterEngineResult {
        let cb = (*config).config.software.surface_present_callback.unwrap();
        *MOCK_PRESENT_PTR.get_or_init(|| Mutex::new(0)).lock().unwrap() = cb as *const () as usize;
        *MOCK_USER_DATA.get_or_init(|| Mutex::new(0)).lock().unwrap() = user_data as usize;
        *engine_out = 0x1234 as FlutterEngineHandle;
        FlutterEngineResult::Success
    }

    unsafe extern "C" fn mock_shutdown(_engine: FlutterEngineHandle) -> FlutterEngineResult {
        FlutterEngineResult::Success
    }

    unsafe extern "C" fn mock_metrics(
        _engine: FlutterEngineHandle,
        _event: *const FlutterWindowMetricsEvent,
    ) -> FlutterEngineResult {
        FlutterEngineResult::Success
    }

    unsafe extern "C" fn mock_pointer(
        _engine: FlutterEngineHandle,
        _events: *const FlutterPointerEvent,
        count: usize,
    ) -> FlutterEngineResult {
        MOCK_POINTER_COUNT.fetch_add(count, Ordering::SeqCst);
        FlutterEngineResult::Success
    }

    unsafe extern "C" fn mock_platform_msg(
        _engine: FlutterEngineHandle,
        msg: *const FlutterPlatformMessage,
    ) -> FlutterEngineResult {
        let ch = CStr::from_ptr((*msg).channel).to_str().unwrap_or("");
        if ch == "flutter/textinput" && (*msg).message_size > 0 {
            MOCK_TEXT_INPUT_COUNT.fetch_add(1, Ordering::SeqCst);
        }
        FlutterEngineResult::Success
    }

    #[test]
    fn headless_embedder_presents_offscreen_rgba_through_shared_memory_and_backing_file() {
        let tmp_path = std::env::temp_dir().join(format!(
            "tiny-skyline-shm-test-{}.bin",
            std::process::id()
        ));
        let procs = FlutterEngineProcTable {
            run: mock_run,
            shutdown: mock_shutdown,
            send_window_metrics: mock_metrics,
            send_pointer_event: mock_pointer,
            send_platform_message: mock_platform_msg,
        };

        let session = DesktopEmbedderSession::start_with_procs(
            1,
            4.0,
            2.0,
            1.0,
            Some(tmp_path.clone()),
            Some(procs),
            None,
            "/tmp/assets",
            "/tmp/icudtl.dat",
        )
        .expect("start mock flutter embedder session");
        assert_ne!(session.window_id, 0);

        // Simulate Flutter Raster thread presenting a 4x2 frame with 24-byte row stride (8B padding)
        // filled with WeChat green #07c160ff.
        let present_fn: flutter_abi::FlutterSoftwareSurfacePresentCallback = unsafe {
            std::mem::transmute(*MOCK_PRESENT_PTR.get().unwrap().lock().unwrap())
        };
        let ud = *MOCK_USER_DATA.get().unwrap().lock().unwrap() as *mut c_void;
        let mut padded = vec![0u8; 24 * 2];
        for row in 0..2 {
            for col in 0..4 {
                let off = row * 24 + col * 4;
                padded[off..off + 4].copy_from_slice(&[7, 193, 96, 255]);
            }
        }
        assert!(unsafe { present_fn(ud, padded.as_ptr() as *const c_void, 24, 2) });

        // Copy latest frame into V8-sandbox-safe destination buffer.
        let mut out = vec![0u8; 4 * 2 * 4];
        let copy1 = session.copy_latest_frame(0, &mut out);
        assert!(copy1.updated);
        assert_eq!(copy1.frame_id, 1);
        assert_eq!(copy1.width, 4);
        assert_eq!(copy1.height, 2);
        assert_eq!(&out[0..4], &[7, 193, 96, 255]);
        assert_eq!(&out[28..32], &[7, 193, 96, 255]);

        // Re-reading with same frame_id skips redundant copy.
        let copy2 = session.copy_latest_frame(1, &mut out);
        assert!(!copy2.updated);

        // Cross-process backing file carries identical header + pixels.
        let (fid, fw, fh, file_px) =
            shared_frame::read_backing_file_frame(&tmp_path, 1024 * 1024 * 4).expect("read shm file");
        assert_eq!((fid, fw, fh), (1, 4, 2));
        assert_eq!(&file_px[0..4], &[7, 193, 96, 255]);

        // Pointer & IME platform messages reach the Flutter engine cleanly.
        assert_eq!(
            session.send_pointer(
                FlutterPointerPhase::Down,
                20.0,
                30.0,
                0.0,
                0.0,
                FlutterPointerSignalKind::None,
                1000,
            ),
            TINY_DESKTOP_EMBEDDER_OK
        );
        assert_eq!(
            session.send_text_input(
                r#"{"method":"TextInputClient.updateEditingState","args":[1,{"text":"你好"}]}"#.as_bytes()
            ),
            TINY_DESKTOP_EMBEDDER_OK
        );
        assert_eq!(MOCK_POINTER_COUNT.load(Ordering::SeqCst), 1);
        assert_eq!(MOCK_TEXT_INPUT_COUNT.load(Ordering::SeqCst), 1);

        drop(session);
        let _ = std::fs::remove_file(tmp_path);
    }
}
