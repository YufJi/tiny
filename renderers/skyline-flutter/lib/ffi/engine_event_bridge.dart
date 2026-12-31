import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' show Offset;

import '../controller/skyline_page_controller.dart';
import '../protocol/engine_types.dart';
import '../protocol/render_op_types.dart';
import '../rendering/image_cache.dart';
import 'tiny_skyline_ffi.dart';

/// Bridges a [SkylinePageController]'s UI callbacks to `TinySkylineFfi` with
/// centralized JSON event encoding.
class SkylineEngineEventBridge {
  SkylineEngineEventBridge({
    required this.ffiProvider,
    required this.windowIdProvider,
    this.appRootPath,
    this.appId,
  });

  final TinySkylineFfi? Function() ffiProvider;
  final int Function() windowIdProvider;
  final String? appRootPath;
  final String? appId;
  final Map<int, int> _lastScrollEventDispatchMs = <int, int>{};
  final Map<int, String> _pendingScrollEventPayload = <int, String>{};

  static const int _scrollEventThrottleMs = 32;

  void _flushPendingScrollEvent(int pageId, int nodeId) {
    final pending = _pendingScrollEventPayload.remove(nodeId);
    if (pending == null) return;
    final ffi = ffiProvider();
    final windowId = windowIdProvider();
    if (ffi == null || windowId <= 0) return;
    _lastScrollEventDispatchMs[nodeId] = DateTime.now().millisecondsSinceEpoch;
    ffi.dispatchEvent(
      windowId: windowId,
      pageId: pageId,
      nodeId: nodeId,
      eventKind: tinySkylineEvtScroll,
      payload: Uint8List.fromList(utf8.encode(pending)),
    );
  }

  void _dispatchJson(int pageId, int nodeId, int eventKind, Object body) {
    final ffi = ffiProvider();
    final windowId = windowIdProvider();
    if (ffi == null || windowId <= 0) return;
    ffi.dispatchEvent(
      windowId: windowId,
      pageId: pageId,
      nodeId: nodeId,
      eventKind: eventKind,
      payload: Uint8List.fromList(utf8.encode(jsonEncode(body))),
    );
  }

