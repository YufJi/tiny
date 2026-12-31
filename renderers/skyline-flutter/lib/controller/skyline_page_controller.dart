import 'package:flutter/foundation.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';

import '../interaction/sliver_virtualizer.dart';
import '../protocol/engine_types.dart';
import '../protocol/render_ops.dart';
import '../rendering/image_cache.dart';
import '../rendering/node_registry.dart';
import '../rendering/render_skyline_box.dart';
import '../rendering/render_skyline_root_box.dart';

typedef SkylinePointerSink = void Function(
  int eventKind,
  int nodeId,
  Offset pagePosition,
  int pointerId, {
  double scale,
  int pointerCount,
  bool doubleTap,
});

typedef SkylineScrollSink = void Function(int nodeId, double scrollLeft, double scrollTop);

typedef SkylineRefresherEventSink = void Function(int nodeId, int eventKind, double dy);

typedef SkylineScrollLifecycleSink = void Function(
  int nodeId,
  int eventKind,
  double scrollLeft,
  double scrollTop, {
  double deltaX,
  double deltaY,
});

/// Narrow surface-owned hook interface attached by `SkylinePageSurface` so
/// `SkylinePageController` stays decoupled from Flutter `TickerProvider` state.
abstract interface class SkylinePageSurfaceDelegate {
  void onScrollPropsUpdated(
    RenderSkylineBox box,
    SetScrollPropsOp? prev,
    SetScrollPropsOp next, {
    required bool programmaticChanged,
    required bool refresherChanged,
  });

  void onSwiperPropsUpdated(
    RenderSkylineBox box,
    SetSwiperPropsOp? prev,
    SetSwiperPropsOp next, {
    required bool currentChanged,
  });

  void onNodeDisposed(int nodeId);

  void onPagePropsUpdated(SetPagePropsOp op);
}

/// Controller owning the persistent [SkylineNodeRegistry], [RenderSkylineRootBox],
/// and [SkylineSliverVirtualizer] for one active Skyline page.
class SkylinePageController extends ChangeNotifier {
  SkylinePageController({
    required SkylineLayoutCalculator calculateLayout,
    SkylineImageCache? imageCache,
    this.onImageMetrics,
    this.onImageError,
    this.onPointerEvent,
    this.queryGestureAxesAt,
    this.onScrollChanged,
    this.onPageScrollChanged,
    this.onPageReachBottom,
    this.onPagePullDownRefresh,
    this.onPageScrollDone,
    this.onInputChanged,
    this.onInputConfirmed,
    this.onInputFocusChanged,
    this.onSliverMount,
    this.onSliverUnmount,
    this.onSwiperChanged,
    this.onSheetSizeChanged,
    this.onRefresherTriggered,
    this.onRefresherEvent,
    this.onScrollLifecycleEvent,
    this.onSnapshotReady,
  }) : imageCache = imageCache ?? SkylineImageCache() {
    virtualizer = SkylineSliverVirtualizer(
      onMountChild: (int containerId, int index) => onSliverMount?.call(containerId, index),
      onUnmountChild: (int containerId, int index) => onSliverUnmount?.call(containerId, index),
    );
    registry = SkylineNodeRegistry(
      imageCache: this.imageCache,
      onImageMetrics: onImageMetrics,
      onImageError: onImageError,
      onRootChanged: (int? rootId, RenderSkylineBox? box) {
        rootRenderBox.setRoot(rootId, box);
      },
      onInspectorHighlightChanged: (_) => notifyListeners(),
      onLayoutDirty: () => rootRenderBox.markNeedsLayout(),
      onListBuilderUpdated: (int containerId, SetListBuilderPropsOp props) {
        final box = registry[containerId];
        final double vpH =
            (box != null && box.hasSize && box.size.height > 0) ? box.size.height : 667.0;
        virtualizer.updateViewport(
          containerId: containerId,
          props: props,
          scrollOffset: box?.scrollTop ?? 0.0,
          viewportExtent: vpH,
        );
      },
      onScrollPropsUpdated: (
        RenderSkylineBox box,
        SetScrollPropsOp? prev,
        SetScrollPropsOp next, {
        required bool programmaticChanged,
        required bool refresherChanged,
      }) {
        final delegate = _surfaceDelegate;
        if (delegate != null) {
          delegate.onScrollPropsUpdated(
            box,
            prev,
            next,
            programmaticChanged: programmaticChanged,
            refresherChanged: refresherChanged,
          );
        } else if (programmaticChanged) {
          box.setScrollOffset(next.scrollLeft, next.scrollTop);
        }
      },
      onSwiperPropsUpdated: (
        RenderSkylineBox box,
        SetSwiperPropsOp? prev,
        SetSwiperPropsOp next, {
        required bool currentChanged,
      }) {
        final delegate = _surfaceDelegate;
        if (delegate != null) {
          delegate.onSwiperPropsUpdated(box, prev, next, currentChanged: currentChanged);
        } else if (currentChanged && box.swiperState != null) {
          box.swiperState!.currentIndex = next.current;
        }
      },
      onInputFocusRequested: (int nodeId, bool focused) {
        if (focused) {
          focusInput(nodeId);
        } else if (_focusedInputNodeId == nodeId) {
          focusInput(null);
        }
      },
      onInputPropsUpdated: (int nodeId, SetInputPropsOp next) {
        if (_focusedInputNodeId == nodeId) {
          notifyListeners();
        }
      },
      onNodeDisposed: (int nodeId) {
        _surfaceDelegate?.onNodeDisposed(nodeId);
      },
      onTakeSnapshot: (int nodeId, int requestId, RenderSkylineBox box) {
        box.captureSnapshotPng().then((Uint8List? png) {
          if (png != null && !_disposed) {
            onSnapshotReady?.call(nodeId, requestId, png);
          }
        });
      },
      onPagePropsUpdated: (SetPagePropsOp op) {
        rootRenderBox.applyPageVisualProps(
          backgroundColor: Color.fromARGB(
            op.backgroundColor.a,
            op.backgroundColor.r,
            op.backgroundColor.g,
            op.backgroundColor.b,
          ),
          backgroundColorTop: Color.fromARGB(
            op.backgroundColorTop.a,
            op.backgroundColorTop.r,
            op.backgroundColorTop.g,
            op.backgroundColorTop.b,
          ),
          backgroundColorBottom: Color.fromARGB(
            op.backgroundColorBottom.a,
            op.backgroundColorBottom.r,
            op.backgroundColorBottom.g,
            op.backgroundColorBottom.b,
          ),
          backgroundTextLight: op.backgroundTextStyle == 1,
          disableScroll: op.disableScroll,
          enablePullDownRefresh: op.enablePullDownRefresh,
          onReachBottomDistance: op.onReachBottomDistance,
        );
        final delegate = _surfaceDelegate;
        if (delegate != null) {
          delegate.onPagePropsUpdated(op);
        } else if (op.scrollToSeq != 0) {
          rootRenderBox.setPageScrollTop(op.scrollToTop);
          onPageScrollChanged?.call(rootRenderBox.pageScrollTop);
          onPageScrollDone?.call(rootRenderBox.pageScrollTop);
        }
      },
    );
    rootRenderBox = RenderSkylineRootBox(
      lookupNode: (int id) => registry[id],
      calculateLayout: calculateLayout,
      onLayoutUpdated: _scheduleOverlayRefresh,
    );
  }

