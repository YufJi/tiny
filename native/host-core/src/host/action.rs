use serde::Serialize;
use serde_json::Value;

use crate::bridge::TransportFrame;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageDescriptor {
    pub page_id: String,
    pub path: String,
}

/// Static stylesheet hint attached to `HostAction::CreatePage` for parallel warmup (ADR-0037 Phase 3).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StylePreloadEntry {
    pub path: String,
    pub output_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bincode_output_path: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum HostAction {
    SendServiceFrame {
        frame: TransportFrame,
    },
    SendRenderFrame {
        page_id: String,
        frame: TransportFrame,
    },
    CreatePage {
        page_id: String,
        path: String,
        renderer: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        style_preload: Vec<StylePreloadEntry>,
    },
    ActivatePage {
        page_id: String,
    },
    DestroyPage {
        page_id: String,
    },
    SetAppVisible {
        visible: bool,
    },
    UpdateUIState {
        state: Value,
    },
    CommandResult {
        command: String,
        result: Value,
    },
    PlatformCall {
        request_id: String,
        method: String,
        params: Value,
        page_id: Option<String>,
    },
    /// A render surface asked the host for a value (picker, native dialog, …).
    RenderHostRequest {
        request_id: String,
        page_id: String,
        method: String,
        payload: Value,
    },
    Diagnostic {
        level: String,
        payload: Value,
    },
}