  SkylinePageController createPageController(int pageId) {
    return SkylinePageController(
      imageCache: SkylineImageCache(appRootPath: appRootPath, appId: appId),
      calculateLayout: (int rootId, double availW, double availH) {
        final ffi = ffiProvider();
        final windowId = windowIdProvider();
        if (ffi == null || windowId <= 0) return const <SkylineLayoutRect>[];
        return ffi.calculateLayout(
          windowId: windowId,
          pageId: pageId,
          rootNodeId: rootId,
          availWidth: availW,
          availHeight: availH,
        );
      },
      onImageMetrics: (int nodeId, double natW, double natH) {
        final ffi = ffiProvider();
        final windowId = windowIdProvider();
        if (ffi == null || windowId <= 0) return;
        ffi.setImageMetrics(
          windowId: windowId,
          pageId: pageId,
          nodeId: nodeId,
          naturalWidth: natW,
          naturalHeight: natH,
        );
        _dispatchJson(pageId, nodeId, tinySkylineEvtImageLoad, <String, num>{
          'width': natW,
          'height': natH,
        });
      },
      onImageError: (int nodeId, String errMsg) {
        _dispatchJson(pageId, nodeId, tinySkylineEvtImageError, <String, String>{
          'errMsg': errMsg,
        });
      },
      onPointerEvent: (
        int kind,
        int nodeId,
        Offset pos,
        int pointerId, {
        double scale = 1.0,
        int pointerCount = 1,
        bool doubleTap = false,
      }) {
        _dispatchJson(pageId, nodeId, kind, <String, Object>{
          'x': pos.dx,
          'y': pos.dy,
          'id': pointerId,
          'scale': scale,
          'pointers': pointerCount,
          if (doubleTap) 'doubleTap': true,
        });
      },
      queryGestureAxesAt: (Offset localPos) {
        final ffi = ffiProvider();
        final windowId = windowIdProvider();
        if (ffi == null || windowId <= 0) return 0;
        return ffi.gestureAxesAt(windowId, pageId, localPos.dx, localPos.dy);
      },
      onPageScrollChanged: (double scrollTop) {
        final ffi = ffiProvider();
        final windowId = windowIdProvider();
        if (ffi == null || windowId <= 0) return;
        ffi.setPageScrollTop(windowId, pageId, scrollTop);
        _dispatchJson(pageId, invalidNodeId, tinySkylineEvtPageScroll, <String, num>{
          'scrollTop': scrollTop,
          'scrollLeft': 0.0,
        });
      },
      onPageReachBottom: (double scrollTop, double scrollHeight) {
        _dispatchJson(pageId, invalidNodeId, tinySkylineEvtPageReachBottom, <String, num>{
          'scrollTop': scrollTop,
          'scrollHeight': scrollHeight,
        });
      },
      onPagePullDownRefresh: (double dy) {
        _dispatchJson(pageId, invalidNodeId, tinySkylineEvtPagePullDownRefresh, <String, num>{
          'dy': dy,
        });
      },
      onPageScrollDone: (double scrollTop) {
        _dispatchJson(pageId, invalidNodeId, tinySkylineEvtPageScrollDone, <String, num>{
          'scrollTop': scrollTop,
        });
      },
      onScrollChanged: (int nodeId, double left, double top) {
        final ffi = ffiProvider();
        final windowId = windowIdProvider();
        if (ffi == null || windowId <= 0) return;
        final raw = ffi.scrollNodeTo(
          windowId: windowId,
          pageId: pageId,
          nodeId: nodeId,
          scrollLeft: left,
          scrollTop: top,
        );
        if (raw != null && raw != 'null') {
          final int nowMs = DateTime.now().millisecondsSinceEpoch;
          final bool boundary =
              raw.contains('"hitUpper":true') || raw.contains('"hitLower":true');
          final int lastMs = _lastScrollEventDispatchMs[nodeId] ?? -1000;
          if (boundary || (nowMs - lastMs) >= _scrollEventThrottleMs) {
            _pendingScrollEventPayload.remove(nodeId);
            _lastScrollEventDispatchMs[nodeId] = nowMs;
            ffi.dispatchEvent(
              windowId: windowId,
              pageId: pageId,
              nodeId: nodeId,
              eventKind: tinySkylineEvtScroll,
              payload: Uint8List.fromList(utf8.encode(raw)),
            );
          } else {
            _pendingScrollEventPayload[nodeId] = raw;
          }
        }
      },
      onInputChanged: (int nodeId, String value) {
        final ffi = ffiProvider();
        final windowId = windowIdProvider();
        if (ffi == null || windowId <= 0) return;
        ffi.setInputValue(windowId, pageId, nodeId, value);
        _dispatchJson(pageId, nodeId, tinySkylineEvtInputChange, <String, String>{
          'value': value,
        });
      },
      onInputConfirmed: (int nodeId, String value) {
        _dispatchJson(pageId, nodeId, tinySkylineEvtInputConfirm, <String, String>{
          'value': value,
        });
      },
      onInputFocusChanged: (int? prevNodeId, int? nextNodeId, String prevValue, String nextValue) {
        final ffi = ffiProvider();
        final windowId = windowIdProvider();
        if (ffi == null || windowId <= 0) return;
        ffi.setInputFocused(windowId, pageId, nextNodeId ?? invalidNodeId);
        if (prevNodeId != null) {
          _dispatchJson(pageId, prevNodeId, tinySkylineEvtInputBlur, <String, String>{
            'value': prevValue,
          });
        }
        if (nextNodeId != null) {
          _dispatchJson(pageId, nextNodeId, tinySkylineEvtInputFocus, <String, String>{
            'value': nextValue,
          });
        }
      },
      onSliverMount: (int containerId, int index) {
        final ffi = ffiProvider();
        final windowId = windowIdProvider();
        if (ffi == null || windowId <= 0) return;
        ffi.mountSliverChild(windowId, pageId, containerId, index);
      },
      onSliverUnmount: (int containerId, int index) {
        final ffi = ffiProvider();
        final windowId = windowIdProvider();
        if (ffi == null || windowId <= 0) return;
        ffi.unmountSliverChild(windowId, pageId, containerId, index);
      },
      onSwiperChanged: (int nodeId, int current, String source) {
        _dispatchJson(pageId, nodeId, tinySkylineEvtSwiperChange, <String, Object>{
          'current': current,
          'source': source,
        });
      },
      onSheetSizeChanged: (int nodeId, double size) {
        _dispatchJson(pageId, nodeId, tinySkylineEvtSheetSizeChange, <String, double>{
          'size': size,
        });
      },
      onRefresherEvent: (int nodeId, int eventKind, double dy) {
        _dispatchJson(pageId, nodeId, eventKind, <String, double>{'dy': dy});
      },
      onScrollLifecycleEvent: (
        int nodeId,
        int eventKind,
        double scrollLeft,
        double scrollTop, {
        double deltaX = 0.0,
        double deltaY = 0.0,
      }) {
        if (eventKind == tinySkylineEvtDragEnd || eventKind == tinySkylineEvtScrollEnd) {
          _flushPendingScrollEvent(pageId, nodeId);
        }
        _dispatchJson(pageId, nodeId, eventKind, <String, double>{
          'scrollLeft': scrollLeft,
          'scrollTop': scrollTop,
          if (eventKind == tinySkylineEvtDragging) 'deltaX': deltaX,
          if (eventKind == tinySkylineEvtDragging) 'deltaY': deltaY,
        });
      },
      onSnapshotReady: (int nodeId, int requestId, Uint8List pngBytes) {
        _dispatchJson(pageId, nodeId, tinySkylineEvtSnapshotReady, <String, Object>{
          'requestId': requestId,
          'pngBase64': base64Encode(pngBytes),
        });
      },
    );
  }
}
