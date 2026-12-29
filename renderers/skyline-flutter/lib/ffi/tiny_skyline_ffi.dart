import 'dart:convert';
import 'dart:ffi' as ffi;
import 'dart:io' show Platform;
import 'dart:typed_data';

import '../protocol/engine_types.dart';
import '../protocol/render_op_decoder.dart';
import 'abi_structs.dart';
import 'native_arena.dart';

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
      _pageApplyOpsBinary = lib
          .lookupFunction<
            ffi.Int32 Function(ffi.Uint32, ffi.Uint32, ffi.Pointer<ffi.Uint8>, ffi.Size),
            int Function(int, int, ffi.Pointer<ffi.Uint8>, int)
          >('tiny_skyline_page_apply_ops_binary'),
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
      _arena = NativeArena(
        allocZeroed: lib.lookupFunction<
          ffi.Pointer<ffi.Uint8> Function(ffi.Size),
          ffi.Pointer<ffi.Uint8> Function(int)
        >('tiny_skyline_alloc_zeroed'),
        freeBuffer: lib.lookupFunction<
          ffi.Void Function(ffi.Pointer<ffi.Uint8>, ffi.Size),
          void Function(ffi.Pointer<ffi.Uint8>, int)
        >('tiny_skyline_free_buffer'),
      );

  factory TinySkylineFfi.openPath(String path) => TinySkylineFfi(ffi.DynamicLibrary.open(path));
  factory TinySkylineFfi.process() => TinySkylineFfi(ffi.DynamicLibrary.process());
  factory TinySkylineFfi.hostDefault() => Platform.isAndroid
      ? TinySkylineFfi.openPath('libtiny_host_core_ffi.so')
      : TinySkylineFfi.process();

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
  final int Function(int, int, ffi.Pointer<ffi.Uint8>, int) _pageApplyOpsBinary;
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
  final NativeArena _arena;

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
    return _arena.withZeroed(ffi.sizeOf<SkylineDartFfiTableStruct>(), (rawPtr) {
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
      return RegisteredDartTable(callables, () {
        _unregisterDartTable(windowId);
      });
    });
  }

  Uint8List compileCssBincode(String path, String source, {bool globalScope = false}) {
    return _arena.withUtf8(path, (pathPtr, pathLen) {
      return _arena.withUtf8(source, (srcPtr, srcLen) {
        final bytes = _arena.readOwnedBytes(
          (outPtr, outLen) => _compileCssBincode(
            pathPtr,
            pathLen,
            srcPtr,
            srcLen,
            globalScope ? 1 : 0,
            outPtr,
            outLen,
          ),
          tinySkylineOk,
        );
        if (bytes == null) {
          throw StateError('tiny_skyline_compile_css_bincode failed');
        }
        return bytes;
      });
    });
  }

  int appendSourceStylesheet({
    required int windowId,
    required int pageId,
    required String path,
    required String content,
    int scopeId = 0,
  }) =>
      _arena.withUtf8(
        path,
        (pathPtr, pathLen) => _arena.withUtf8(
          content,
          (contentPtr, contentLen) => _pageAppendSourceStylesheet(
            windowId,
            pageId,
            pathPtr,
            pathLen,
            contentPtr,
            contentLen,
            scopeId,
          ),
        ),
      );

  int appendBincodeStylesheet({
    required int windowId,
    required int pageId,
    required String path,
    required Uint8List bincode,
    int scopeId = 0,
  }) =>
      _arena.withUtf8(
        path,
        (pathPtr, pathLen) => _arena.withBytes(
          bincode,
          (binPtr, binLen) => _pageAppendBincodeStylesheet(
            windowId,
            pageId,
            pathPtr,
            pathLen,
            binPtr,
            binLen,
            scopeId,
          ),
        ),
      );

  int applyOpsBinary(int windowId, int pageId, Uint8List tsnoBytes) =>
      _arena.withBytes(tsnoBytes, (ptr, len) => _pageApplyOpsBinary(windowId, pageId, ptr, len));

  int enqueueRenderOps(int windowId, int pageId, Uint8List encodedBatch) =>
      _arena.withBytes(encodedBatch, (ptr, len) => _pageEnqueueRenderOps(windowId, pageId, ptr, len));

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
    final bytes = _arena.readOwnedBytes(
      (outPtr, outLen) => _pageScrollNodeTo(
        windowId,
        pageId,
        nodeId,
        scrollLeft,
        scrollTop,
        outPtr,
        outLen,
      ),
      tinySkylineOk,
    );
    if (bytes == null || bytes.isEmpty) return null;
    return utf8.decode(bytes);
  }

  int setInputFocused(int windowId, int pageId, int nodeId) =>
      _pageSetInputFocused(windowId, pageId, nodeId);

  int setInputValue(int windowId, int pageId, int nodeId, String value) =>
      _arena.withUtf8(value, (ptr, len) => _pageSetInputValue(windowId, pageId, nodeId, ptr, len));

  int beginFrame(int windowId, int timestampUs) => _beginFrame(windowId, timestampUs);

  /// Execute Rust `float-pigment-forest` layout and return every computed box rect.
  /// Automatically grows capacity and retries if a page exceeds `maxNodes`.
  List<SkylineLayoutRect> calculateLayout({
    required int windowId,
    required int pageId,
    required int rootNodeId,
    required double availWidth,
    required double availHeight,
    int maxNodes = 2048,
  }) {
    final rectSize = ffi.sizeOf<SkylineLayoutRectStruct>();

    (int totalCount, List<SkylineLayoutRect> rects) runPass(int capacity) {
      return _arena.withZeroed(rectSize * capacity, (rawPtr) {
        final rectsPtr = rawPtr.cast<SkylineLayoutRectStruct>();
        final count = _calculateLayout(
          windowId,
          pageId,
          rootNodeId,
          availWidth,
          availHeight,
          rectsPtr,
          capacity,
        );
        if (count < 0) {
          throw StateError('tiny_skyline_calculate_layout failed: $count');
        }
        if (count > capacity) {
          return (count, const <SkylineLayoutRect>[]);
        }
        final out = <SkylineLayoutRect>[
          for (var i = 0; i < count; i++)
            SkylineLayoutRect(
              nodeId: (rectsPtr + i).ref.nodeId,
              left: (rectsPtr + i).ref.left,
              top: (rectsPtr + i).ref.top,
              width: (rectsPtr + i).ref.width,
              height: (rectsPtr + i).ref.height,
            ),
        ];
        return (count, out);
      });
    }

    final first = runPass(maxNodes);
    if (first.$1 > maxNodes) {
      return runPass(first.$1).$2;
    }
    return first.$2;
  }

  int dispatchEvent({
    required int windowId,
    required int pageId,
    required int nodeId,
    required int eventKind,
    Uint8List? payload,
  }) {
    final bytes = payload ?? Uint8List(0);
    return _arena.withBytes(
      bytes,
      (ptr, len) => _dispatchEvent(windowId, pageId, nodeId, eventKind, ptr, len),
    );
  }

  int mountSliverChild(int windowId, int pageId, int containerId, int index) =>
      _mountSliverChild(windowId, pageId, containerId, index);

  int unmountSliverChild(int windowId, int pageId, int containerId, int index) =>
      _unmountSliverChild(windowId, pageId, containerId, index);
}
