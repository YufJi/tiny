import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/physics.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import 'core/ffi_bindings.dart';
import 'core/node_registry.dart';
import 'core/render_op.dart';
import 'gestures/gesture_arena_bridge.dart';
import 'input/skyline_input.dart';
import 'inspector/dom_highlighter.dart';
import 'rendering/render_skyline_box.dart';
import 'rendering/render_skyline_image.dart';
import 'routing/skyline_page_stack.dart';
import 'slivers/skyline_scroll_physics.dart';
import 'slivers/skyline_slivers.dart';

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

typedef SkylineScrollPropsUpdateHook = void Function(
  RenderSkylineBox box,
  SetScrollPropsOp? prev,
  SetScrollPropsOp next, {
  required bool programmaticChanged,
  required bool refresherChanged,
});

typedef SkylineSwiperPropsUpdateHook = void Function(
  RenderSkylineBox box,
  SetSwiperPropsOp? prev,
  SetSwiperPropsOp next, {
  required bool currentChanged,
});

/// Controller owning the persistent [SkylineNodeRegistry] and [RenderSkylineRootBox]
/// for one active Skyline page.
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
        final hook = onSurfaceScrollPropsUpdated;
        if (hook != null) {
          hook(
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
        final hook = onSurfaceSwiperPropsUpdated;
        if (hook != null) {
          hook(box, prev, next, currentChanged: currentChanged);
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
        onSurfaceNodeDisposed?.call(nodeId);
      },
      onTakeSnapshot: (int nodeId, int requestId, RenderSkylineBox box) {
        box.captureSnapshotPng().then((Uint8List? png) {
          if (png != null && !_disposed) {
            onSnapshotReady?.call(nodeId, requestId, png);
          }
        });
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
  final void Function(int nodeId, String value)? onInputChanged;
  final void Function(int nodeId, String value)? onInputConfirmed;
  final void Function(int? nodeId)? onInputFocusChanged;
  final void Function(int containerId, int index)? onSliverMount;
  final void Function(int containerId, int index)? onSliverUnmount;
  final void Function(int nodeId, int currentIndex, String source)? onSwiperChanged;
  final void Function(int nodeId, double sizeFraction)? onSheetSizeChanged;
  final void Function(int nodeId)? onRefresherTriggered;
  final SkylineRefresherEventSink? onRefresherEvent;
  final SkylineScrollLifecycleSink? onScrollLifecycleEvent;
  final void Function(int nodeId, int requestId, Uint8List pngBytes)? onSnapshotReady;
  SkylineScrollPropsUpdateHook? onSurfaceScrollPropsUpdated;
  SkylineSwiperPropsUpdateHook? onSurfaceSwiperPropsUpdated;
  void Function(int nodeId)? onSurfaceNodeDisposed;

  int? _focusedInputNodeId;
  bool _overlayRefreshScheduled = false;

  int? get focusedInputNodeId => _focusedInputNodeId;

  void applyOps(List<RenderOp> ops) {
    registry.applyOps(ops);
  }

  SkylineTextMeasureMetrics measureText(int nodeId, double? maxWidth, double? maxHeight) =>
      registry.measureText(nodeId, maxWidth, maxHeight);

  void focusInput(int? nodeId) {
    if (_focusedInputNodeId == nodeId) return;
    _focusedInputNodeId = nodeId;
    onInputFocusChanged?.call(nodeId);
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

  bool _disposed = false;

  @override
  void dispose() {
    _disposed = true;
    virtualizer.dispose();
    registry.dispose();
    imageCache.dispose();
    super.dispose();
  }
}

/// Hosts one [SkylinePageController]'s persistent [RenderSkylineRootBox], native
/// pointer/scroll physics, [SkylineInputOverlay], and [DomHighLighterOverlay].
class SkylinePageSurface extends StatefulWidget {
  const SkylinePageSurface({
    super.key,
    required this.controller,
    this.canEdgeSwipeBack = false,
  });

  final SkylinePageController controller;
  final bool canEdgeSwipeBack;

  @override
  State<SkylinePageSurface> createState() => _SkylinePageSurfaceState();
}

class _SkylinePageSurfaceState extends State<SkylinePageSurface>
    with TickerProviderStateMixin {
  final SkylineGestureArbitrator _arena = SkylineGestureArbitrator();
  late final SkylineScrollFlingController _flingController;
  late final SkylineScrollFlingController _refresherAnimController;
  late final Ticker _refresherBlinkTicker;
  late final Ticker _swiperAnimTicker;
  Duration _swiperLastElapsed = Duration.zero;
  final Map<RenderSkylineBox, _SwiperDragAnim> _swiperAnims =
      <RenderSkylineBox, _SwiperDragAnim>{};
  final Map<int, Timer> _swiperAutoplayTimers = <int, Timer>{};

  RenderSkylineBox? _activeScrollBox;
  RenderSkylineBox? _engagedScrollBox;
  Axis? _engagedScrollAxis;
  bool _dragStartedEmitted = false;
  final Set<int> _scrollActiveNodeIds = <int>{};
  final Map<int, Timer> _scrollEndTimers = <int, Timer>{};
  final Map<int, Timer> _scrollbarFadeTimers = <int, Timer>{};

  RenderSkylineBox? _flingTargetBox;
  Axis _flingAxis = Axis.vertical;
  bool _flingPageRoot = false;
  bool _activePageScroll = false;

  RenderSkylineBox? _refresherAnimBox;
  bool _refresherAnimEmitPulling = false;
  VoidCallback? _refresherAnimOnComplete;
  final Set<RenderSkylineBox> _refreshingBoxes = <RenderSkylineBox>{};

  RenderSkylineBox? _activeSwiperBox;
  RenderSkylineBox? _activeSheetBox;
  int _activeGestureAxes = 0;
  int _lastPointerMoveDispatchMs = 0;
  double _lastSyncedPageScrollTop = -1.0;
  double? _pendingPageScrollTop;
  bool _pageScrollFlushScheduled = false;
  final Map<int, ({double left, double top})> _pendingScrollSyncs =
      <int, ({double left, double top})>{};
  bool _scrollSyncFlushScheduled = false;

  void _syncPageScrollToEngine(double scrollTop, {bool force = false}) {
    if (force) {
      _pendingPageScrollTop = null;
      if ((scrollTop - _lastSyncedPageScrollTop).abs() < 0.05) return;
      _lastSyncedPageScrollTop = scrollTop;
      widget.controller.onPageScrollChanged?.call(scrollTop);
      return;
    }
    _pendingPageScrollTop = scrollTop;
    if (_pageScrollFlushScheduled) return;
    _pageScrollFlushScheduled = true;
    SchedulerBinding.instance.addPostFrameCallback((_) {
      _pageScrollFlushScheduled = false;
      final double? pending = _pendingPageScrollTop;
      _pendingPageScrollTop = null;
      if (!mounted || pending == null) return;
      if ((pending - _lastSyncedPageScrollTop).abs() < 0.5) return;
      _lastSyncedPageScrollTop = pending;
      widget.controller.onPageScrollChanged?.call(pending);
    });
  }

  void _syncScrollViewToEngine(
    RenderSkylineBox sv,
    double left,
    double top, {
    bool force = false,
  }) {
    if (force) {
      _pendingScrollSyncs.remove(sv.nodeId);
      widget.controller.onScrollChanged?.call(sv.nodeId, left, top);
      return;
    }
    _pendingScrollSyncs[sv.nodeId] = (left: left, top: top);
    if (_scrollSyncFlushScheduled) return;
    _scrollSyncFlushScheduled = true;
    SchedulerBinding.instance.addPostFrameCallback((_) {
      _scrollSyncFlushScheduled = false;
      if (!mounted || _pendingScrollSyncs.isEmpty) return;
      final batch = Map<int, ({double left, double top})>.from(_pendingScrollSyncs);
      _pendingScrollSyncs.clear();
      for (final entry in batch.entries) {
        widget.controller.onScrollChanged?.call(entry.key, entry.value.left, entry.value.top);
      }
    });
  }

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onControllerChanged);
    widget.controller.onSurfaceScrollPropsUpdated = _handleScrollPropsUpdated;
    widget.controller.onSurfaceSwiperPropsUpdated = _handleSwiperPropsUpdated;
    widget.controller.onSurfaceNodeDisposed = _handleNodeDisposed;
    _flingController = SkylineScrollFlingController(
      vsync: this,
      onStep: _onFlingStep,
      onDone: _onFlingDone,
    );
    _refresherAnimController = SkylineScrollFlingController(
      vsync: this,
      onStep: _onRefresherAnimStep,
      onDone: _onRefresherAnimDone,
    );
    _refresherBlinkTicker = createTicker(_onRefresherBlinkTick);
    _swiperAnimTicker = createTicker(_onSwiperAnimTick);
  }

  @override
  void didUpdateWidget(covariant SkylinePageSurface oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_onControllerChanged);
      if (oldWidget.controller.onSurfaceScrollPropsUpdated == _handleScrollPropsUpdated) {
        oldWidget.controller.onSurfaceScrollPropsUpdated = null;
      }
      if (oldWidget.controller.onSurfaceSwiperPropsUpdated == _handleSwiperPropsUpdated) {
        oldWidget.controller.onSurfaceSwiperPropsUpdated = null;
      }
      if (oldWidget.controller.onSurfaceNodeDisposed == _handleNodeDisposed) {
        oldWidget.controller.onSurfaceNodeDisposed = null;
      }
      widget.controller.addListener(_onControllerChanged);
      widget.controller.onSurfaceScrollPropsUpdated = _handleScrollPropsUpdated;
      widget.controller.onSurfaceSwiperPropsUpdated = _handleSwiperPropsUpdated;
      widget.controller.onSurfaceNodeDisposed = _handleNodeDisposed;
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerChanged);
    if (widget.controller.onSurfaceScrollPropsUpdated == _handleScrollPropsUpdated) {
      widget.controller.onSurfaceScrollPropsUpdated = null;
    }
    if (widget.controller.onSurfaceSwiperPropsUpdated == _handleSwiperPropsUpdated) {
      widget.controller.onSurfaceSwiperPropsUpdated = null;
    }
    if (widget.controller.onSurfaceNodeDisposed == _handleNodeDisposed) {
      widget.controller.onSurfaceNodeDisposed = null;
    }
    for (final timer in _scrollEndTimers.values) {
      timer.cancel();
    }
    _scrollEndTimers.clear();
    for (final timer in _scrollbarFadeTimers.values) {
      timer.cancel();
    }
    _scrollbarFadeTimers.clear();
    for (final timer in _swiperAutoplayTimers.values) {
      timer.cancel();
    }
    _swiperAutoplayTimers.clear();
    _swiperAnims.clear();
    _refreshingBoxes.clear();
    _swiperAnimTicker.dispose();
    _refresherBlinkTicker.dispose();
    _refresherAnimController.dispose();
    _flingController.dispose();
    super.dispose();
  }

  void _handleNodeDisposed(int nodeId) {
    _swiperAutoplayTimers.remove(nodeId)?.cancel();
    _swiperAnims.removeWhere((box, _) => box.nodeId == nodeId || box.isDisposed);
  }

  void _onSwiperAnimTick(Duration elapsed) {
    final double dt = _swiperLastElapsed == Duration.zero
        ? 0.016
        : ((elapsed - _swiperLastElapsed).inMicroseconds / Duration.microsecondsPerSecond)
            .clamp(0.0, 0.05);
    _swiperLastElapsed = elapsed;
    final done = <RenderSkylineBox>[];
    for (final entry in _swiperAnims.entries) {
      final box = entry.key;
      final anim = entry.value;
      if (box.isDisposed || box.swiperState == null) {
        done.add(box);
        continue;
      }
      anim.elapsedSec += dt;
      final double t = anim.durationSec <= 0.001
          ? 1.0
          : (anim.elapsedSec / anim.durationSec).clamp(0.0, 1.0);
      final double eased = 1.0 - math.pow(1.0 - t, 3);
      box.swiperState!.dragOffset = anim.fromOffset * (1.0 - eased);
      box.markNeedsPaint();
      if (t >= 1.0) {
        box.swiperState!.dragOffset = 0.0;
        done.add(box);
      }
    }
    for (final b in done) {
      _swiperAnims.remove(b);
    }
    if (_swiperAnims.isEmpty) {
      _swiperAnimTicker.stop();
      _swiperLastElapsed = Duration.zero;
    }
  }

  void _startSwiperEaseToZero(RenderSkylineBox sw, double fromOffset, int durationMs) {
    if (sw.isDisposed || sw.swiperState == null) return;
    if (fromOffset.abs() < 0.5 || durationMs <= 0) {
      sw.swiperState!.dragOffset = 0.0;
      _swiperAnims.remove(sw);
      sw.markNeedsPaint();
      return;
    }
    _swiperAnims[sw] = _SwiperDragAnim(
      fromOffset: fromOffset,
      durationSec: (durationMs / 1000.0).clamp(0.08, 1.5),
    );
    if (!_swiperAnimTicker.isActive) {
      _swiperLastElapsed = Duration.zero;
      _swiperAnimTicker.start();
    }
  }

  void _handleSwiperPropsUpdated(
    RenderSkylineBox box,
    SetSwiperPropsOp? prev,
    SetSwiperPropsOp next, {
    required bool currentChanged,
  }) {
    if (box.isDisposed || box.swiperState == null) return;
    final st = box.swiperState!;
    if (currentChanged && _activeSwiperBox != box) {
      final double mainSize = next.vertical
          ? (box.size.height > 0 ? box.size.height : 150.0)
          : (box.size.width > 0 ? box.size.width : 375.0);
      final double startOff = st.beginTransitionTo(
        next.current,
        box.childCount,
        mainSize,
      );
      _startSwiperEaseToZero(box, startOff, next.durationMs);
    }
    final bool autoplayChanged =
        prev == null || prev.autoplay != next.autoplay || prev.intervalMs != next.intervalMs;
    if (autoplayChanged) {
      _swiperAutoplayTimers.remove(box.nodeId)?.cancel();
      if (next.autoplay) {
        final int periodMs = math.max(300, next.intervalMs);
        _swiperAutoplayTimers[box.nodeId] = Timer.periodic(
          Duration(milliseconds: periodMs),
          (_) {
            if (!mounted || box.isDisposed || box.swiperState == null) {
              _swiperAutoplayTimers.remove(box.nodeId)?.cancel();
              return;
            }
            if (_activeSwiperBox == box) return;
            final int count = box.childCount;
            if (count <= 1) return;
            final curSt = box.swiperState!;
            final curProps = curSt.props;
            if (!curProps.autoplay) return;
            final int maxIdx = curSt.maxStartIndex(count);
            final int nextIdx = curProps.circular
                ? (curSt.currentIndex + 1) % count
                : (curSt.currentIndex < maxIdx ? curSt.currentIndex + 1 : 0);
            if (nextIdx == curSt.currentIndex) return;
            final double mainSize = curProps.vertical
                ? (box.size.height > 0 ? box.size.height : 150.0)
                : (box.size.width > 0 ? box.size.width : 375.0);
            final double startOff = curSt.beginTransitionTo(
              nextIdx,
              count,
              mainSize,
              forceForwardStep: curProps.circular,
            );
            _startSwiperEaseToZero(box, startOff, curProps.durationMs);
            widget.controller.onSwiperChanged?.call(box.nodeId, nextIdx, 'autoplay');
          },
        );
      }
    }
  }

  void _onControllerChanged() {
    if (mounted) setState(() {});
  }

  void _onFlingStep(double pos) {
    if (_flingPageRoot) {
      final rootBox = widget.controller.rootRenderBox;
      if (rootBox.isDisposed) {
        _flingController.stop();
        return;
      }
      if ((pos - rootBox.pageScrollTop).abs() > 0.05) {
        rootBox.setPageScrollTop(pos, clamp: false);
        _syncPageScrollToEngine(pos.clamp(0.0, rootBox.maxPageScrollTop));
      }
      return;
    }
    final sv = _flingTargetBox;
    if (sv == null || sv.isDisposed) {
      _flingController.stop();
      return;
    }
    final sp = sv.scrollProps;
    if (sp == null) return;
    final contentSize = sv.computeScrollContentSize();
    if (_flingAxis == Axis.horizontal) {
      final double maxX = math.max(0.0, contentSize.width - sv.size.width);
      final double nextLeft = sp.bounces ? pos : pos.clamp(0.0, maxX);
      if ((nextLeft - sv.scrollLeft).abs() > 0.05) {
        sv.setScrollOffset(nextLeft, sv.scrollTop);
        _markScrollActivity(sv, nextLeft, sv.scrollTop);
        _syncScrollViewToEngine(
          sv,
          nextLeft.clamp(0.0, maxX),
          sv.scrollTop.clamp(0.0, math.max(0.0, contentSize.height - sv.size.height)),
        );
      }
    } else {
      final double maxY = math.max(0.0, contentSize.height - sv.size.height);
      final double nextTop = sp.bounces ? pos : pos.clamp(0.0, maxY);
      if ((nextTop - sv.scrollTop).abs() > 0.05) {
        sv.setScrollOffset(sv.scrollLeft, nextTop);
        _updateListBuildersForScrollView(sv, nextTop.clamp(0.0, maxY), sp.cacheExtent);
        _markScrollActivity(sv, sv.scrollLeft, nextTop);
        _syncScrollViewToEngine(
          sv,
          sv.scrollLeft.clamp(0.0, math.max(0.0, contentSize.width - sv.size.width)),
          nextTop.clamp(0.0, maxY),
        );
      }
    }
  }

  void _onFlingDone() {
    if (_flingPageRoot) {
      final rootBox = widget.controller.rootRenderBox;
      if (!rootBox.isDisposed) {
        final clamped = rootBox.pageScrollTop.clamp(0.0, rootBox.maxPageScrollTop);
        rootBox.setPageScrollTop(clamped, clamp: true);
        _syncPageScrollToEngine(clamped, force: true);
      }
    } else {
      final sv = _flingTargetBox;
      if (sv != null && !sv.isDisposed) {
        final contentSize = sv.computeScrollContentSize();
        final double maxX = math.max(0.0, contentSize.width - sv.size.width);
        final double maxY = math.max(0.0, contentSize.height - sv.size.height);
        double clampedX = sv.scrollLeft.clamp(0.0, maxX);
        double clampedY = sv.scrollTop.clamp(0.0, maxY);
        final double snap = sv.scrollProps?.snapInterval ?? 0.0;
        if (snap > 1.0) {
          if (_flingAxis == Axis.horizontal) {
            clampedX = ((clampedX / snap).round() * snap).clamp(0.0, maxX);
          } else {
            clampedY = ((clampedY / snap).round() * snap).clamp(0.0, maxY);
          }
        }
        sv.setScrollOffset(clampedX, clampedY);
        _syncScrollViewToEngine(sv, clampedX, clampedY, force: true);
        _finishScrollActivity(sv);
      }
    }
    _flingTargetBox = null;
    _flingPageRoot = false;
  }

  void _onRefresherAnimStep(double pullDist) {
    final sv = _refresherAnimBox;
    if (sv == null || sv.isDisposed) {
      _refresherAnimController.stop();
      return;
    }
    sv.refresherPullDistance = math.max(0.0, pullDist);
    sv.markNeedsPaint();
    if (_refresherAnimEmitPulling) {
      widget.controller.onRefresherEvent?.call(
        sv.nodeId,
        tinySkylineEvtRefresherPulling,
        sv.refresherPullDistance,
      );
    }
  }

  void _onRefresherAnimDone() {
    final cb = _refresherAnimOnComplete;
    _refresherAnimOnComplete = null;
    _refresherAnimEmitPulling = false;
    cb?.call();
  }

  void _onRefresherBlinkTick(Duration elapsed) {
    _refreshingBoxes.removeWhere(
      (b) => b.isDisposed || b.refresherState != SkylineRefresherState.refreshing,
    );
    if (_refreshingBoxes.isEmpty) {
      _refresherBlinkTicker.stop();
      return;
    }
    final double phase = (elapsed.inMilliseconds % 900) / 900.0;
    for (final b in _refreshingBoxes) {
      b.refresherAnimPhase = phase;
      b.markNeedsPaint();
    }
  }

  void _syncRefresherBlinkTicker() {
    _refreshingBoxes.removeWhere(
      (b) => b.isDisposed || b.refresherState != SkylineRefresherState.refreshing,
    );
    if (_refreshingBoxes.isNotEmpty) {
      if (!_refresherBlinkTicker.isActive) {
        _refresherBlinkTicker.start();
      }
    } else if (_refresherBlinkTicker.isActive) {
      _refresherBlinkTicker.stop();
    }
  }

  void _handleScrollPropsUpdated(
    RenderSkylineBox box,
    SetScrollPropsOp? prev,
    SetScrollPropsOp next, {
    required bool programmaticChanged,
    required bool refresherChanged,
  }) {
    if (box.isDisposed) return;
    if (programmaticChanged) {
      if (next.scrollWithAnimation) {
        final bool moveX = next.scrollX && (next.scrollLeft - box.scrollLeft).abs() > 0.5;
        final bool moveY = next.scrollY && (next.scrollTop - box.scrollTop).abs() > 0.5;
        if (moveY || (!moveX && (next.scrollTop - box.scrollTop).abs() > 0.5)) {
          _flingPageRoot = false;
          _flingTargetBox = box;
          _flingAxis = Axis.vertical;
          _flingController.startEaseTo(
            from: box.scrollTop,
            target: next.scrollTop,
            duration: const Duration(milliseconds: 250),
          );
        } else if (moveX) {
          _flingPageRoot = false;
          _flingTargetBox = box;
          _flingAxis = Axis.horizontal;
          _flingController.startEaseTo(
            from: box.scrollLeft,
            target: next.scrollLeft,
            duration: const Duration(milliseconds: 250),
          );
        } else {
          box.setScrollOffset(next.scrollLeft, next.scrollTop);
        }
      } else {
        box.setScrollOffset(next.scrollLeft, next.scrollTop);
      }
    }
    if (refresherChanged && next.refresherEnabled) {
      if (next.refresherTriggered) {
        _programmaticOpenRefresher(box);
      } else {
        _closeRefresher(box, emitRestore: true);
      }
    }
  }

  double _effectiveRefresherThreshold(SetScrollPropsOp sp) {
    // WeChat 3.17.5 & Tiny WebView (`refresher.ts`) fix the default black/white
    // refresher threshold and resting height to 55px regardless of `refresher-threshold`.
    if (sp.refresherDefaultStyle != RefresherDefaultStyle.none) {
      return 55.0;
    }
    return sp.refresherThreshold > 0 ? sp.refresherThreshold : 55.0;
  }

  void _programmaticOpenRefresher(RenderSkylineBox sv) {
    final sp = sv.scrollProps;
    if (sp == null || !sp.refresherEnabled) return;
    if (sv.refresherState == SkylineRefresherState.refreshing ||
        sv.refresherState == SkylineRefresherState.pulling) {
      return;
    }
    final double threshold = _effectiveRefresherThreshold(sp);
    sv.refresherState = SkylineRefresherState.pulling;
    _refresherAnimBox = sv;
    _refresherAnimEmitPulling = true;
    _refresherAnimOnComplete = () => _enterRefreshing(sv);
    _refresherAnimController.startEaseTo(
      from: sv.refresherPullDistance,
      target: threshold,
      duration: const Duration(milliseconds: 300),
    );
  }

  void _enterRefreshing(RenderSkylineBox sv) {
    final sp = sv.scrollProps;
    if (sv.isDisposed || sp == null) return;
    final double threshold = _effectiveRefresherThreshold(sp);
    final double dy = sv.refresherPullDistance;
    sv.refresherState = SkylineRefresherState.refreshing;
    _refreshingBoxes.add(sv);
    _syncRefresherBlinkTicker();
    widget.controller.onRefresherTriggered?.call(sv.nodeId);
    widget.controller.onRefresherEvent?.call(sv.nodeId, tinySkylineEvtRefresherRefresh, dy);
    _refresherAnimBox = sv;
    _refresherAnimEmitPulling = false;
    _refresherAnimOnComplete = null;
    _refresherAnimController.startEaseTo(
      from: sv.refresherPullDistance,
      target: threshold,
      duration: const Duration(milliseconds: 250),
    );
  }

  void _closeRefresher(RenderSkylineBox sv, {required bool emitRestore}) {
    if (sv.isDisposed) return;
    if (sv.refresherState == SkylineRefresherState.idle ||
        sv.refresherState == SkylineRefresherState.restoring ||
        sv.refresherState == SkylineRefresherState.aborting) {
      return;
    }
    final double dy = sv.refresherPullDistance;
    sv.refresherState = emitRestore
        ? SkylineRefresherState.restoring
        : SkylineRefresherState.aborting;
    _refreshingBoxes.remove(sv);
    _syncRefresherBlinkTicker();
    widget.controller.onRefresherEvent?.call(
      sv.nodeId,
      emitRestore ? tinySkylineEvtRefresherRestore : tinySkylineEvtRefresherAbort,
      dy,
    );
    _refresherAnimBox = sv;
    _refresherAnimEmitPulling = false;
    _refresherAnimOnComplete = () {
      if (!sv.isDisposed) {
        sv.refresherPullDistance = 0.0;
        sv.refresherState = SkylineRefresherState.idle;
        sv.markNeedsPaint();
      }
    };
    _refresherAnimController.startEaseTo(
      from: sv.refresherPullDistance,
      target: 0.0,
      duration: Duration(milliseconds: emitRestore ? 200 : 250),
    );
  }

  void _markScrollActivity(RenderSkylineBox sv, double left, double top) {
    if (sv.isDisposed) return;
    if (!_scrollActiveNodeIds.contains(sv.nodeId)) {
      _scrollActiveNodeIds.add(sv.nodeId);
      widget.controller.onScrollLifecycleEvent?.call(
        sv.nodeId,
        tinySkylineEvtScrollStart,
        left,
        top,
      );
    }
    if (sv.scrollProps?.showScrollbar == true && sv.scrollbarOpacity < 1.0) {
      sv.scrollbarOpacity = 1.0;
      sv.markNeedsPaint();
    }
    _scrollEndTimers[sv.nodeId]?.cancel();
    _scrollEndTimers[sv.nodeId] = Timer(const Duration(milliseconds: 140), () {
      _scrollEndTimers.remove(sv.nodeId);
      if (!sv.isDisposed && _flingTargetBox != sv) {
        _finishScrollActivity(sv);
      }
    });
    _scrollbarFadeTimers[sv.nodeId]?.cancel();
    _scrollbarFadeTimers[sv.nodeId] = Timer(const Duration(milliseconds: 650), () {
      _scrollbarFadeTimers.remove(sv.nodeId);
      if (!sv.isDisposed && !_scrollActiveNodeIds.contains(sv.nodeId)) {
        sv.scrollbarOpacity = 0.0;
        sv.markNeedsPaint();
      }
    });
  }

  void _finishScrollActivity(RenderSkylineBox sv) {
    _scrollEndTimers.remove(sv.nodeId)?.cancel();
    if (_scrollActiveNodeIds.remove(sv.nodeId) && !sv.isDisposed) {
      widget.controller.onScrollLifecycleEvent?.call(
        sv.nodeId,
        tinySkylineEvtScrollEnd,
        sv.scrollLeft,
        sv.scrollTop,
      );
    }
    if (!sv.isDisposed && sv.scrollbarOpacity > 0.0) {
      _scrollbarFadeTimers[sv.nodeId]?.cancel();
      _scrollbarFadeTimers[sv.nodeId] = Timer(const Duration(milliseconds: 450), () {
        _scrollbarFadeTimers.remove(sv.nodeId);
        if (!sv.isDisposed && !_scrollActiveNodeIds.contains(sv.nodeId)) {
          sv.scrollbarOpacity = 0.0;
          sv.markNeedsPaint();
        }
      });
    }
  }

  /// Walk up from `start` to find the innermost `<scroll-view>` supporting `axis`.
  RenderSkylineBox? _findScrollableOnAxis(RenderSkylineBox? start, Axis axis) {
    RenderObject? node = start;
    while (node is RenderSkylineBox) {
      final sp = node.scrollProps;
      if (node.kind == RenderNodeKind.scrollView &&
          sp != null &&
          sp.scrollEnabled &&
          (axis == Axis.horizontal ? sp.scrollX : sp.scrollY)) {
        return node;
      }
      node = node.parent;
    }
    return null;
  }

  RenderSkylineBox? _findAncestorScrollableOnAxis(RenderSkylineBox sv, Axis axis) {
    RenderObject? parent = sv.parent;
    while (parent is RenderSkylineBox) {
      final sp = parent.scrollProps;
      if (parent.kind == RenderNodeKind.scrollView &&
          sp != null &&
          sp.scrollEnabled &&
          (axis == Axis.horizontal ? sp.scrollX : sp.scrollY)) {
        return parent;
      }
      parent = parent.parent;
    }
    return null;
  }

  void _handlePointerDown(PointerDownEvent e) {
    _flingController.stop();
    _flingTargetBox = null;
    _flingPageRoot = false;
    final rootBox = widget.controller.rootRenderBox;
    // Ensure Rust hit-test sees the exact current pageScrollTop before PointerDown.
    _syncPageScrollToEngine(rootBox.pageScrollTop.clamp(0.0, rootBox.maxPageScrollTop), force: true);
    final rootChild = rootBox.rootChild;
    final Offset contentPos = e.localPosition + Offset(0, rootBox.pageScrollTop);
    final hit = rootChild?.hitTestSkylineNode(contentPos);
    _arena.begin(
      e.pointer,
      e.localPosition,
      e.timeStamp.inMilliseconds,
      canEdgeSwipeBack: widget.canEdgeSwipeBack,
    );
    _activeGestureAxes = widget.controller.queryGestureAxesAt?.call(e.localPosition) ?? 0;
    _activeScrollBox = rootChild?.findScrollViewAt(contentPos);
    _engagedScrollBox = null;
    _engagedScrollAxis = null;
    _dragStartedEmitted = false;
    _activeSwiperBox = rootChild?.findSwiperAt(contentPos);
    if (_activeSwiperBox != null) {
      _swiperAnims.remove(_activeSwiperBox);
    }
    _activeSheetBox = rootChild?.findDraggableSheetAt(contentPos);
    final bool gestureOwnsVertical = (_activeGestureAxes & 2) != 0;
    _activePageScroll =
        !gestureOwnsVertical &&
        _findScrollableOnAxis(_activeScrollBox, Axis.vertical) == null &&
        rootBox.maxPageScrollTop > 1.0;
    widget.controller.onPointerEvent?.call(
      tinySkylineEvtPointerDown,
      hit?.nodeId ?? invalidNodeId,
      e.localPosition,
      e.pointer,
      scale: _arena.currentScale,
      pointerCount: _arena.pointerCount,
    );
  }

  void _handlePointerMove(PointerMoveEvent e) {
    if (!_arena.activePointers.containsKey(e.pointer)) return;
    final Offset step = _arena.update(e.pointer, e.localPosition, e.timeStamp.inMilliseconds);

    final sw = _activeSwiperBox;
    final sh = _activeSheetBox;

    final bool swiperMatchesAxis = sw != null &&
        sw.swiperState != null &&
        ((sw.swiperState!.props.vertical && _arena.axisLock == GestureAxisLock.vertical) ||
            (!sw.swiperState!.props.vertical && _arena.axisLock == GestureAxisLock.horizontal));

    bool consumedByNativeScroll = false;

    if (swiperMatchesAxis) {
      final double extent = sw.swiperState!.props.vertical
          ? (sw.size.height > 0 ? sw.size.height : 150.0)
          : (sw.size.width > 0 ? sw.size.width : 375.0);
      sw.swiperState!.applyDragDelta(
        sw.swiperState!.props.vertical ? step.dy : step.dx,
        sw.childCount,
        extent,
      );
      sw.markNeedsPaint();
      consumedByNativeScroll = true;
    } else if (sh != null &&
        sh.sheetState != null &&
        _arena.axisLock == GestureAxisLock.vertical) {
      final vpH = widget.controller.rootRenderBox.hasSize
          ? widget.controller.rootRenderBox.size.height
          : 667.0;
      final nextSize = sh.sheetState!.applyDragDelta(step.dy, vpH);
      widget.controller.onSheetSizeChanged?.call(sh.nodeId, nextSize);
      sh.markNeedsPaint();
      consumedByNativeScroll = true;
    } else if (_arena.axisLock != GestureAxisLock.undecided) {
      final Axis lockedAxis = _arena.axisLock == GestureAxisLock.horizontal
          ? Axis.horizontal
          : Axis.vertical;
      final bool gestureOwnsAxis = lockedAxis == Axis.horizontal
          ? (_activeGestureAxes & 1) != 0
          : (_activeGestureAxes & 2) != 0;
      if (!gestureOwnsAxis) {
        final double axisDelta = lockedAxis == Axis.horizontal ? -step.dx : -step.dy;
        final sv = _engagedScrollBox != null && _engagedScrollAxis == lockedAxis
            ? _engagedScrollBox
            : _findScrollableOnAxis(_activeScrollBox, lockedAxis);

        if (sv != null && sv.scrollProps != null) {
          consumedByNativeScroll = true;
          if (!_dragStartedEmitted) {
            _dragStartedEmitted = true;
            widget.controller.onScrollLifecycleEvent?.call(
              sv.nodeId,
              tinySkylineEvtDragStart,
              sv.scrollLeft,
              sv.scrollTop,
            );
          }
          final RenderSkylineBox movedBox = _applyAxisScrollDelta(sv, lockedAxis, axisDelta);
          _engagedScrollBox = movedBox;
          _engagedScrollAxis = lockedAxis;
          final int nowMs = DateTime.now().millisecondsSinceEpoch;
          if (nowMs - _lastPointerMoveDispatchMs >= 16) {
            _lastPointerMoveDispatchMs = nowMs;
            widget.controller.onScrollLifecycleEvent?.call(
              movedBox.nodeId,
              tinySkylineEvtDragging,
              movedBox.scrollLeft,
              movedBox.scrollTop,
              deltaX: lockedAxis == Axis.horizontal ? step.dx : 0.0,
              deltaY: lockedAxis == Axis.vertical ? step.dy : 0.0,
            );
          }
        } else if (lockedAxis == Axis.vertical && _activePageScroll) {
          consumedByNativeScroll = true;
          final rootBox = widget.controller.rootRenderBox;
          final double vpH = rootBox.hasSize ? rootBox.size.height : 667.0;
          final double nextTop = applyBouncingOverscrollDelta(
            current: rootBox.pageScrollTop,
            delta: axisDelta,
            minExtent: 0.0,
            maxExtent: rootBox.maxPageScrollTop,
            viewportExtent: vpH,
          );
          if ((nextTop - rootBox.pageScrollTop).abs() > 0.01) {
            rootBox.setPageScrollTop(nextTop, clamp: false);
            _syncPageScrollToEngine(nextTop.clamp(0.0, rootBox.maxPageScrollTop));
          }
        }
      }
    }

    // Avoid flooding FFI + MainActor + JSCore with per-pixel touchmove events
    // while native page scroll or <scroll-view> owns the drag.
    if (consumedByNativeScroll) return;

    final int nowMs = DateTime.now().millisecondsSinceEpoch;
    if (nowMs - _lastPointerMoveDispatchMs < 16) return;
    _lastPointerMoveDispatchMs = nowMs;

    final rootBox = widget.controller.rootRenderBox;
    final hit = rootBox.rootChild?.hitTestSkylineNode(e.localPosition + Offset(0, rootBox.pageScrollTop));
    widget.controller.onPointerEvent?.call(
      tinySkylineEvtPointerMove,
      hit?.nodeId ?? invalidNodeId,
      e.localPosition,
      e.pointer,
      scale: _arena.currentScale,
      pointerCount: _arena.pointerCount,
    );
  }

  void _handlePointerUp(PointerUpEvent e) {
    if (!_arena.activePointers.containsKey(e.pointer)) return;
    final bool wasDragged = _arena.movedBeyondSlop;
    final velocity = _arena.velocityPxPerSec;
    final double scale = _arena.currentScale;
    final int count = _arena.pointerCount;
    final sv = _engagedScrollBox ?? _activeScrollBox;
    final axis = _engagedScrollAxis ??
        (_arena.axisLock == GestureAxisLock.horizontal ? Axis.horizontal : Axis.vertical);
    final bool dragWasEmitted = _dragStartedEmitted;
    final bool wasPageScroll = _activePageScroll && _engagedScrollBox == null;
    final sw = _activeSwiperBox;
    final sh = _activeSheetBox;
    final bool doubleTapped = _arena.endPointer(
      e.pointer,
      e.localPosition,
      e.timeStamp.inMilliseconds,
    );
    if (_arena.pointerCount == 0) {
      _activeScrollBox = null;
      _engagedScrollBox = null;
      _engagedScrollAxis = null;
      _dragStartedEmitted = false;
      _activePageScroll = false;
      _activeSwiperBox = null;
      _activeSheetBox = null;
      _activeGestureAxes = 0;
    }

    final bool wasSwiperDragged =
        sw != null && sw.swiperState != null && sw.swiperState!.dragOffset.abs() > 0.5;

    if (!wasSwiperDragged && sv != null && sv.scrollProps != null) {
      final sp = sv.scrollProps!;
      if (dragWasEmitted) {
        _syncScrollViewToEngine(sv, sv.scrollLeft, sv.scrollTop, force: true);
        widget.controller.onScrollLifecycleEvent?.call(
          sv.nodeId,
          tinySkylineEvtDragEnd,
          sv.scrollLeft,
          sv.scrollTop,
        );
      }
      if (sv.refresherState == SkylineRefresherState.reached) {
        _enterRefreshing(sv);
      } else if (sv.refresherState == SkylineRefresherState.pulling) {
        _closeRefresher(sv, emitRestore: false);
      } else if (sv.refresherState == SkylineRefresherState.refreshing) {
        // Settle back to threshold height if user over-pulled while already refreshing.
        final double threshold = _effectiveRefresherThreshold(sp);
        if ((sv.refresherPullDistance - threshold).abs() > 1.0) {
          _refresherAnimBox = sv;
          _refresherAnimEmitPulling = false;
          _refresherAnimOnComplete = null;
          _refresherAnimController.startEaseTo(
            from: sv.refresherPullDistance,
            target: threshold,
            duration: const Duration(milliseconds: 250),
          );
        }
      } else if (sp.scrollEnabled) {
        final contentSize = sv.computeScrollContentSize();
        final bool isHorizontal = axis == Axis.horizontal && sp.scrollX;
        final bool isVertical = axis == Axis.vertical && sp.scrollY;
        if (isHorizontal || isVertical) {
          final double pos = isHorizontal ? sv.scrollLeft : sv.scrollTop;
          final double vel = isHorizontal ? -velocity.dx : -velocity.dy;
          final double vp = isHorizontal ? sv.size.width : sv.size.height;
          final double maxExtent = isHorizontal
              ? math.max(0.0, contentSize.width - sv.size.width)
              : math.max(0.0, contentSize.height - sv.size.height);
          final bool overscrolled = pos < 0.0 || pos > maxExtent;

          if (sp.snapInterval > 1.0 && (wasDragged || overscrolled)) {
            final double step = sp.snapInterval;
            final double projected = (wasDragged && vel.abs() > 60.0)
                ? FrictionSimulation(0.135, pos, vel.clamp(-2400.0, 2400.0)).finalX
                : pos;
            final double target =
                ((projected.clamp(0.0, maxExtent) / step).round() * step).clamp(0.0, maxExtent);
            _flingPageRoot = false;
            _flingTargetBox = sv;
            _flingAxis = isHorizontal ? Axis.horizontal : Axis.vertical;
            _flingController.startSpringTo(
              from: pos,
              target: target,
              velocity: vel.clamp(-1400.0, 1400.0),
            );
          } else if (sp.pagingEnabled && wasDragged && vp > 1.0) {
            final double bias = (vel / 900.0).clamp(-0.45, 0.45);
            final int pageIdx = ((pos / vp) + bias).round();
            final double target = (pageIdx * vp).clamp(0.0, maxExtent);
            _flingPageRoot = false;
            _flingTargetBox = sv;
            _flingAxis = isHorizontal ? Axis.horizontal : Axis.vertical;
            _flingController.startSpringTo(from: pos, target: target, velocity: vel);
          } else if (overscrolled || (wasDragged && vel.abs() > 40.0)) {
            _flingPageRoot = false;
            _flingTargetBox = sv;
            _flingAxis = isHorizontal ? Axis.horizontal : Axis.vertical;
            _flingController.start(
              position: pos,
              velocity: wasDragged ? vel : 0.0,
              minExtent: 0.0,
              maxExtent: maxExtent,
              bounces: sp.bounces,
              fastDeceleration: sp.fastDeceleration,
            );
          }
        }
      }
    } else if (!wasSwiperDragged && wasPageScroll && wasDragged) {
      final rootBox = widget.controller.rootRenderBox;
      final bool overscrolled =
          rootBox.pageScrollTop < 0.0 || rootBox.pageScrollTop > rootBox.maxPageScrollTop;
      if (overscrolled || velocity.dy.abs() > 40.0) {
        _flingPageRoot = true;
        _flingTargetBox = null;
        _flingAxis = Axis.vertical;
        _flingController.start(
          position: rootBox.pageScrollTop,
          velocity: -velocity.dy,
          minExtent: 0.0,
          maxExtent: rootBox.maxPageScrollTop,
          bounces: true,
        );
      }
    }

    if (wasSwiperDragged) {
      final double extent = sw.swiperState!.props.vertical
          ? (sw.size.height > 0 ? sw.size.height : 150.0)
          : (sw.size.width > 0 ? sw.size.width : 375.0);
      final double vel = sw.swiperState!.props.vertical ? velocity.dy : velocity.dx;
      final res = sw.swiperState!.resolveRelease(sw.childCount, extent, vel);
      _startSwiperEaseToZero(sw, res.animStartOffset, sw.swiperState!.props.durationMs);
      if (res.changed) {
        widget.controller.onSwiperChanged?.call(sw.nodeId, res.nextIndex, 'touch');
      }
    } else if (!wasDragged && sw != null && sw.swiperState != null) {
      final swRect = widget.controller.rectOfNodeInRoot(sw.nodeId);
      if (swRect != null) {
        final int? tappedDot = sw.hitTestSwiperIndicatorDot(e.localPosition - swRect.topLeft);
        if (tappedDot != null && tappedDot != sw.swiperState!.currentIndex) {
          final double extent = sw.swiperState!.props.vertical
              ? (sw.size.height > 0 ? sw.size.height : 150.0)
              : (sw.size.width > 0 ? sw.size.width : 375.0);
          final double startOff = sw.swiperState!.beginTransitionTo(
            tappedDot,
            sw.childCount,
            extent,
          );
          _startSwiperEaseToZero(sw, startOff, sw.swiperState!.props.durationMs);
          widget.controller.onSwiperChanged?.call(sw.nodeId, tappedDot, 'touch');
        }
      }
    }
    if (sh != null && sh.sheetState != null && wasDragged) {
      final snapped = sh.sheetState!.snapIfEnabled();
      widget.controller.onSheetSizeChanged?.call(sh.nodeId, snapped);
      sh.markNeedsPaint();
    }

    final rootBox = widget.controller.rootRenderBox;
    _syncPageScrollToEngine(rootBox.pageScrollTop.clamp(0.0, rootBox.maxPageScrollTop), force: true);
    final hit = rootBox.rootChild?.hitTestSkylineNode(e.localPosition + Offset(0, rootBox.pageScrollTop));
    final int nodeId = hit?.nodeId ?? invalidNodeId;
    widget.controller.onPointerEvent?.call(
      tinySkylineEvtPointerUp,
      nodeId,
      e.localPosition,
      e.pointer,
      scale: scale,
      pointerCount: count,
      doubleTap: doubleTapped,
    );
    if (!wasDragged) {
      if (hit != null && hit.kind == RenderNodeKind.input && hit.inputProps?.disabled != true) {
        widget.controller.focusInput(hit.nodeId);
      } else if (widget.controller.focusedInputNodeId != null) {
        widget.controller.focusInput(null);
      }
      widget.controller.onPointerEvent?.call(
        tinySkylineEvtTap,
        nodeId,
        e.localPosition,
        e.pointer,
        doubleTap: doubleTapped,
      );
    }
  }

  void _handlePointerCancel(PointerCancelEvent e) {
    if (_arena.activePointerId != e.pointer) return;
    final sv = _engagedScrollBox ?? _activeScrollBox;
    if (sv != null && !sv.isDisposed) {
      if (_dragStartedEmitted) {
        widget.controller.onScrollLifecycleEvent?.call(
          sv.nodeId,
          tinySkylineEvtDragEnd,
          sv.scrollLeft,
          sv.scrollTop,
        );
      }
      if (sv.refresherState == SkylineRefresherState.pulling ||
          sv.refresherState == SkylineRefresherState.reached) {
        _closeRefresher(sv, emitRestore: false);
      }
    }
    _arena.reset();
    _activeScrollBox = null;
    _engagedScrollBox = null;
    _engagedScrollAxis = null;
    _dragStartedEmitted = false;
    _activePageScroll = false;
    _activeSwiperBox = null;
    _activeSheetBox = null;
    _activeGestureAxes = 0;
    widget.controller.onPointerEvent?.call(
      tinySkylineEvtPointerCancel,
      invalidNodeId,
      e.localPosition,
      e.pointer,
    );
  }

  void _handlePointerSignal(PointerSignalEvent e) {
    if (e is PointerScrollEvent) {
      final rootBox = widget.controller.rootRenderBox;
      final Offset contentPos = e.localPosition + Offset(0, rootBox.pageScrollTop);
      final hitSv = rootBox.rootChild?.findScrollViewAt(contentPos);
      final Axis axis = e.scrollDelta.dx.abs() > e.scrollDelta.dy.abs()
          ? Axis.horizontal
          : Axis.vertical;
      final sv = _findScrollableOnAxis(hitSv, axis);
      if (sv != null && sv.scrollProps != null) {
        final double delta = axis == Axis.horizontal ? e.scrollDelta.dx : e.scrollDelta.dy;
        _applyAxisScrollDelta(sv, axis, delta, allowOverscroll: false);
      } else if (axis == Axis.vertical && rootBox.maxPageScrollTop > 1.0) {
        final double nextTop =
            (rootBox.pageScrollTop + e.scrollDelta.dy).clamp(0.0, rootBox.maxPageScrollTop);
        if ((nextTop - rootBox.pageScrollTop).abs() > 0.01) {
          rootBox.setPageScrollTop(nextTop);
          widget.controller.onPageScrollChanged?.call(nextTop);
        }
      }
    }
  }

  /// Apply a single-axis scroll delta (`> 0` scrolls forward/down/right; `< 0` scrolls back/up/left).
  /// Returns the [RenderSkylineBox] that actually consumed the drag (for fling/bounce target tracking).
  RenderSkylineBox _applyAxisScrollDelta(
    RenderSkylineBox sv,
    Axis axis,
    double delta, {
    bool allowOverscroll = true,
  }) {
    final sp = sv.scrollProps!;
    if (!sp.scrollEnabled) return sv;
    final contentSize = sv.computeScrollContentSize();
    final bool isHorizontal = axis == Axis.horizontal;

    // 1. Pull-to-refresh handling (vertical top boundary only).
    if (!isHorizontal && sp.refresherEnabled && sp.scrollY) {
      final double threshold = _effectiveRefresherThreshold(sp);
      final double vpH = math.max(sv.size.height, 1.0);
      final bool isPullingOrReached = sv.refresherState == SkylineRefresherState.pulling ||
          sv.refresherState == SkylineRefresherState.reached;

      // User swiping upward while refreshing dismisses it (matches WeChat & Tiny WebView).
      if (sv.refresherState == SkylineRefresherState.refreshing && delta > 10.0) {
        _closeRefresher(sv, emitRestore: true);
        return sv;
      }

      if (sv.refresherState != SkylineRefresherState.restoring &&
          sv.refresherState != SkylineRefresherState.aborting &&
          ((sv.scrollTop <= 0.01 && delta < 0.0) || isPullingOrReached || sv.refresherState == SkylineRefresherState.refreshing)) {
        if (_refresherAnimBox == sv && _refresherAnimController.isActive) {
          _refresherAnimController.stop();
        }
        final double fingerDy = -delta; // positive when dragging downward
        final double offset = sv.refresherPullDistance;
        final double damping = fingerDy > 0
            ? 0.52 * math.pow(1.0 - (offset / vpH).clamp(0.0, 1.0), 2)
            : 1.0;
        final double maxPull = sp.refresherDefaultStyle != RefresherDefaultStyle.none
            ? 105.0
            : math.max(threshold * 1.8, 120.0);
        final double nextPull = (offset + fingerDy * damping).clamp(0.0, maxPull);
        sv.refresherPullDistance = nextPull;
        if (sv.refresherState != SkylineRefresherState.refreshing) {
          if (nextPull <= 0.01) {
            sv.refresherState = SkylineRefresherState.idle;
          } else {
            sv.refresherState = nextPull >= threshold
                ? SkylineRefresherState.reached
                : SkylineRefresherState.pulling;
          }
          widget.controller.onRefresherEvent?.call(
            sv.nodeId,
            tinySkylineEvtRefresherPulling,
            nextPull,
          );
        }
        sv.markNeedsPaint();
        return sv;
      }
    }

    final double current = isHorizontal ? sv.scrollLeft : sv.scrollTop;
    final double vp = math.max(isHorizontal ? sv.size.width : sv.size.height, 1.0);
    final double maxExtent = isHorizontal
        ? math.max(0.0, contentSize.width - sv.size.width)
        : math.max(0.0, contentSize.height - sv.size.height);
    final ancestor = sp.snapInterval > 1.0 ? null : _findAncestorScrollableOnAxis(sv, axis);

    // 2. If an ancestor exists on the SAME axis, hand off unconsumed boundary delta to it.
    if (ancestor != null) {
      final double clampedNext = (current + delta).clamp(0.0, maxExtent);
      final double consumed = clampedNext - current;
      final double unconsumed = delta - consumed;
      if (consumed.abs() > 0.01) {
        final double nextLeft = isHorizontal ? clampedNext : sv.scrollLeft;
        final double nextTop = isHorizontal ? sv.scrollTop : clampedNext;
        sv.setScrollOffset(nextLeft, nextTop);
        if (!isHorizontal) {
          _updateListBuildersForScrollView(sv, nextTop, sp.cacheExtent);
        }
        _markScrollActivity(sv, nextLeft, nextTop);
        _syncScrollViewToEngine(sv, nextLeft, nextTop);
      }
      if (unconsumed.abs() > 0.5) {
        return _applyAxisScrollDelta(ancestor, axis, unconsumed, allowOverscroll: allowOverscroll);
      }
      return sv;
    }

    // 3. Outermost scroll-view on this axis: allow rubber-band bounce when `bounces: true`.
    // If vertical refresher is enabled and dragging past the top edge, clamp scrollTop at 0
    // and hand the overflow directly into refresher pull instead of negative scrollTop.
    if (!isHorizontal && sp.refresherEnabled && current > 0.0 && current + delta < 0.0) {
      final double overflow = current + delta; // negative
      sv.setScrollOffset(sv.scrollLeft, 0.0);
      _updateListBuildersForScrollView(sv, 0.0, sp.cacheExtent);
      _markScrollActivity(sv, sv.scrollLeft, 0.0);
      _syncScrollViewToEngine(sv, sv.scrollLeft, 0.0, force: true);
      return _applyAxisScrollDelta(sv, axis, overflow, allowOverscroll: allowOverscroll);
    }

    final double nextPos = (sp.bounces && allowOverscroll)
        ? applyBouncingOverscrollDelta(
            current: current,
            delta: delta,
            minExtent: 0.0,
            maxExtent: maxExtent,
            viewportExtent: vp,
          )
        : (current + delta).clamp(0.0, maxExtent);

    if ((nextPos - current).abs() > 0.01) {
      final double nextLeft = isHorizontal ? nextPos : sv.scrollLeft;
      final double nextTop = isHorizontal ? sv.scrollTop : nextPos;
      sv.setScrollOffset(nextLeft, nextTop);
      if (!isHorizontal) {
        _updateListBuildersForScrollView(sv, nextTop.clamp(0.0, maxExtent), sp.cacheExtent);
      }
      _markScrollActivity(sv, nextLeft, nextTop);
      _syncScrollViewToEngine(
        sv,
        isHorizontal ? nextLeft.clamp(0.0, maxExtent) : nextLeft,
        isHorizontal ? nextTop : nextTop.clamp(0.0, maxExtent),
      );
    }
    return sv;
  }

  void _updateListBuildersForScrollView(RenderSkylineBox sv, double scrollTop, double cacheExtent) {
    var child = sv.firstChild;
    while (child != null) {
      if (child.listBuilderProps != null) {
        widget.controller.virtualizer.updateViewport(
          containerId: child.nodeId,
          props: child.listBuilderProps!,
          scrollOffset: scrollTop,
          viewportExtent: sv.size.height,
          cacheExtent: cacheExtent,
        );
      }
      child = sv.childAfter(child);
    }
  }

  @override
  Widget build(BuildContext context) {
    final focusedId = widget.controller.focusedInputNodeId;
    final focusedBox = focusedId != null ? widget.controller.registry[focusedId] : null;
    final focusedRect = focusedId != null ? widget.controller.rectOfNodeInRoot(focusedId) : null;

    final highlightId = widget.controller.registry.highlightedNodeId;
    final highlightRect =
        highlightId != null ? widget.controller.rectOfNodeInRoot(highlightId) : null;

    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: _handlePointerDown,
      onPointerMove: _handlePointerMove,
      onPointerUp: _handlePointerUp,
      onPointerCancel: _handlePointerCancel,
      onPointerSignal: _handlePointerSignal,
      child: Stack(
        fit: StackFit.expand,
        children: <Widget>[
          _SkylineRootRenderWidget(rootBox: widget.controller.rootRenderBox),
          if (focusedId != null &&
              focusedBox != null &&
              focusedBox.inputProps != null &&
              focusedRect != null)
            SkylineInputOverlay(
              nodeId: focusedId,
              rect: focusedRect,
              props: focusedBox.inputProps!,
              onChanged: (int id, String value) {
                widget.controller.onInputChanged?.call(id, value);
              },
              onSubmitted: (int id, String value) {
                widget.controller.onInputChanged?.call(id, value);
                widget.controller.onInputConfirmed?.call(id, value);
                widget.controller.focusInput(null);
              },
              onBlur: (int id, String value) {
                widget.controller.onInputChanged?.call(id, value);
                widget.controller.focusInput(null);
              },
            ),
          if (highlightId != null && highlightRect != null)
            DomHighLighterOverlay(nodeId: highlightId, rect: highlightRect),
          for (final entry in widget.controller.registry.heroNodes.entries)
            if (widget.controller.rectOfNodeInRoot(entry.key) case final Rect heroRect)
              Positioned(
                left: heroRect.left,
                top: heroRect.top,
                width: heroRect.width,
                height: heroRect.height,
                child: IgnorePointer(
                  child: Hero(
                    tag: entry.value,
                    flightShuttleBuilder: (
                      BuildContext flightContext,
                      Animation<double> animation,
                      HeroFlightDirection direction,
                      BuildContext fromHeroContext,
                      BuildContext toHeroContext,
                    ) {
                      final box = widget.controller.registry[entry.key];
                      if (box == null || box.isDisposed) return const SizedBox.expand();
                      return CustomPaint(painter: _SkylineHeroVisualProxy(box));
                    },
                    child: const SizedBox.expand(),
                  ),
                ),
              ),
        ],
      ),
    );
  }
}

