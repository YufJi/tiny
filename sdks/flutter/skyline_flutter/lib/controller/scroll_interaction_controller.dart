import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/physics.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/scheduler.dart';

import '../interaction/scroll_physics.dart';
import '../protocol/engine_types.dart';
import '../protocol/render_ops.dart';
import '../rendering/hit_test_walker.dart';
import '../rendering/render_skyline_box.dart';
import 'refresher_controller.dart';
import 'skyline_page_controller.dart';

/// Owns `<scroll-view>` and page-root scrolling, inertial fling physics,
/// nested scroll hand-off, paging/wheel snapping, scrollbar fade timers,
/// and frame-coalesced scroll offset synchronization back to Rust.
class SkylineScrollInteractionController {
  SkylineScrollInteractionController({
    required TickerProvider vsync,
    required this.pageController,
    required this.refresherController,
    required this.isMounted,
  }) {
    _flingController = SkylineScrollFlingController(
      vsync: vsync,
      onStep: _onFlingStep,
      onDone: _onFlingDone,
    );
  }

  SkylinePageController pageController;
  final SkylineRefresherController refresherController;
  final bool Function() isMounted;

  late final SkylineScrollFlingController _flingController;
  final Set<int> _scrollActiveNodeIds = <int>{};
  final Map<int, Timer> _scrollEndTimers = <int, Timer>{};
  final Map<int, Timer> _scrollbarFadeTimers = <int, Timer>{};

  RenderSkylineBox? _flingTargetBox;
  Axis _flingAxis = Axis.vertical;
  bool _flingPageRoot = false;

  double _lastSyncedPageScrollTop = -1.0;
  double? _pendingPageScrollTop;
  bool _pageScrollFlushScheduled = false;
  final Map<int, ({double left, double top})> _pendingScrollSyncs =
      <int, ({double left, double top})>{};
  bool _scrollSyncFlushScheduled = false;

  void stopFling() {
    _flingController.stop();
    _flingTargetBox = null;
    _flingPageRoot = false;
  }

  void syncPageScrollToEngine(double scrollTop, {bool force = false}) {
    if (force) {
      _pendingPageScrollTop = null;
      if ((scrollTop - _lastSyncedPageScrollTop).abs() < 0.05) return;
      _lastSyncedPageScrollTop = scrollTop;
      pageController.onPageScrollChanged?.call(scrollTop);
      return;
    }
    _pendingPageScrollTop = scrollTop;
    if (_pageScrollFlushScheduled) return;
    _pageScrollFlushScheduled = true;
    SchedulerBinding.instance.addPostFrameCallback((_) {
      _pageScrollFlushScheduled = false;
      final double? pending = _pendingPageScrollTop;
      _pendingPageScrollTop = null;
      if (!isMounted() || pending == null) return;
      if ((pending - _lastSyncedPageScrollTop).abs() < 0.5) return;
      _lastSyncedPageScrollTop = pending;
      pageController.onPageScrollChanged?.call(pending);
    });
  }

  void syncScrollViewToEngine(
    RenderSkylineBox sv,
    double left,
    double top, {
    bool force = false,
  }) {
    if (force) {
      _pendingScrollSyncs.remove(sv.nodeId);
      pageController.onScrollChanged?.call(sv.nodeId, left, top);
      return;
    }
    _pendingScrollSyncs[sv.nodeId] = (left: left, top: top);
    if (_scrollSyncFlushScheduled) return;
    _scrollSyncFlushScheduled = true;
    SchedulerBinding.instance.addPostFrameCallback((_) {
      _scrollSyncFlushScheduled = false;
      if (!isMounted() || _pendingScrollSyncs.isEmpty) return;
      final batch = Map<int, ({double left, double top})>.from(_pendingScrollSyncs);
      _pendingScrollSyncs.clear();
      for (final entry in batch.entries) {
        pageController.onScrollChanged?.call(entry.key, entry.value.left, entry.value.top);
      }
    });
  }

