import 'package:flutter/gestures.dart';
import 'package:flutter/rendering.dart';

import '../interaction/gesture_arbitrator.dart';
import '../protocol/engine_types.dart';
import '../protocol/render_op_types.dart';
import '../protocol/render_ops.dart';
import '../rendering/hit_test_walker.dart';
import '../rendering/render_skyline_box.dart';
import 'refresher_controller.dart';
import 'scroll_interaction_controller.dart';
import 'skyline_page_controller.dart';
import 'swiper_interaction_controller.dart';

/// Coordinates pointer events for a single Skyline page across gesture
/// arbitration, `<scroll-view>`, pull-to-refresh, `<swiper>`, `<draggable-sheet>`,
/// page-level scrolling, `<input>` focus, and native pointer/tap dispatch.
class SkylinePointerDispatcher implements SkylinePageSurfaceDelegate {
  SkylinePointerDispatcher({
    required this.pageController,
    required this.scrollController,
    required this.refresherController,
    required this.swiperController,
    required this.canEdgeSwipeBack,
  });

  SkylinePageController pageController;
  final SkylineScrollInteractionController scrollController;
  final SkylineRefresherController refresherController;
  final SkylineSwiperInteractionController swiperController;
  bool canEdgeSwipeBack;

  final SkylineGestureArbitrator _arena = SkylineGestureArbitrator();
  RenderSkylineBox? _activeScrollBox;
  RenderSkylineBox? _engagedScrollBox;
  Axis? _engagedScrollAxis;
  bool _dragStartedEmitted = false;
  bool _activePageScroll = false;
  RenderSkylineBox? _activeSwiperBox;
  RenderSkylineBox? _activeSheetBox;
  int _activeGestureAxes = 0;
  int _lastPointerMoveDispatchMs = -1000;
  int _lastDraggingDispatchMs = -1000;
  bool _nativeGestureCancelledPointer = false;

  void updatePageController(SkylinePageController next) {
    pageController = next;
    scrollController.pageController = next;
    refresherController.pageController = next;
    swiperController.pageController = next;
  }

  @override
  void onScrollPropsUpdated(
    RenderSkylineBox box,
    SetScrollPropsOp? prev,
    SetScrollPropsOp next, {
    required bool programmaticChanged,
    required bool refresherChanged,
  }) {
    scrollController.handlePropsUpdated(
      box,
      prev,
      next,
      programmaticChanged: programmaticChanged,
      refresherChanged: refresherChanged,
    );
  }

  @override
  void onSwiperPropsUpdated(
    RenderSkylineBox box,
    SetSwiperPropsOp? prev,
    SetSwiperPropsOp next, {
    required bool currentChanged,
  }) {
    swiperController.handlePropsUpdated(box, prev, next, currentChanged: currentChanged);
  }

  @override
  void onNodeDisposed(int nodeId) {
    scrollController.handleNodeDisposed(nodeId);
    refresherController.handleNodeDisposed(nodeId);
    swiperController.handleNodeDisposed(nodeId);
    if (_activeScrollBox?.nodeId == nodeId) _activeScrollBox = null;
    if (_engagedScrollBox?.nodeId == nodeId) _engagedScrollBox = null;
    if (_activeSwiperBox?.nodeId == nodeId) _activeSwiperBox = null;
    if (_activeSheetBox?.nodeId == nodeId) _activeSheetBox = null;
  }

  @override
  void onPagePropsUpdated(SetPagePropsOp op) {
    scrollController.handlePagePropsUpdated(op);
  }

  Offset _contentPosition(Offset localPosition) {
    final rootBox = pageController.rootRenderBox;
    return localPosition + Offset(0, rootBox.pageScrollTop - rootBox.pageRefresherPull);
  }

