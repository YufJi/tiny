import 'dart:ffi' as ffi;
import 'dart:typed_data';

import '../protocol/engine_types.dart';
import '../protocol/render_ops.dart';

typedef SkylineApplyRenderOpsNative = ffi.Void Function(
  ffi.Uint32 windowId,
  ffi.Uint32 pageId,
  ffi.Pointer<ffi.Uint8> ptr,
  ffi.Size len,
);

typedef SkylineMeasureTextNative = ffi.Void Function(
  ffi.Uint32 windowId,
  ffi.Uint32 pageId,
  ffi.Uint32 nodeId,
  ffi.Float maxWidth,
  ffi.Float maxHeight,
  ffi.Pointer<ffi.Float> outWidth,
  ffi.Pointer<ffi.Float> outHeight,
  ffi.Pointer<ffi.Float> outBaseline,
);

typedef SkylinePushPageRouteNative = ffi.Void Function(
  ffi.Uint32 windowId,
  ffi.Uint32 pageId,
  ffi.Pointer<ffi.Uint8> configPtr,
  ffi.Size configLen,
);

typedef SkylinePopPageRouteNative = ffi.Void Function(
  ffi.Uint32 windowId,
  ffi.Uint32 delta,
  ffi.Uint8 animated,
);

typedef SkylineSetInspectorHighlightNative = ffi.Void Function(
  ffi.Uint32 windowId,
  ffi.Uint32 pageId,
  ffi.Uint32 nodeId,
  ffi.Uint8 visible,
);

typedef SkylineTakeSnapshotNative = ffi.Void Function(
  ffi.Uint32 windowId,
  ffi.Uint32 pageId,
  ffi.Uint32 nodeId,
  ffi.Uint64 requestId,
);

typedef SkylineScheduleFrameNative = ffi.Void Function(ffi.Uint32 windowId);

/// C ABI struct matching `SkylineDartFfiTable` in `native/skyline-ffi/include/tiny_skyline_ffi.h`.
final class SkylineDartFfiTableStruct extends ffi.Struct {
  @ffi.Uint32()
  external int abiVersion;

  external ffi.Pointer<ffi.NativeFunction<SkylineApplyRenderOpsNative>> applyRenderOps;
  external ffi.Pointer<ffi.NativeFunction<SkylineMeasureTextNative>> measureText;
  external ffi.Pointer<ffi.NativeFunction<SkylinePushPageRouteNative>> pushPageRoute;
  external ffi.Pointer<ffi.NativeFunction<SkylinePopPageRouteNative>> popPageRoute;
  external ffi.Pointer<ffi.NativeFunction<SkylineSetInspectorHighlightNative>> setInspectorHighlight;
  external ffi.Pointer<ffi.NativeFunction<SkylineTakeSnapshotNative>> takeSnapshot;
  external ffi.Pointer<ffi.NativeFunction<SkylineScheduleFrameNative>> scheduleFrame;
}

/// C ABI struct matching `SkylineLayoutRect` in `native/skyline-ffi/include/tiny_skyline_ffi.h`.
final class SkylineLayoutRectStruct extends ffi.Struct {
  @ffi.Uint32()
  external int nodeId;

  @ffi.Float()
  external double left;

  @ffi.Float()
  external double top;

  @ffi.Float()
  external double width;

  @ffi.Float()
  external double height;
}

/// Dart-side callbacks invoked synchronously on the Flutter UI thread by Rust `skyline-ffi`.
class SkylineDartCallbacks {
  const SkylineDartCallbacks({
    this.onApplyRenderOps,
    this.onMeasureText,
    this.onPushPageRoute,
    this.onPopPageRoute,
    this.onSetInspectorHighlight,
    this.onTakeSnapshot,
    this.onScheduleFrame,
  });

  final void Function(int windowId, int pageId, List<RenderOp> ops)? onApplyRenderOps;
  final SkylineTextMeasureMetrics Function(
    int windowId,
    int pageId,
    int nodeId,
    double? maxWidth,
    double? maxHeight,
  )? onMeasureText;
  final void Function(int windowId, int pageId, Uint8List config)? onPushPageRoute;
  final void Function(int windowId, int delta, bool animated)? onPopPageRoute;
  final void Function(int windowId, int pageId, int nodeId, bool visible)? onSetInspectorHighlight;
  final void Function(int windowId, int pageId, int nodeId, int requestId)? onTakeSnapshot;
  final void Function(int windowId)? onScheduleFrame;
}

/// Owns the `NativeCallable` trampolines registered with Rust for one `SkylineWindow`.
class RegisteredDartTable {
  RegisteredDartTable(this._callables, this._onDispose);

  final List<ffi.NativeCallable<dynamic>> _callables;
  final void Function() _onDispose;
  bool _disposed = false;

  void dispose() {
    if (_disposed) return;
    _disposed = true;
    _onDispose();
    for (final c in _callables) {
      c.close();
    }
    _callables.clear();
  }
}