class _SwiperDragAnim {
  _SwiperDragAnim({required this.fromOffset, required this.durationSec});

  final double fromOffset;
  final double durationSec;
  double elapsedSec = 0.0;
}

class _SkylineHeroVisualProxy extends CustomPainter {
  const _SkylineHeroVisualProxy(this.box);

  final RenderSkylineBox box;

  @override
  void paint(Canvas canvas, Size size) {
    box.paintHeroProxy(canvas, size);
  }

  @override
  bool shouldRepaint(covariant _SkylineHeroVisualProxy oldDelegate) =>
      oldDelegate.box != box;
}

class _SkylineRootRenderWidget extends LeafRenderObjectWidget {
  const _SkylineRootRenderWidget({required this.rootBox});

  final RenderSkylineRootBox rootBox;

  @override
  RenderObject createRenderObject(BuildContext context) => rootBox;

  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) {}
}

/// Top-level Flutter application booted by `skylineLiveMain` on iOS, Android,
/// and Desktop Flutter Embedder (ADR-0036).
///
/// Connects directly to `native/skyline-ffi` via `dart:ffi` (`DynamicLibrary.process()`
/// by default), registers [SkylineDartFfiTable], and drives VSync `begin_frame`.
class SkylineEngineApp extends StatefulWidget {
  const SkylineEngineApp({
    super.key,
    this.ffiHost,
    this.windowId,
    this.initialPageId = 1,
  });