  /// Translate a visual viewport position into Rust layout-space viewport
  /// coordinates by removing active page/scroll-view refresher pull offsets
  /// that Flutter paints visually without mutating Rust `scroll_top`.
  Offset _engineHitPosition(Offset localPosition, RenderSkylineBox? hit) {
    double pullOffsetY = pageController.rootRenderBox.pageRefresherPull;
    RenderObject? cur = hit;
    while (cur != null) {
      if (cur is RenderSkylineBox && cur.kind == RenderNodeKind.scrollView) {
        pullOffsetY += cur.refresherPullDistance;
      }
      cur = cur.parent;
    }
    if (pullOffsetY <= 0.01) return localPosition;
    return Offset(localPosition.dx, localPosition.dy - pullOffsetY);
  }

  void handlePointerDown(PointerDownEvent e) {
    final bool isAdditionalPointer = _arena.pointerCount > 0;
    final rootBox = pageController.rootRenderBox;
    final rootChild = rootBox.rootChild;
    final Offset contentPos = _contentPosition(e.localPosition);
    final hit = rootChild?.hitTestSkylineNode(contentPos);
    final Offset enginePos = _engineHitPosition(e.localPosition, hit);
    _arena.begin(
      e.pointer,
      e.localPosition,
      e.timeStamp.inMilliseconds,
      canEdgeSwipeBack: canEdgeSwipeBack,
      timestamp: e.timeStamp,
    );
    if (isAdditionalPointer) {
      if (!_nativeGestureCancelledPointer) {
        pageController.onPointerEvent?.call(
          tinySkylineEvtPointerDown,
          hit?.nodeId ?? invalidNodeId,
          enginePos,
          e.pointer,
          scale: _arena.currentScale,
          pointerCount: _arena.pointerCount,
        );
      }
      return;
    }

    scrollController.stopFling();
    scrollController.syncPageScrollToEngine(
      rootBox.pageScrollTop.clamp(0.0, rootBox.maxPageScrollTop),
      force: true,
    );
    _activeGestureAxes = pageController.queryGestureAxesAt?.call(enginePos) ?? 0;
    _activeScrollBox = rootChild?.findScrollViewAt(contentPos);
    if (_activeScrollBox != null) {
      scrollController.stopProgrammaticAnimationFor(_activeScrollBox!);
    }
    _engagedScrollBox = null;
    _engagedScrollAxis = null;
    _dragStartedEmitted = false;
    _nativeGestureCancelledPointer = false;
    _lastDraggingDispatchMs = -1000;
    _activeSwiperBox = rootChild?.findSwiperAt(contentPos);
    if (_activeSwiperBox != null) {
      swiperController.cancelAnimationFor(_activeSwiperBox!);
    }
    _activeSheetBox = rootChild?.findDraggableSheetAt(contentPos);
    final bool gestureOwnsVertical = (_activeGestureAxes & 2) != 0;
    _activePageScroll =
        !rootBox.disableScroll &&
        !gestureOwnsVertical &&
        findScrollableOnAxis(_activeScrollBox, Axis.vertical) == null &&
        (rootBox.maxPageScrollTop > 1.0 || rootBox.enablePullDownRefresh);

    pageController.onPointerEvent?.call(
      tinySkylineEvtPointerDown,
      hit?.nodeId ?? invalidNodeId,
      enginePos,
      e.pointer,
      scale: _arena.currentScale,
      pointerCount: _arena.pointerCount,
    );
  }

