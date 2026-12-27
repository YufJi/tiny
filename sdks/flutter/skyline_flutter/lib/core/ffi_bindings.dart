import 'dart:convert';
import 'dart:ffi' as ffi;
import 'dart:typed_data';

import 'render_op.dart';

const int tinySkylineFfiAbiVersion = 1;

const int tinySkylineOk = 0;
const int tinySkylineErrInvalidArg = -1;
const int tinySkylineErrNotFound = -2;
const int tinySkylineErrAbiMismatch = -3;
const int tinySkylineErrDecode = -4;
const int tinySkylineErrLock = -5;

const int tinySkylineEvtPointerDown = 1;
const int tinySkylineEvtPointerMove = 2;
const int tinySkylineEvtPointerUp = 3;
const int tinySkylineEvtPointerCancel = 4;
const int tinySkylineEvtTap = 5;
const int tinySkylineEvtScroll = 6;
const int tinySkylineEvtInputChange = 7;
const int tinySkylineEvtInputFocus = 8;
const int tinySkylineEvtInputBlur = 9;
const int tinySkylineEvtImageLoad = 10;
const int tinySkylineEvtImageError = 11;
const int tinySkylineEvtEngineReady = 12;
const int tinySkylineEvtSliverMount = 13;
const int tinySkylineEvtSliverUnmount = 14;
const int tinySkylineEvtNavigateBack = 15;
const int tinySkylineEvtSwiperChange = 16;
const int tinySkylineEvtSheetSizeChange = 17;
const int tinySkylineEvtRefresherRefresh = 18;
const int tinySkylineEvtSnapshotReady = 19;
const int tinySkylineEvtRefresherPulling = 20;
const int tinySkylineEvtRefresherRestore = 21;
const int tinySkylineEvtRefresherAbort = 22;
const int tinySkylineEvtScrollStart = 23;
const int tinySkylineEvtScrollEnd = 24;
const int tinySkylineEvtDragStart = 25;
const int tinySkylineEvtDragging = 26;
const int tinySkylineEvtDragEnd = 27;
const int tinySkylineEvtInputConfirm = 28;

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

class SkylineTextMeasureMetrics {
  const SkylineTextMeasureMetrics({
    required this.width,
    required this.height,
    this.baseline = 0.0,
  });
  final double width;
  final double height;
  final double baseline;
}