  final TinySkylineFfi? ffiHost;
  final int? windowId;
  final int initialPageId;

  @override
  State<SkylineEngineApp> createState() => _SkylineEngineAppState();
}

class _SkylineEngineAppState extends State<SkylineEngineApp> {
  TinySkylineFfi? _ffi;
  RegisteredDartTable? _registeredTable;
  int _windowId = 0;
  String? _appRootPath;
  String? _appId;
  late final SkylinePageStackController _stackController;
  final Map<int, SkylinePageController> _pages = <int, SkylinePageController>{};
  bool _framePending = false;

  @override
  void initState() {
    super.initState();
    _stackController = SkylinePageStackController(
      initialPageId: widget.initialPageId,
      resolvePageController: _ensurePageController,
      onUserNavigateBack: (int poppedPageId) {
        _ffi?.dispatchEvent(
          windowId: _windowId,
          pageId: poppedPageId,
          nodeId: invalidNodeId,
          eventKind: tinySkylineEvtNavigateBack,
        );
      },
    );
    _attachNativeHost();
  }

  int _resolveWindowId(TinySkylineFfi ffi) {
    final route = ui.PlatformDispatcher.instance.defaultRouteName;
    final uri = Uri.tryParse(route);
    if (uri != null) {
      _appRootPath = uri.queryParameters['appRoot'];
      _appId = uri.queryParameters['appId'];
    }
    if (widget.windowId != null && widget.windowId! > 0) {
      return widget.windowId!;
    }
    final match = RegExp(r'/window/(\d+)').firstMatch(route);
    if (match != null) {
      final parsed = int.tryParse(match.group(1)!);
      if (parsed != null && parsed > 0) return parsed;
    }
    return ffi.latestWindowId();
  }