  void handlePointerMove(PointerMoveEvent e) {
    if (!_arena.activePointers.containsKey(e.pointer)) return;
    final int nowMs = e.timeStamp.inMilliseconds;
    final Offset step = _arena.update(
      e.pointer,
      e.localPosition,
      nowMs,
      timestamp: e.timeStamp,
    );

    final sw = _activeSwiperBox;
    final sh = _activeSheetBox;

    final bool swiperMatchesAxis = sw != null &&
        sw.swiperState != null &&
        ((sw.swiperState!.props.vertical && _arena.axisLock == GestureAxisLock.vertical) ||
            (!sw.swiperState!.props.vertical && _arena.axisLock == GestureAxisLock.horizontal));

    bool consumedByNativeScroll = false;

    // Multi-touch pinch gestures must not drive single-finger scroll/swiper/sheet motion.
    if (_arena.pointerCount >= 2) {
      consumedByNativeScroll = false;
    } else if (swiperMatchesAxis) {
      swiperController.handleDragUpdate(sw, step);
      consumedByNativeScroll = true;
    } else if (sh != null &&
        sh.sheetState != null &&
        _arena.axisLock == GestureAxisLock.vertical) {
      final vpH = pageController.rootRenderBox.hasSize
          ? pageController.rootRenderBox.size.height
          : 667.0;
      final nextSize = sh.sheetState!.applyDragDelta(step.dy, vpH);
      pageController.onSheetSizeChanged?.call(sh.nodeId, nextSize);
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
            : findScrollableOnAxis(_activeScrollBox, lockedAxis);

        if (sv != null && sv.scrollProps != null) {
          consumedByNativeScroll = true;
          if (!_dragStartedEmitted) {
            _dragStartedEmitted = true;
            pageController.onScrollLifecycleEvent?.call(
              sv.nodeId,
              tinySkylineEvtDragStart,
              sv.scrollLeft,
              sv.scrollTop,
            );
          }
          final RenderSkylineBox movedBox =
              scrollController.applyAxisScrollDelta(sv, lockedAxis, axisDelta);
          _engagedScrollBox = movedBox;
          _engagedScrollAxis = lockedAxis;
          if (nowMs - _lastDraggingDispatchMs >= 50) {
            _lastDraggingDispatchMs = nowMs;
            pageController.onScrollLifecycleEvent?.call(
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
          scrollController.applyPageRootDelta(axisDelta);
        }
      }
    }

    if (consumedByNativeScroll) {
      // Cancel the native host touch the moment scrolling/swiping claims the gesture so
      // hover/longpress timers cannot fire mid-scroll or trigger a spurious tap on release.
      if (!_nativeGestureCancelledPointer) {
        _nativeGestureCancelledPointer = true;
        pageController.onPointerEvent?.call(
          tinySkylineEvtPointerCancel,
          invalidNodeId,
          e.localPosition,
          e.pointer,
          scale: _arena.currentScale,
          pointerCount: _arena.pointerCount,
        );
      }
      return;
    }

    if (nowMs - _lastPointerMoveDispatchMs < 16) return;
    _lastPointerMoveDispatchMs = nowMs;

    final rootBox = pageController.rootRenderBox;
    final hit =
        rootBox.rootChild?.hitTestSkylineNode(_contentPosition(e.localPosition));
    final Offset enginePos = _engineHitPosition(e.localPosition, hit);
    pageController.onPointerEvent?.call(
      tinySkylineEvtPointerMove,
      hit?.nodeId ?? invalidNodeId,
      enginePos,
      e.pointer,
      scale: _arena.currentScale,
      pointerCount: _arena.pointerCount,
    );
  }

  void handlePointerUp(PointerUpEvent e) {
    if (!_arena.activePointers.containsKey(e.pointer)) return;
    final bool wasDragged = _arena.movedBeyondSlop;
    final velocity = _arena.velocityPxPerSec;
    final double scale = _arena.currentScale;
    final int count = _arena.pointerCount;
    final sv = _engagedScrollBox ?? _activeScrollBox;
    final axis = _engagedScrollAxis ??
        (_arena.axisLock == GestureAxisLock.horizontal ? Axis.horizontal : Axis.vertical);
    final bool dragWasEmitted = _dragStartedEmitted;
    final bool pointerAlreadyCancelled = _nativeGestureCancelledPointer;
    final bool wasPageScroll = _activePageScroll && _engagedScrollBox == null;
    final sw = _activeSwiperBox;
    final sh = _activeSheetBox;
    final bool doubleTapped = _arena.endPointer(
      e.pointer,
      e.localPosition,
      e.timeStamp.inMilliseconds,
    );
    final bool allPointersUp = _arena.pointerCount == 0;
    if (allPointersUp) {
      _resetGestureTargets();
    }

    if (allPointersUp) {
      final bool wasSwiperDragged =
          sw != null && sw.swiperState != null && sw.swiperState!.dragOffset.abs() > 0.5;

      if (!wasSwiperDragged && sv != null && sv.scrollProps != null) {
        scrollController.handleScrollViewRelease(
          sv: sv,
          axis: axis,
          velocity: velocity,
          wasDragged: wasDragged,
          dragWasEmitted: dragWasEmitted,
        );
      } else if (!wasSwiperDragged && wasPageScroll && wasDragged) {
        scrollController.handlePageRootRelease(velocity);
      }

      if (wasSwiperDragged) {
        swiperController.handleRelease(sw, velocity);
      } else if (!wasDragged && sw != null && sw.swiperState != null) {
        swiperController.handleIndicatorTap(sw, e.localPosition);
      }
      if (sh != null && sh.sheetState != null && wasDragged) {
        final snapped = sh.sheetState!.snapIfEnabled();
        pageController.onSheetSizeChanged?.call(sh.nodeId, snapped);
        sh.markNeedsPaint();
      }
    }

    final rootBox = pageController.rootRenderBox;
    scrollController.syncPageScrollToEngine(
      rootBox.pageScrollTop.clamp(0.0, rootBox.maxPageScrollTop),
      force: true,
    );
    if (pointerAlreadyCancelled) return;
    final hit =
        rootBox.rootChild?.hitTestSkylineNode(_contentPosition(e.localPosition));
    final Offset enginePos = _engineHitPosition(e.localPosition, hit);
    final int nodeId = hit?.nodeId ?? invalidNodeId;
    pageController.onPointerEvent?.call(
      tinySkylineEvtPointerUp,
      nodeId,
      enginePos,
      e.pointer,
      scale: scale,
      pointerCount: count,
      doubleTap: doubleTapped,
    );
    if (!wasDragged) {
      if (hit != null && hit.kind == RenderNodeKind.input && hit.inputProps?.disabled != true) {
        pageController.focusInput(hit.nodeId);
      } else if (pageController.focusedInputNodeId != null) {
        pageController.focusInput(null);
      }
      pageController.onPointerEvent?.call(
        tinySkylineEvtTap,
        nodeId,
        enginePos,
        e.pointer,
        doubleTap: doubleTapped,
      );
    }
  }

  void handlePointerCancel(PointerCancelEvent e) {
    if (_arena.activePointerId != e.pointer) return;
    final sv = _engagedScrollBox ?? _activeScrollBox;
    if (sv != null && !sv.isDisposed) {
      if (_dragStartedEmitted) {
        pageController.onScrollLifecycleEvent?.call(
          sv.nodeId,
          tinySkylineEvtDragEnd,
          sv.scrollLeft,
          sv.scrollTop,
        );
      }
      refresherController.handleCancel(sv);
    }
    final bool alreadyCancelled = _nativeGestureCancelledPointer;
    _arena.reset();
    _resetGestureTargets();
    if (!alreadyCancelled) {
      pageController.onPointerEvent?.call(
        tinySkylineEvtPointerCancel,
        invalidNodeId,
        e.localPosition,
        e.pointer,
      );
    }
  }

  void handlePointerSignal(PointerSignalEvent e) {
    if (e is PointerScrollEvent) {
      scrollController.handlePointerScroll(e);
    }
  }

  void _resetGestureTargets() {
    _activeScrollBox = null;
    _engagedScrollBox = null;
    _engagedScrollAxis = null;
    _dragStartedEmitted = false;
    _nativeGestureCancelledPointer = false;
    _activePageScroll = false;
    _activeSwiperBox = null;
    swiperController.clearDraggingBox();
    _activeSheetBox = null;
    _activeGestureAxes = 0;
  }
}
