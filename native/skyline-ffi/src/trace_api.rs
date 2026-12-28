//! Skyline Rust-side Perfetto trace span buffer and pure C ABI (ADR-0037 Phase 1).
//!
//! Spans match `tiny_host_core::TraceSpan` camelCase JSON schema so hosts can
//! drain `tiny_skyline_trace_drain_json` and feed it directly into
//! `HostEvent::TraceSpans { lane: TraceLane::SkylineCore, spans }`.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;

use crate::abi::{TINY_SKYLINE_ERR_LOCK, TINY_SKYLINE_ERR_NOT_FOUND, TINY_SKYLINE_OK};
use crate::marshal::write_owned_bytes;
use crate::registry::get_window;

const MAX_SKYLINE_TRACE_SPANS: usize = 4096;

/// Fast global check so disabled tracing costs one relaxed atomic load.
static ANY_TRACE_ENABLED: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkylineTraceSpan {
    pub name: String,
    pub cat: String,
    pub ph: &'static str,
    pub ts_us: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dur_us: Option<f64>,
    pub lane: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub args: Option<Value>,
}

pub(crate) struct SkylineTraceBuffer {
    pub(crate) enabled: bool,
    spans: VecDeque<SkylineTraceSpan>,
}

impl SkylineTraceBuffer {
    pub(crate) fn new() -> Self {
        Self {
            enabled: false,
            spans: VecDeque::new(),
        }
    }

    pub(crate) fn set_enabled(&mut self, enabled: bool) {
        self.enabled = enabled;
        if enabled {
            self.spans.clear();
            ANY_TRACE_ENABLED.store(true, Ordering::Relaxed);
        }
    }

    pub(crate) fn record_complete(
        &mut self,
        name: &str,
        cat: &str,
        start_us: f64,
        dur_us: f64,
        page_id: Option<u32>,
        args: Option<Value>,
    ) {
        if !self.enabled {
            return;
        }
        if self.spans.len() >= MAX_SKYLINE_TRACE_SPANS {
            self.spans.pop_front();
        }
        self.spans.push_back(SkylineTraceSpan {
            name: name.to_string(),
            cat: cat.to_string(),
            ph: "X",
            ts_us: start_us,
            dur_us: Some(dur_us.max(0.0)),
            lane: "skyline-core",
            page_id: page_id.map(|id| format!("skyline-{id}")),
            args,
        });
    }

    pub(crate) fn drain(&mut self) -> Vec<SkylineTraceSpan> {
        self.spans.drain(..).collect()
    }
}

#[inline]
pub(crate) fn is_any_trace_enabled() -> bool {
    ANY_TRACE_ENABLED.load(Ordering::Relaxed)
}

#[inline]
pub(crate) fn now_epoch_us() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1_000_000.0)
        .unwrap_or(0.0)
}

#[no_mangle]
pub extern "C" fn tiny_skyline_trace_set_enabled(window_id: u32, enabled: u8) -> i32 {
    let Ok(win_arc) = get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    win.trace.set_enabled(enabled != 0);
    TINY_SKYLINE_OK
}

#[no_mangle]
pub unsafe extern "C" fn tiny_skyline_trace_drain_json(
    window_id: u32,
    out_ptr: *mut *mut u8,
    out_len: *mut usize,
) -> i32 {
    let Ok(win_arc) = get_window(window_id) else {
        return TINY_SKYLINE_ERR_NOT_FOUND;
    };
    let Ok(mut win) = win_arc.lock() else {
        return TINY_SKYLINE_ERR_LOCK;
    };
    let spans = win.trace.drain();
    let json = serde_json::to_vec(&spans).unwrap_or_else(|_| b"[]".to_vec());
    write_owned_bytes(json, out_ptr, out_len)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::marshal::tiny_skyline_free_buffer;
    use crate::page_api::{tiny_skyline_page_apply_ops_binary, tiny_skyline_page_create};
    use crate::window_api::{tiny_skyline_window_create, tiny_skyline_window_destroy};
    use tiny_skyline_core::{encode_tsno_skyline_ops, SkylineOp};

    #[test]
    fn skyline_ffi_trace_captures_and_drains_spans() {
        let win_id = tiny_skyline_window_create(375.0, 667.0, 2.0);
        assert!(win_id > 0);
        assert_eq!(tiny_skyline_page_create(win_id, 1, 375.0, 667.0, 2.0), TINY_SKYLINE_OK);
        assert_eq!(tiny_skyline_trace_set_enabled(win_id, 1), TINY_SKYLINE_OK);

        let tsno = encode_tsno_skyline_ops(&[
            SkylineOp::CreateElement {
                id: "root".to_string(),
                tag: "page".to_string(),
                styling_name: None,
            },
            SkylineOp::SetRoot {
                id: "root".to_string(),
            },
        ]);
        unsafe {
            assert_eq!(
                tiny_skyline_page_apply_ops_binary(win_id, 1, tsno.as_ptr(), tsno.len()),
                TINY_SKYLINE_OK
            );
            let mut ptr: *mut u8 = std::ptr::null_mut();
            let mut len: usize = 0;
            assert_eq!(tiny_skyline_trace_drain_json(win_id, &mut ptr, &mut len), TINY_SKYLINE_OK);
            let slice = std::slice::from_raw_parts(ptr, len);
            let parsed: Value = serde_json::from_slice(slice).expect("valid trace json");
            tiny_skyline_free_buffer(ptr, len);

            let arr = parsed.as_array().expect("trace array");
            assert_eq!(arr.len(), 1);
            assert_eq!(arr[0]["name"], "skyline.apply_ops_binary");
            assert_eq!(arr[0]["lane"], "skyline-core");
            assert_eq!(arr[0]["ph"], "X");
            assert_eq!(arr[0]["args"]["opCount"], 2);
            assert_eq!(arr[0]["args"]["tsnoBytes"], tsno.len());
        }

        assert_eq!(tiny_skyline_trace_set_enabled(win_id, 0), TINY_SKYLINE_OK);
        assert_eq!(tiny_skyline_window_destroy(win_id), TINY_SKYLINE_OK);
    }
}
