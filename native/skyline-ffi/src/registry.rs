//! Thread-safe window/page registry with per-window locking.

use std::collections::HashMap;
use std::sync::atomic::AtomicU32;
use std::sync::{Arc, Mutex, OnceLock, RwLock};

use tiny_skyline_core::{SkylineFeatureFlags, SkylinePage, SkylineViewport, WorkletRuntime};

use crate::abi::{
    DispatchedHostEvent, RegisteredHostCallback, SkylineDartFfiTable, SliverMountRequest,
    TINY_SKYLINE_ERR_LOCK, TINY_SKYLINE_ERR_NOT_FOUND,
};
use crate::trace_api::SkylineTraceBuffer;

pub(crate) struct SkylineFfiPage {
    pub(crate) page: SkylinePage,
    pub(crate) queued_op_batches: Vec<Vec<u8>>,
}

// SAFETY: `SkylinePage` (`float-pigment-css` `Rc` + `float-pigment-forest` pointers) is
// created, accessed, and dropped strictly while holding the per-window `Mutex`.
unsafe impl Send for SkylineFfiPage {}

impl SkylineFfiPage {
    pub(crate) fn new(width: f32, height: f32, dpr: f32) -> Self {
        let viewport = SkylineViewport {
            width: width.max(1.0),
            height: height.max(1.0),
            pixel_ratio: dpr.max(1.0),
            ..Default::default()
        };
        Self {
            page: SkylinePage::new(viewport, SkylineFeatureFlags::default()),
            queued_op_batches: Vec::new(),
        }
    }
}

pub(crate) enum PendingRouteCommand {
    Push { page_id: u32, config: Vec<u8> },
    Pop { delta: u32, animated: u8 },
}

pub(crate) struct SkylineFfiWindow {
    pub(crate) width: f32,
    pub(crate) height: f32,
    pub(crate) dpr: f32,
    pub(crate) dart_table: Option<SkylineDartFfiTable>,
    pub(crate) host_callback: Option<RegisteredHostCallback>,
    pub(crate) pages: HashMap<u32, SkylineFfiPage>,
    pub(crate) page_order: Vec<u32>,
    pub(crate) pending_route_commands: Vec<PendingRouteCommand>,
    pub(crate) worklet: WorkletRuntime,
    pub(crate) last_frame_timestamp_us: u64,
    pub(crate) events: Vec<DispatchedHostEvent>,
    pub(crate) sliver_requests: Vec<SliverMountRequest>,
    pub(crate) trace: SkylineTraceBuffer,
}

impl SkylineFfiWindow {
    pub(crate) fn new(width: f32, height: f32, dpr: f32) -> Self {
        Self {
            width: width.max(1.0),
            height: height.max(1.0),
            dpr: dpr.max(1.0),
            dart_table: None,
            host_callback: None,
            pages: HashMap::new(),
            page_order: Vec::new(),
            pending_route_commands: Vec::new(),
            worklet: WorkletRuntime::new(),
            last_frame_timestamp_us: 0,
            events: Vec::new(),
            sliver_requests: Vec::new(),
            trace: SkylineTraceBuffer::new(),
        }
    }
}

pub(crate) static NEXT_WINDOW_ID: AtomicU32 = AtomicU32::new(1);
pub(crate) static LATEST_WINDOW_ID: AtomicU32 = AtomicU32::new(0);
static WINDOWS: OnceLock<RwLock<HashMap<u32, Arc<Mutex<SkylineFfiWindow>>>>> = OnceLock::new();

pub(crate) fn windows_map() -> &'static RwLock<HashMap<u32, Arc<Mutex<SkylineFfiWindow>>>> {
    WINDOWS.get_or_init(|| RwLock::new(HashMap::new()))
}

pub(crate) fn get_window(window_id: u32) -> Result<Arc<Mutex<SkylineFfiWindow>>, i32> {
    let map = windows_map().read().map_err(|_| TINY_SKYLINE_ERR_LOCK)?;
    map.get(&window_id)
        .cloned()
        .ok_or(TINY_SKYLINE_ERR_NOT_FOUND)
}

pub(crate) fn with_window<R>(
    window_id: u32,
    f: impl FnOnce(&mut SkylineFfiWindow) -> R,
) -> Result<R, i32> {
    let handle = get_window(window_id)?;
    let mut win = handle.lock().map_err(|_| TINY_SKYLINE_ERR_LOCK)?;
    Ok(f(&mut win))
}

pub(crate) fn schedule_frame_if_registered(window_id: u32) {
    let cb = with_window(window_id, |win| win.dart_table.and_then(|t| t.schedule_frame))
        .ok()
        .flatten();
    if let Some(f) = cb {
        unsafe { f(window_id) };
    }
}
