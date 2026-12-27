# Desktop Devtool Context (`@tiny-devkit/devtool-desktop`)

Electron hybrid desktop DevTools combining WebView (`WebContentsView`) and headless Skyline rendering (`native/desktop-skyline-embedder`).

## Utility Process (`src/utility/`)

- `worklet-vm.ts`: sandboxed `node:vm` Worklet evaluator (`DesktopWorkletVmEvaluator`).
- `shm-frame-store.ts`: persistent file-descriptor TSFM double-buffered shared frame store (`SharedFrameStore`).
- `skyline-session.ts`: Skyline page/window session lifecycle, `.fpcssb` stylesheet loading, ops forwarding, focus, highlight, and frame polling (`DesktopSkylineWorkerHost`).
- `skyline-worker.ts`: thin `utilityProcess` IPC entrypoint.

## Invariants

- Main process (`src/main/index.ts`) always runs Skyline inside `electron.utilityProcess` (no in-process fallback).
- Preload (`preload.cjs` / `src/preload/index.ts`) copies TSFM frames directly into caller-provided `Uint8Array` buffers without per-frame temporary allocations.
