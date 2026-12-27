# Native Skyline FFI Context (`native/skyline-ffi`)

Pure C ABI (`include/tiny_skyline_ffi.h`) bridging `tiny-skyline-core` to Dart `dart:ffi`, iOS `TinyKit`, and Desktop N-API.

## Module Layout

- `abi.rs`: C ABI version/error/event constants, `#[repr(C)]` structs (`SkylineDartFfiTable`, `SkylineLayoutRect`), callback typedefs.
- `marshal.rs`: safe raw-pointer slice reading and Rust-owned buffer alloc/free (`tiny_skyline_alloc_zeroed`, `tiny_skyline_free_buffer`).
- `registry.rs`: `RwLock<HashMap<u32, Arc<Mutex<SkylineFfiWindow>>>>` per-window locking registry + `LATEST_WINDOW_ID`.
- `window_api.rs`: window create/destroy, Dart table & host callback registration, route command queue, event/sliver JSON drains.
- `page_api.rs`: page lifecycle, viewport, source & `.fpcssb` stylesheets, tree ops, CSS bincode compiler.
- `interaction_api.rs`: hover, image metrics, scroll, view animations, input focus/value, external textures.
- `query_api.rs`: gesture axes, root/string node IDs, hit-test, measure, computed style, inspect tree, hover config.
- `frame_api.rs`: Flutter UI-thread `begin_frame`, unified `calculate_layout`, event dispatch, Sliver mount/unmount.
- `worklet_api.rs`: `SharedValue`, physics animations, style mappers, sync UI event bindings.

## Invariants

- `tiny_skyline_ffi_ensure_linked()` anchors all 56 exported C ABI symbols against `-dead_strip`.
- All Dart & host callbacks are invoked strictly outside per-window mutex locks to prevent deadlocks.