  final SkylineImageCache imageCache;
  late final SkylineNodeRegistry registry;
  late final RenderSkylineRootBox rootRenderBox;
  late final SkylineSliverVirtualizer virtualizer;

  final void Function(int nodeId, double natW, double natH)? onImageMetrics;
  final void Function(int nodeId, String errMsg)? onImageError;
  final SkylinePointerSink? onPointerEvent;
  final int Function(Offset localPosition)? queryGestureAxesAt;
  final SkylineScrollSink? onScrollChanged;
  final void Function(double scrollTop)? onPageScrollChanged;
  final void Function(double scrollTop, double scrollHeight)? onPageReachBottom;
  final void Function(double dy)? onPagePullDownRefresh;
  final void Function(double scrollTop)? onPageScrollDone;
  final void Function(int nodeId, String value)? onInputChanged;
  final void Function(int nodeId, String value)? onInputConfirmed;
  final void Function(int? prevNodeId, int? nextNodeId, String prevValue, String nextValue)?
      onInputFocusChanged;
  final void Function(int containerId, int index)? onSliverMount;
  final void Function(int containerId, int index)? onSliverUnmount;
  final void Function(int nodeId, int currentIndex, String source)? onSwiperChanged;
  final void Function(int nodeId, double sizeFraction)? onSheetSizeChanged;
  final void Function(int nodeId)? onRefresherTriggered;
  final SkylineRefresherEventSink? onRefresherEvent;
  final SkylineScrollLifecycleSink? onScrollLifecycleEvent;
  final void Function(int nodeId, int requestId, Uint8List pngBytes)? onSnapshotReady;

  SkylinePageSurfaceDelegate? _surfaceDelegate;
  int? _focusedInputNodeId;
  bool _overlayRefreshScheduled = false;
  bool _disposed = false;

  int? get focusedInputNodeId => _focusedInputNodeId;
  bool get isDisposed => _disposed;

  void attachSurfaceDelegate(SkylinePageSurfaceDelegate delegate) {
    _surfaceDelegate = delegate;
  }

  void detachSurfaceDelegate(SkylinePageSurfaceDelegate delegate) {
    if (identical(_surfaceDelegate, delegate)) {
      _surfaceDelegate = null;
    }
  }

  void applyOps(List<RenderOp> ops) {
    registry.applyOps(ops);
  }

  SkylineTextMeasureMetrics measureText(int nodeId, double? maxWidth, double? maxHeight) =>
      registry.measureText(nodeId, maxWidth, maxHeight);

  void focusInput(int? nodeId) {
    if (_focusedInputNodeId == nodeId) return;
    final int? prevId = _focusedInputNodeId;
    final String prevVal = prevId != null ? (registry[prevId]?.inputProps?.value ?? '') : '';
    final String nextVal = nodeId != null ? (registry[nodeId]?.inputProps?.value ?? '') : '';
    _focusedInputNodeId = nodeId;
    onInputFocusChanged?.call(prevId, nodeId, prevVal, nextVal);
    notifyListeners();
  }

  Rect? rectOfNodeInRoot(int nodeId) {
    final box = registry[nodeId];
    if (box == null || !box.attached || !box.hasSize) return null;
    try {
      final topLeft = box.getTransformTo(rootRenderBox).getTranslation();
      return Rect.fromLTWH(topLeft.x, topLeft.y, box.size.width, box.size.height);
    } catch (_) {
      return null;
    }
  }

  void _scheduleOverlayRefresh() {
    if (_overlayRefreshScheduled) return;
    if (_focusedInputNodeId == null && registry.highlightedNodeId == null) return;
    _overlayRefreshScheduled = true;
    SchedulerBinding.instance.addPostFrameCallback((_) {
      _overlayRefreshScheduled = false;
      if (!_disposed) notifyListeners();
    });
  }

  @override
  void dispose() {
    if (_disposed) return;
    _disposed = true;
    _surfaceDelegate = null;
    virtualizer.dispose();
    registry.dispose();
    imageCache.dispose();
    super.dispose();
  }
}