class SkylineLayoutRect {
  const SkylineLayoutRect({
    required this.nodeId,
    required this.left,
    required this.top,
    required this.width,
    required this.height,
  });
  final int nodeId;
  final double left;
  final double top;
  final double width;
  final double height;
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
  RegisteredDartTable._(this._callables, this._onDispose);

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

/// Direct `dart:ffi` binding to `native/skyline-ffi` (iOS, Android, Desktop Embedder).
class TinySkylineFfi {
  TinySkylineFfi(ffi.DynamicLibrary lib)
    : _abiVersion = lib.lookupFunction<ffi.Uint32 Function(), int Function()>(
        'tiny_skyline_abi_version',
      ),
      _latestWindowId = lib.lookupFunction<ffi.Uint32 Function(), int Function()>(
        'tiny_skyline_latest_window_id',
      ),
      _windowCreate = lib
          .lookupFunction<
            ffi.Uint32 Function(ffi.Float, ffi.Float, ffi.Float),
            int Function(double, double, double)
          >('tiny_skyline_window_create'),
      _windowDestroy = lib.lookupFunction<ffi.Int32 Function(ffi.Uint32), int Function(int)>(
        'tiny_skyline_window_destroy',
      ),
      _registerDartTable = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Pointer<SkylineDartFfiTableStruct>),
            int Function(int, ffi.Pointer<SkylineDartFfiTableStruct>)
          >('tiny_skyline_register_dart_table'),
      _unregisterDartTable = lib.lookupFunction<ffi.Int32 Function(ffi.Uint32), int Function(int)>(
        'tiny_skyline_unregister_dart_table',
      ),
      _pageCreate = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Float, ffi.Float, ffi.Float),
            int Function(int, int, double, double, double)
          >('tiny_skyline_page_create'),
      _pageDestroy = lib
          .lookupFunction<ffi.Int32 Function(ffi.Uint32, ffi.Uint32), int Function(int, int)>(
            'tiny_skyline_page_destroy',
          ),
      _pageSetViewport = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Float, ffi.Float, ffi.Float),
            int Function(int, int, double, double, double)
          >('tiny_skyline_page_set_viewport'),
      _pageSetScrollTop = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Float),
            int Function(int, int, double)
          >('tiny_skyline_page_set_scroll_top'),
      _pageGestureAxesAt = lib
          .lookupFunction<
            ffi.Uint32 Function(ffi.Uint32, ffi.Uint32, ffi.Float, ffi.Float),
            int Function(int, int, double, double)
          >('tiny_skyline_page_gesture_axes_at'),
      _pageAppendSourceStylesheet = lib
          .lookupFunction<
            ffi.Int32 Function(
              ffi.Uint32,
              ffi.Uint32,
              ffi.Pointer<ffi.Uint8>,
              ffi.Size,
              ffi.Pointer<ffi.Uint8>,
              ffi.Size,
              ffi.Uint32,
            ),
            int Function(
              int,
              int,
              ffi.Pointer<ffi.Uint8>,
              int,
              ffi.Pointer<ffi.Uint8>,
              int,
              int,
            )
          >('tiny_skyline_page_append_source_stylesheet'),
      _pageAppendBincodeStylesheet = lib
          .lookupFunction<
            ffi.Int32 Function(
              ffi.Uint32,
              ffi.Uint32,
              ffi.Pointer<ffi.Uint8>,
              ffi.Size,
              ffi.Pointer<ffi.Uint8>,
              ffi.Size,
              ffi.Uint32,
            ),
            int Function(
              int,
              int,
              ffi.Pointer<ffi.Uint8>,
              int,
              ffi.Pointer<ffi.Uint8>,
              int,
              int,
            )
          >('tiny_skyline_page_append_bincode_stylesheet'),
      _pageApplyOpsJson = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Pointer<ffi.Uint8>, ffi.Size),
            int Function(int, int, ffi.Pointer<ffi.Uint8>, int)
          >('tiny_skyline_page_apply_ops_json'),
      _pageEnqueueRenderOps = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Pointer<ffi.Uint8>, ffi.Size),
            int Function(int, int, ffi.Pointer<ffi.Uint8>, int)
          >('tiny_skyline_page_enqueue_render_ops'),
      _pageSetImageMetrics = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Uint32, ffi.Float, ffi.Float),
            int Function(int, int, int, double, double)
          >('tiny_skyline_page_set_image_metrics'),
      _pageScrollNodeTo = lib
          .lookupFunction<
            ffi.Int32 Function(
              ffi.Uint32,
              ffi.Uint32,
              ffi.Uint32,
              ffi.Float,
              ffi.Float,
              ffi.Pointer<ffi.Pointer<ffi.Uint8>>,
              ffi.Pointer<ffi.Size>,
            ),
            int Function(
              int,
              int,
              int,
              double,
              double,
              ffi.Pointer<ffi.Pointer<ffi.Uint8>>,
              ffi.Pointer<ffi.Size>,
            )
          >('tiny_skyline_page_scroll_node_to'),
      _pageSetInputFocused = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Uint32),
            int Function(int, int, int)
          >('tiny_skyline_page_set_input_focused'),
      _pageSetInputValue = lib
          .lookupFunction<
            ffi.Int32 Function(
              ffi.Uint32,
              ffi.Uint32,
              ffi.Uint32,
              ffi.Pointer<ffi.Uint8>,
              ffi.Size,
            ),
            int Function(int, int, int, ffi.Pointer<ffi.Uint8>, int)
          >('tiny_skyline_page_set_input_value'),
      _pageRootNodeId = lib
          .lookupFunction<ffi.Uint32 Function(ffi.Uint32, ffi.Uint32), int Function(int, int)>(
            'tiny_skyline_page_root_node_id',
          ),
      _beginFrame = lib
          .lookupFunction<ffi.Int32 Function(ffi.Uint32, ffi.Uint64), int Function(int, int)>(
            'tiny_skyline_begin_frame',
          ),
      _calculateLayout = lib
          .lookupFunction<
            ffi.Int32 Function(
              ffi.Uint32,
              ffi.Uint32,
              ffi.Uint32,
              ffi.Float,
              ffi.Float,
              ffi.Pointer<SkylineLayoutRectStruct>,
              ffi.Size,
            ),
            int Function(int, int, int, double, double, ffi.Pointer<SkylineLayoutRectStruct>, int)
          >('tiny_skyline_calculate_layout'),
      _dispatchEvent = lib
          .lookupFunction<
            ffi.Int32 Function(
              ffi.Uint32,
              ffi.Uint32,
              ffi.Uint32,
              ffi.Uint32,
              ffi.Pointer<ffi.Uint8>,
              ffi.Size,
            ),
            int Function(int, int, int, int, ffi.Pointer<ffi.Uint8>, int)
          >('tiny_skyline_dispatch_event'),
      _mountSliverChild = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Uint32, ffi.Uint32),
            int Function(int, int, int, int)
          >('tiny_skyline_mount_sliver_child'),
      _unmountSliverChild = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Uint32, ffi.Uint32),
            int Function(int, int, int, int)
          >('tiny_skyline_unmount_sliver_child'),
      _compileCssBincode = lib
          .lookupFunction<
            ffi.Int32 Function(
              ffi.Pointer<ffi.Uint8>,
              ffi.Size,
              ffi.Pointer<ffi.Uint8>,
              ffi.Size,
              ffi.Uint8,
              ffi.Pointer<ffi.Pointer<ffi.Uint8>>,
              ffi.Pointer<ffi.Size>,
            ),
            int Function(
              ffi.Pointer<ffi.Uint8>,
              int,
              ffi.Pointer<ffi.Uint8>,
              int,
              int,
              ffi.Pointer<ffi.Pointer<ffi.Uint8>>,
              ffi.Pointer<ffi.Size>,
            )
          >('tiny_skyline_compile_css_bincode'),
      _allocZeroed = lib
          .lookupFunction<
            ffi.Pointer<ffi.Uint8> Function(ffi.Size),
            ffi.Pointer<ffi.Uint8> Function(int)
          >('tiny_skyline_alloc_zeroed'),
      _freeBuffer = lib
          .lookupFunction<
            ffi.Void Function(ffi.Pointer<ffi.Uint8>, ffi.Size),
            void Function(ffi.Pointer<ffi.Uint8>, int)
          >('tiny_skyline_free_buffer');

  factory TinySkylineFfi.openPath(String path) => TinySkylineFfi(ffi.DynamicLibrary.open(path));
  factory TinySkylineFfi.process() => TinySkylineFfi(ffi.DynamicLibrary.process());

  final int Function() _abiVersion;
  final int Function() _latestWindowId;
  final int Function(double, double, double) _windowCreate;
  final int Function(int) _windowDestroy;
  final int Function(int, ffi.Pointer<SkylineDartFfiTableStruct>) _registerDartTable;
  final int Function(int) _unregisterDartTable;
  final int Function(int, int, double, double, double) _pageCreate;
  final int Function(int, int) _pageDestroy;
  final int Function(int, int, double, double, double) _pageSetViewport;
  final int Function(int, int, double) _pageSetScrollTop;
  final int Function(int, int, double, double) _pageGestureAxesAt;
  final int Function(int, int, ffi.Pointer<ffi.Uint8>, int, ffi.Pointer<ffi.Uint8>, int, int)
      _pageAppendSourceStylesheet;
  final int Function(int, int, ffi.Pointer<ffi.Uint8>, int, ffi.Pointer<ffi.Uint8>, int, int)
      _pageAppendBincodeStylesheet;
  final int Function(int, int, ffi.Pointer<ffi.Uint8>, int) _pageApplyOpsJson;
  final int Function(int, int, ffi.Pointer<ffi.Uint8>, int) _pageEnqueueRenderOps;
  final int Function(int, int, int, double, double) _pageSetImageMetrics;
  final int Function(
    int,
    int,
    int,
    double,
    double,
    ffi.Pointer<ffi.Pointer<ffi.Uint8>>,
    ffi.Pointer<ffi.Size>,
  ) _pageScrollNodeTo;
  final int Function(int, int, int) _pageSetInputFocused;
  final int Function(int, int, int, ffi.Pointer<ffi.Uint8>, int) _pageSetInputValue;
  final int Function(int, int) _pageRootNodeId;
  final int Function(int, int) _beginFrame;
  final int Function(int, int, int, double, double, ffi.Pointer<SkylineLayoutRectStruct>, int)
      _calculateLayout;
  final int Function(int, int, int, int, ffi.Pointer<ffi.Uint8>, int) _dispatchEvent;
  final int Function(int, int, int, int) _mountSliverChild;
  final int Function(int, int, int, int) _unmountSliverChild;
  final int Function(
    ffi.Pointer<ffi.Uint8>,
    int,
    ffi.Pointer<ffi.Uint8>,
    int,
    int,
    ffi.Pointer<ffi.Pointer<ffi.Uint8>>,
    ffi.Pointer<ffi.Size>,
  ) _compileCssBincode;
  final ffi.Pointer<ffi.Uint8> Function(int) _allocZeroed;
  final void Function(ffi.Pointer<ffi.Uint8>, int) _freeBuffer;

  int abiVersion() => _abiVersion();
  int latestWindowId() => _latestWindowId();

  int createWindow({required double width, required double height, double dpr = 2.0}) =>
      _windowCreate(width, height, dpr);

  int destroyWindow(int windowId) => _windowDestroy(windowId);

  int createPage({
    required int windowId,
    required int pageId,
    double width = 0,
    double height = 0,
    double dpr = 0,
  }) =>
      _pageCreate(windowId, pageId, width, height, dpr);

  int destroyPage(int windowId, int pageId) => _pageDestroy(windowId, pageId);

  int setPageScrollTop(int windowId, int pageId, double scrollTop) =>
      _pageSetScrollTop(windowId, pageId, scrollTop);

  int gestureAxesAt(int windowId, int pageId, double x, double y) =>
      _pageGestureAxesAt(windowId, pageId, x, y);

  int setViewport({
    required int windowId,
    required int pageId,
    required double width,
    required double height,
    required double dpr,
  }) =>
      _pageSetViewport(windowId, pageId, width, height, dpr);

  int rootNodeId(int windowId, int pageId) => _pageRootNodeId(windowId, pageId);

  RegisteredDartTable registerDartTable(int windowId, SkylineDartCallbacks callbacks) {
    final callables = <ffi.NativeCallable<dynamic>>[];
    final tableBytes = ffi.sizeOf<SkylineDartFfiTableStruct>();
    final rawPtr = _allocZeroed(tableBytes);
    try {
      final tablePtr = rawPtr.cast<SkylineDartFfiTableStruct>();
      final table = tablePtr.ref;
      table.abiVersion = tinySkylineFfiAbiVersion;
      table.applyRenderOps = ffi.nullptr;
      table.measureText = ffi.nullptr;
      table.pushPageRoute = ffi.nullptr;
      table.popPageRoute = ffi.nullptr;
      table.setInspectorHighlight = ffi.nullptr;
      table.takeSnapshot = ffi.nullptr;
      table.scheduleFrame = ffi.nullptr;

      if (callbacks.onApplyRenderOps != null) {
        final cb = callbacks.onApplyRenderOps!;
        final nc = ffi.NativeCallable<SkylineApplyRenderOpsNative>.isolateLocal(
          (int winId, int pageId, ffi.Pointer<ffi.Uint8> ptr, int len) {
            final bytes = Uint8List.fromList(ptr.asTypedList(len));
            cb(winId, pageId, RenderOpDecoder.decodeAll(bytes));
          },
        );
        callables.add(nc);
        table.applyRenderOps = nc.nativeFunction;
      }

      if (callbacks.onMeasureText != null) {
        final cb = callbacks.onMeasureText!;
        final nc = ffi.NativeCallable<SkylineMeasureTextNative>.isolateLocal(
          (
            int winId,
            int pageId,
            int nodeId,
            double maxW,
            double maxH,
            ffi.Pointer<ffi.Float> outW,
            ffi.Pointer<ffi.Float> outH,
            ffi.Pointer<ffi.Float> outBaseline,
          ) {
            final metrics = cb(
              winId,
              pageId,
              nodeId,
              maxW >= 0 ? maxW : null,
              maxH >= 0 ? maxH : null,
            );
            outW.value = metrics.width;
            outH.value = metrics.height;
            outBaseline.value = metrics.baseline;
          },
        );
        callables.add(nc);
        table.measureText = nc.nativeFunction;
      }

      if (callbacks.onPushPageRoute != null) {
        final cb = callbacks.onPushPageRoute!;
        final nc = ffi.NativeCallable<SkylinePushPageRouteNative>.isolateLocal(
          (int winId, int pageId, ffi.Pointer<ffi.Uint8> ptr, int len) {
            cb(winId, pageId, Uint8List.fromList(ptr.asTypedList(len)));
          },
        );
        callables.add(nc);
        table.pushPageRoute = nc.nativeFunction;
      }

      if (callbacks.onPopPageRoute != null) {
        final cb = callbacks.onPopPageRoute!;
        final nc = ffi.NativeCallable<SkylinePopPageRouteNative>.isolateLocal(
          (int winId, int delta, int animated) => cb(winId, delta, animated != 0),
        );
        callables.add(nc);
        table.popPageRoute = nc.nativeFunction;
      }

      if (callbacks.onSetInspectorHighlight != null) {
        final cb = callbacks.onSetInspectorHighlight!;
        final nc = ffi.NativeCallable<SkylineSetInspectorHighlightNative>.isolateLocal(
          (int winId, int pageId, int nodeId, int visible) =>
              cb(winId, pageId, nodeId, visible != 0),
        );
        callables.add(nc);
        table.setInspectorHighlight = nc.nativeFunction;
      }

      if (callbacks.onTakeSnapshot != null) {
        final cb = callbacks.onTakeSnapshot!;
        final nc = ffi.NativeCallable<SkylineTakeSnapshotNative>.isolateLocal(
          (int winId, int pageId, int nodeId, int requestId) =>
              cb(winId, pageId, nodeId, requestId),
        );
        callables.add(nc);
        table.takeSnapshot = nc.nativeFunction;
      }

      if (callbacks.onScheduleFrame != null) {
        final cb = callbacks.onScheduleFrame!;
        // Thread-safe listener callable so host/JS/iOS main threads can safely
        // request Flutter VSync frames without violating isolate thread affinity!
        final nc = ffi.NativeCallable<SkylineScheduleFrameNative>.listener(cb);
        callables.add(nc);
        table.scheduleFrame = nc.nativeFunction;
      }

      final rc = _registerDartTable(windowId, tablePtr);
      if (rc != tinySkylineOk) {
        for (final c in callables) {
          c.close();
        }
        throw StateError('tiny_skyline_register_dart_table failed: $rc');
      }
      return RegisteredDartTable._(callables, () {
        _unregisterDartTable(windowId);
      });
    } finally {
      _freeBuffer(rawPtr, tableBytes);
    }
  }

  Uint8List compileCssBincode(String path, String source, {bool globalScope = false}) {
    final pathBytes = utf8.encode(path);
    final srcBytes = utf8.encode(source);
    final pathPtr = _copyToNative(pathBytes);
    final srcPtr = _copyToNative(srcBytes);
    final outPtrCellBytes = ffi.sizeOf<ffi.Pointer<ffi.Uint8>>();
    final outLenCellBytes = ffi.sizeOf<ffi.Size>();
    final outPtrCell = _allocZeroed(outPtrCellBytes).cast<ffi.Pointer<ffi.Uint8>>();
    final outLenCell = _allocZeroed(outLenCellBytes).cast<ffi.Size>();
    try {
      final rc = _compileCssBincode(
        pathPtr,
        pathBytes.length,
        srcPtr,
        srcBytes.length,
        globalScope ? 1 : 0,
        outPtrCell,
        outLenCell,
      );
      if (rc != tinySkylineOk) {
        throw StateError('tiny_skyline_compile_css_bincode failed: $rc');
      }
      final bufPtr = outPtrCell.value;
      final bufLen = outLenCell.value;
      if (bufPtr == ffi.nullptr || bufLen == 0) {
        return Uint8List(0);
      }
      try {
        return Uint8List.fromList(bufPtr.asTypedList(bufLen));
      } finally {
        _freeBuffer(bufPtr, bufLen);
      }
    } finally {
      _freeBuffer(pathPtr, pathBytes.length);
      _freeBuffer(srcPtr, srcBytes.length);
      _freeBuffer(outPtrCell.cast<ffi.Uint8>(), outPtrCellBytes);
      _freeBuffer(outLenCell.cast<ffi.Uint8>(), outLenCellBytes);
    }
  }

  int appendSourceStylesheet({
    required int windowId,
    required int pageId,
    required String path,
    required String content,
    int scopeId = 0,
  }) {
    final pathBytes = utf8.encode(path);
    final contentBytes = utf8.encode(content);
    final pathPtr = _copyToNative(pathBytes);
    final contentPtr = _copyToNative(contentBytes);
    try {
      return _pageAppendSourceStylesheet(
        windowId,
        pageId,
        pathPtr,
        pathBytes.length,
        contentPtr,
        contentBytes.length,
        scopeId,
      );
    } finally {
      _freeBuffer(pathPtr, pathBytes.length);
      _freeBuffer(contentPtr, contentBytes.length);
    }
  }

  int appendBincodeStylesheet({
    required int windowId,
    required int pageId,
    required String path,
    required Uint8List bincode,
    int scopeId = 0,
  }) {
    final pathBytes = utf8.encode(path);
    final pathPtr = _copyToNative(pathBytes);
    final binPtr = _copyToNative(bincode);
    try {
      return _pageAppendBincodeStylesheet(
        windowId,
        pageId,
        pathPtr,
        pathBytes.length,
        binPtr,
        bincode.length,
        scopeId,
      );
    } finally {
      _freeBuffer(pathPtr, pathBytes.length);
      _freeBuffer(binPtr, bincode.length);
    }
  }

  int applyOpsJson(int windowId, int pageId, String opsJson) {
    final bytes = utf8.encode(opsJson);
    final ptr = _copyToNative(bytes);
    try {
      return _pageApplyOpsJson(windowId, pageId, ptr, bytes.length);
    } finally {
      _freeBuffer(ptr, bytes.length);
    }
  }

  int enqueueRenderOps(int windowId, int pageId, Uint8List encodedBatch) {
    final ptr = _copyToNative(encodedBatch);
    try {
      return _pageEnqueueRenderOps(windowId, pageId, ptr, encodedBatch.length);
    } finally {
      _freeBuffer(ptr, encodedBatch.length);
    }
  }

  int setImageMetrics({
    required int windowId,
    required int pageId,
    required int nodeId,
    required double naturalWidth,
    required double naturalHeight,
  }) =>
      _pageSetImageMetrics(windowId, pageId, nodeId, naturalWidth, naturalHeight);

  String? scrollNodeTo({
    required int windowId,
    required int pageId,
    required int nodeId,
    double scrollLeft = -1.0,
    double scrollTop = -1.0,
  }) {
    final outPtrCellBytes = ffi.sizeOf<ffi.Pointer<ffi.Uint8>>();
    final outLenCellBytes = ffi.sizeOf<ffi.Size>();
    final outPtrCell = _allocZeroed(outPtrCellBytes).cast<ffi.Pointer<ffi.Uint8>>();
    final outLenCell = _allocZeroed(outLenCellBytes).cast<ffi.Size>();
    try {
      final rc = _pageScrollNodeTo(
        windowId,
        pageId,
        nodeId,
        scrollLeft,
        scrollTop,
        outPtrCell,
        outLenCell,
      );
      if (rc != tinySkylineOk) return null;
      final bufPtr = outPtrCell.value;
      final bufLen = outLenCell.value;
      if (bufPtr == ffi.nullptr || bufLen == 0) return null;
      try {
        return utf8.decode(bufPtr.asTypedList(bufLen));
      } finally {
        _freeBuffer(bufPtr, bufLen);
      }
    } finally {
      _freeBuffer(outPtrCell.cast<ffi.Uint8>(), outPtrCellBytes);
      _freeBuffer(outLenCell.cast<ffi.Uint8>(), outLenCellBytes);
    }
  }

  int setInputFocused(int windowId, int pageId, int nodeId) =>
      _pageSetInputFocused(windowId, pageId, nodeId);

  int setInputValue(int windowId, int pageId, int nodeId, String value) {
    final bytes = utf8.encode(value);
    final ptr = _copyToNative(bytes);
    try {
      return _pageSetInputValue(windowId, pageId, nodeId, ptr, bytes.length);
    } finally {
      _freeBuffer(ptr, bytes.length);
    }
  }

  int beginFrame(int windowId, int timestampUs) => _beginFrame(windowId, timestampUs);

  List<SkylineLayoutRect> calculateLayout({
    required int windowId,
    required int pageId,
    required int rootNodeId,
    required double availWidth,
    required double availHeight,
    int maxNodes = 2048,
  }) {
    final rectSize = ffi.sizeOf<SkylineLayoutRectStruct>();
    final totalBytes = rectSize * maxNodes;
    final rawPtr = _allocZeroed(totalBytes);
    try {
      final rectsPtr = rawPtr.cast<SkylineLayoutRectStruct>();
      final count = _calculateLayout(
        windowId,
        pageId,
        rootNodeId,
        availWidth,
        availHeight,
        rectsPtr,
        maxNodes,
      );
      if (count < 0) {
        throw StateError('tiny_skyline_calculate_layout failed: $count');
      }
      final n = count < maxNodes ? count : maxNodes;
      final out = <SkylineLayoutRect>[];
      for (var i = 0; i < n; i++) {
        final item = (rectsPtr + i).ref;
        out.add(
          SkylineLayoutRect(
            nodeId: item.nodeId,
            left: item.left,
            top: item.top,
            width: item.width,
            height: item.height,
          ),
        );
      }
      return out;
    } finally {
      _freeBuffer(rawPtr, totalBytes);
    }
  }

  int dispatchEvent({
    required int windowId,
    required int pageId,
    required int nodeId,
    required int eventKind,
    Uint8List? payload,
  }) {
    final bytes = payload ?? Uint8List(0);
    final ptr = _copyToNative(bytes);
    try {
      return _dispatchEvent(windowId, pageId, nodeId, eventKind, ptr, bytes.length);
    } finally {
      _freeBuffer(ptr, bytes.length);
    }
  }

  int mountSliverChild(int windowId, int pageId, int containerId, int index) =>
      _mountSliverChild(windowId, pageId, containerId, index);

  int unmountSliverChild(int windowId, int pageId, int containerId, int index) =>
      _unmountSliverChild(windowId, pageId, containerId, index);

  ffi.Pointer<ffi.Uint8> _copyToNative(List<int> bytes) {
    if (bytes.isEmpty) return ffi.nullptr;
    final ptr = _allocZeroed(bytes.length);
    ptr.asTypedList(bytes.length).setAll(0, bytes);
    return ptr;
  }
}