  void _attachNativeHost() {
    TinySkylineFfi? ffi;
    try {
      ffi = widget.ffiHost ?? TinySkylineFfi.process();
    } catch (_) {
      return;
    }
    final int winId = _resolveWindowId(ffi);
    if (winId <= 0) return;

    _ffi = ffi;
    _windowId = winId;
    _ensurePageController(_stackController.activePageId);

    _registeredTable = ffi.registerDartTable(
      winId,
      SkylineDartCallbacks(
        onApplyRenderOps: (int wId, int pageId, List<RenderOp> ops) {
          if (wId != _windowId) return;
          final ctrl = _ensurePageController(pageId);
          ctrl.applyOps(ops);
        },
        onMeasureText: (int wId, int pageId, int nodeId, double? maxW, double? maxH) {
          final ctrl = _pages[pageId];
          if (ctrl == null) {
            return const SkylineTextMeasureMetrics(width: 0, height: 0, baseline: 0);
          }
          return ctrl.measureText(nodeId, maxW, maxH);
        },
        onPushPageRoute: (int wId, int pageId, Uint8List configBytes) {
          if (wId != _windowId) return;
          _ensurePageController(pageId);
          _stackController.pushPage(pageId, SkylineRouteConfig.fromJsonBytes(configBytes));
        },
        onPopPageRoute: (int wId, int delta, bool animated) {
          if (wId != _windowId) return;
          _stackController.popPages(delta, animated: animated);
        },
        onScheduleFrame: (int wId) {
          if (wId != _windowId) return;
          _scheduleBeginFrame();
        },
        onSetInspectorHighlight: (int wId, int pageId, int nodeId, bool visible) {
          _pages[pageId]?.applyOps(<RenderOp>[
            SetInspectorHighlightOp(nodeId: nodeId, visible: visible),
          ]);
        },
      ),
    );

    SchedulerBinding.instance.addPostFrameCallback((Duration timestamp) {
      if (!mounted) return;
      _ffi?.dispatchEvent(
        windowId: _windowId,
        pageId: _stackController.activePageId,
        nodeId: invalidNodeId,
        eventKind: tinySkylineEvtEngineReady,
      );
      _runBeginFrame(timestamp.inMicroseconds);
    });
  }