  void handlePropsUpdated(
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
        refresherController.programmaticOpen(box);
      } else {
        refresherController.close(box, emitRestore: true);
      }
    }
  }

  void handleNodeDisposed(int nodeId) {
    _scrollEndTimers.remove(nodeId)?.cancel();
    _scrollbarFadeTimers.remove(nodeId)?.cancel();
    _scrollActiveNodeIds.remove(nodeId);
    _pendingScrollSyncs.remove(nodeId);
    if (_flingTargetBox?.nodeId == nodeId) {
      stopFling();
    }
  }

  /// Apply a single-axis scroll delta (`> 0` scrolls forward/down/right; `< 0` scrolls back/up/left).
  /// Returns the [RenderSkylineBox] that actually consumed the drag.
  RenderSkylineBox applyAxisScrollDelta(
    RenderSkylineBox sv,
    Axis axis,
    double delta, {
    bool allowOverscroll = true,
  }) {
    final sp = sv.scrollProps!;
    if (!sp.scrollEnabled) return sv;
    final contentSize = sv.computeScrollContentSize();
    final bool isHorizontal = axis == Axis.horizontal;

    if (!isHorizontal && refresherController.tryConsumeVerticalDelta(sv, delta)) {
      return sv;
    }

    final double current = isHorizontal ? sv.scrollLeft : sv.scrollTop;
    final double vp = math.max(isHorizontal ? sv.size.width : sv.size.height, 1.0);
    final double maxExtent = isHorizontal
        ? math.max(0.0, contentSize.width - sv.size.width)
        : math.max(0.0, contentSize.height - sv.size.height);
    final ancestor = sp.snapInterval > 1.0 ? null : findAncestorScrollableOnAxis(sv, axis);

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
        syncScrollViewToEngine(sv, nextLeft, nextTop);
      }
      if (unconsumed.abs() > 0.5) {
        return applyAxisScrollDelta(ancestor, axis, unconsumed, allowOverscroll: allowOverscroll);
      }
      return sv;
    }

    if (!isHorizontal && sp.refresherEnabled && current > 0.0 && current + delta < 0.0) {
      final double overflow = current + delta;
      sv.setScrollOffset(sv.scrollLeft, 0.0);
      _updateListBuildersForScrollView(sv, 0.0, sp.cacheExtent);
      _markScrollActivity(sv, sv.scrollLeft, 0.0);
      syncScrollViewToEngine(sv, sv.scrollLeft, 0.0, force: true);
      return applyAxisScrollDelta(sv, axis, overflow, allowOverscroll: allowOverscroll);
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
      syncScrollViewToEngine(
        sv,
        isHorizontal ? nextLeft.clamp(0.0, maxExtent) : nextLeft,
        isHorizontal ? nextTop : nextTop.clamp(0.0, maxExtent),
      );
    }
    return sv;
  }

  void applyPageRootDelta(double deltaY) {
    final rootBox = pageController.rootRenderBox;
    final double vpH = rootBox.hasSize ? rootBox.size.height : 667.0;
    final double nextTop = applyBouncingOverscrollDelta(
      current: rootBox.pageScrollTop,
      delta: deltaY,
      minExtent: 0.0,
      maxExtent: rootBox.maxPageScrollTop,
      viewportExtent: vpH,
    );
    if ((nextTop - rootBox.pageScrollTop).abs() > 0.01) {
      rootBox.setPageScrollTop(nextTop, clamp: false);
      syncPageScrollToEngine(nextTop.clamp(0.0, rootBox.maxPageScrollTop));
    }
  }

  void handleScrollViewRelease({
    required RenderSkylineBox sv,
    required Axis axis,
    required Offset velocity,
    required bool wasDragged,
    required bool dragWasEmitted,
  }) {
    final sp = sv.scrollProps;
    if (sp == null || sv.isDisposed) return;

    if (dragWasEmitted) {
      syncScrollViewToEngine(sv, sv.scrollLeft, sv.scrollTop, force: true);
      pageController.onScrollLifecycleEvent?.call(
        sv.nodeId,
        tinySkylineEvtDragEnd,
        sv.scrollLeft,
        sv.scrollTop,
      );
    }

    if (refresherController.handleRelease(sv)) return;
    if (!sp.scrollEnabled) return;

    final contentSize = sv.computeScrollContentSize();
    final bool isHorizontal = axis == Axis.horizontal && sp.scrollX;
    final bool isVertical = axis == Axis.vertical && sp.scrollY;
    if (!isHorizontal && !isVertical) return;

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

  void handlePageRootRelease(Offset velocity) {
    final rootBox = pageController.rootRenderBox;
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

  void handlePointerScroll(PointerScrollEvent e) {
    final rootBox = pageController.rootRenderBox;
    final Offset contentPos = e.localPosition + Offset(0, rootBox.pageScrollTop);
    final hitSv = rootBox.rootChild?.findScrollViewAt(contentPos);
    final Axis axis = e.scrollDelta.dx.abs() > e.scrollDelta.dy.abs()
        ? Axis.horizontal
        : Axis.vertical;
    final sv = findScrollableOnAxis(hitSv, axis);
    if (sv != null && sv.scrollProps != null) {
      final double delta = axis == Axis.horizontal ? e.scrollDelta.dx : e.scrollDelta.dy;
      applyAxisScrollDelta(sv, axis, delta, allowOverscroll: false);
    } else if (axis == Axis.vertical && rootBox.maxPageScrollTop > 1.0) {
      final double nextTop =
          (rootBox.pageScrollTop + e.scrollDelta.dy).clamp(0.0, rootBox.maxPageScrollTop);
      if ((nextTop - rootBox.pageScrollTop).abs() > 0.01) {
        rootBox.setPageScrollTop(nextTop);
        pageController.onPageScrollChanged?.call(nextTop);
      }
    }
  }

  void _onFlingStep(double pos) {
    if (_flingPageRoot) {
      final rootBox = pageController.rootRenderBox;
      if (rootBox.isDisposed) {
        _flingController.stop();
        return;
      }
      if ((pos - rootBox.pageScrollTop).abs() > 0.05) {
        rootBox.setPageScrollTop(pos, clamp: false);
        syncPageScrollToEngine(pos.clamp(0.0, rootBox.maxPageScrollTop));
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
        syncScrollViewToEngine(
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
        syncScrollViewToEngine(
          sv,
          sv.scrollLeft.clamp(0.0, math.max(0.0, contentSize.width - sv.size.width)),
          nextTop.clamp(0.0, maxY),
        );
      }
    }
  }

  void _onFlingDone() {
    if (_flingPageRoot) {
      final rootBox = pageController.rootRenderBox;
      if (!rootBox.isDisposed) {
        final clamped = rootBox.pageScrollTop.clamp(0.0, rootBox.maxPageScrollTop);
        rootBox.setPageScrollTop(clamped, clamp: true);
        syncPageScrollToEngine(clamped, force: true);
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
        syncScrollViewToEngine(sv, clampedX, clampedY, force: true);
        _finishScrollActivity(sv);
      }
    }
    _flingTargetBox = null;
    _flingPageRoot = false;
  }

  void _markScrollActivity(RenderSkylineBox sv, double left, double top) {
    if (sv.isDisposed) return;
    if (!_scrollActiveNodeIds.contains(sv.nodeId)) {
      _scrollActiveNodeIds.add(sv.nodeId);
      pageController.onScrollLifecycleEvent?.call(
        sv.nodeId,
        tinySkylineEvtScrollStart,
        left,
        top,
      );
    }
    if (sv.scrollProps?.showScrollbar == true && sv.scrollbarOpacity < 1.0) {
      sv.setScrollbarOpacity(1.0);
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
        sv.setScrollbarOpacity(0.0);
      }
    });
  }

  void _finishScrollActivity(RenderSkylineBox sv) {
    _scrollEndTimers.remove(sv.nodeId)?.cancel();
    if (_scrollActiveNodeIds.remove(sv.nodeId) && !sv.isDisposed) {
      pageController.onScrollLifecycleEvent?.call(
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
          sv.setScrollbarOpacity(0.0);
        }
      });
    }
  }

  void _updateListBuildersForScrollView(RenderSkylineBox sv, double scrollTop, double cacheExtent) {
    var child = sv.firstChild;
    while (child != null) {
      if (child.listBuilderProps != null) {
        pageController.virtualizer.updateViewport(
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

  void dispose() {
    for (final timer in _scrollEndTimers.values) {
      timer.cancel();
    }
    _scrollEndTimers.clear();
    for (final timer in _scrollbarFadeTimers.values) {
      timer.cancel();
    }
    _scrollbarFadeTimers.clear();
    _scrollActiveNodeIds.clear();
    _pendingScrollSyncs.clear();
    _flingTargetBox = null;
    _flingController.dispose();
  }
}