  void _scheduleBeginFrame() {
    if (_framePending || !mounted) return;
    _framePending = true;
    SchedulerBinding.instance.scheduleFrameCallback((Duration timestamp) {
      _framePending = false;
      if (!mounted) return;
      _runBeginFrame(timestamp.inMicroseconds);
    });
    SchedulerBinding.instance.scheduleFrame();
  }

  void _runBeginFrame(int timestampUs) {
    final ffi = _ffi;
    if (ffi == null || _windowId <= 0) return;
    ffi.beginFrame(_windowId, timestampUs);
  }

  SkylinePageController _ensurePageController(int pageId) {
    return _pages.putIfAbsent(pageId, () {
      return SkylinePageController(
        imageCache: SkylineImageCache(appRootPath: _appRootPath, appId: _appId),
        calculateLayout: (int rootId, double availW, double availH) {
          final ffi = _ffi;
          if (ffi == null || _windowId <= 0) return const <SkylineLayoutRect>[];
          return ffi.calculateLayout(
            windowId: _windowId,
            pageId: pageId,
            rootNodeId: rootId,
            availWidth: availW,
            availHeight: availH,
          );
        },
        onImageMetrics: (int nodeId, double natW, double natH) {
          _ffi?.setImageMetrics(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            naturalWidth: natW,
            naturalHeight: natH,
          );
          final payload = Uint8List.fromList(
            utf8.encode(jsonEncode(<String, num>{'width': natW, 'height': natH})),
          );
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtImageLoad,
            payload: payload,
          );
        },
        onImageError: (int nodeId, String errMsg) {
          final payload = Uint8List.fromList(
            utf8.encode(jsonEncode(<String, String>{'errMsg': errMsg})),
          );
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtImageError,
            payload: payload,
          );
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
          final payload = Uint8List.fromList(
            utf8.encode(
              jsonEncode(<String, Object>{
                'x': pos.dx,
                'y': pos.dy,
                'id': pointerId,
                'scale': scale,
                'pointers': pointerCount,
                if (doubleTap) 'doubleTap': true,
              }),
            ),
          );
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: kind,
            payload: payload,
          );
        },
        queryGestureAxesAt: (Offset localPos) {
          final ffi = _ffi;
          if (ffi == null || _windowId <= 0) return 0;
          return ffi.gestureAxesAt(_windowId, pageId, localPos.dx, localPos.dy);
        },
        onPageScrollChanged: (double scrollTop) {
          _ffi?.setPageScrollTop(_windowId, pageId, scrollTop);
        },
        onScrollChanged: (int nodeId, double left, double top) {
          final raw = _ffi?.scrollNodeTo(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            scrollLeft: left,
            scrollTop: top,
          );
          if (raw != null && raw != 'null') {
            _ffi?.dispatchEvent(
              windowId: _windowId,
              pageId: pageId,
              nodeId: nodeId,
              eventKind: tinySkylineEvtScroll,
              payload: Uint8List.fromList(utf8.encode(raw)),
            );
          }
        },
        onInputChanged: (int nodeId, String value) {
          _ffi?.setInputValue(_windowId, pageId, nodeId, value);
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtInputChange,
            payload: Uint8List.fromList(utf8.encode(jsonEncode(<String, String>{'value': value}))),
          );
        },
        onInputConfirmed: (int nodeId, String value) {
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtInputConfirm,
            payload: Uint8List.fromList(utf8.encode(jsonEncode(<String, String>{'value': value}))),
          );
        },
        onInputFocusChanged: (int? nodeId) {
          _ffi?.setInputFocused(_windowId, pageId, nodeId ?? invalidNodeId);
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId ?? invalidNodeId,
            eventKind: nodeId != null ? tinySkylineEvtInputFocus : tinySkylineEvtInputBlur,
          );
        },
        onSliverMount: (int containerId, int index) {
          _ffi?.mountSliverChild(_windowId, pageId, containerId, index);
        },
        onSliverUnmount: (int containerId, int index) {
          _ffi?.unmountSliverChild(_windowId, pageId, containerId, index);
        },
        onSwiperChanged: (int nodeId, int current, String source) {
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtSwiperChange,
            payload: Uint8List.fromList(
              utf8.encode(jsonEncode(<String, Object>{'current': current, 'source': source})),
            ),
          );
        },
        onSheetSizeChanged: (int nodeId, double size) {
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtSheetSizeChange,
            payload: Uint8List.fromList(utf8.encode(jsonEncode(<String, double>{'size': size}))),
          );
        },
        onRefresherEvent: (int nodeId, int eventKind, double dy) {
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: eventKind,
            payload: Uint8List.fromList(utf8.encode(jsonEncode(<String, double>{'dy': dy}))),
          );
        },
        onScrollLifecycleEvent: (
          int nodeId,
          int eventKind,
          double scrollLeft,
          double scrollTop, {
          double deltaX = 0.0,
          double deltaY = 0.0,
        }) {
          final Map<String, double> body = <String, double>{
            'scrollLeft': scrollLeft,
            'scrollTop': scrollTop,
            if (eventKind == tinySkylineEvtDragging) 'deltaX': deltaX,
            if (eventKind == tinySkylineEvtDragging) 'deltaY': deltaY,
          };
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: eventKind,
            payload: Uint8List.fromList(utf8.encode(jsonEncode(body))),
          );
        },
        onSnapshotReady: (int nodeId, int requestId, Uint8List pngBytes) {
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtSnapshotReady,
            payload: Uint8List.fromList(
              utf8.encode(
                jsonEncode(<String, Object>{
                  'requestId': requestId,
                  'pngBase64': base64Encode(pngBytes),
                }),
              ),
            ),
          );
        },
      );
    });
  }

  @override
  void dispose() {
    _registeredTable?.dispose();
    _stackController.dispose();
    for (final ctrl in _pages.values) {
      ctrl.dispose();
    }
    _pages.clear();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.ltr,
      child: ColoredBox(
        color: const Color(0xFFFFFFFF),
        child: SkylinePageStackView(stackController: _stackController),
      ),
    );
  }
}
