import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/animation.dart';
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
    _progTicker = vsync.createTicker(_onProgrammaticTick);
    _pageRefreshBlinkTicker = vsync.createTicker(_onPageRefreshBlinkTick);
    _pageRefreshAnimController = SkylineScrollFlingController(
      vsync: vsync,
      onStep: _onPageRefreshAnimStep,
      onDone: _onPageRefreshAnimDone,
    );
  }

  SkylinePageController pageController;
  final SkylineRefresherController refresherController;
  final bool Function() isMounted;

  late final SkylineScrollFlingController _flingController;
  late final Ticker _progTicker;
  late final Ticker _pageRefreshBlinkTicker;
  late final SkylineScrollFlingController _pageRefreshAnimController;
  final Map<int, _ProgrammaticScrollAnim> _programmaticAnims = <int, _ProgrammaticScrollAnim>{};
  _PageProgrammaticScrollAnim? _pageProgrammaticAnim;
  Duration? _lastProgTick;
  final Set<int> _scrollActiveNodeIds = <int>{};
  final Map<int, Timer> _scrollEndTimers = <int, Timer>{};
  final Map<int, Timer> _scrollbarFadeTimers = <int, Timer>{};

  static const double _pageRefreshThreshold = 54.0;
  int _lastPageScrollToSeq = 0;
  int _lastPageRefreshSeq = 0;
  bool _pageReachBottomLatched = false;
  bool _pagePullingDown = false;
  bool _pagePullReached = false;
  VoidCallback? _pageRefreshAnimOnDone;
  Timer? _pageRefreshAutoStopTimer;
  static const Duration _defaultPageRefreshAutoStop = Duration(milliseconds: 3000);

  RenderSkylineBox? _flingTargetBox;
  Axis _flingAxis = Axis.vertical;
  bool _flingPageRoot = false;

  static const int _pageScrollSyncIntervalMs = 32;
  static const int _scrollViewSyncIntervalMs = 16;

  double _lastSyncedPageScrollTop = -1.0;
  double? _pendingPageScrollTop;
  bool _pageScrollFlushScheduled = false;
  int _lastPageScrollSyncMs = -1000;
  final Map<int, ({double left, double top})> _pendingScrollSyncs =
      <int, ({double left, double top})>{};
  final Map<int, ({double left, double top})> _lastSyncedScrollOffsets =
      <int, ({double left, double top})>{};
  bool _scrollSyncFlushScheduled = false;
  int _lastScrollViewSyncMs = -1000;

  void stopFling() {
    _flingController.stop();
    _flingTargetBox = null;
    _flingPageRoot = false;
    if (_pageProgrammaticAnim != null) {
      _pageProgrammaticAnim = null;
      if (_programmaticAnims.isEmpty && _progTicker.isActive) {
        _progTicker.stop();
        _lastProgTick = null;
      }
    }
  }

  /// Cancel an in-flight programmatic ease animation on a single `<scroll-view>`
  /// (e.g. when the user touches that column mid-jump) without disturbing other
  /// concurrently animating scroll views such as sibling `<picker-view-column>`s.
  void stopProgrammaticAnimationFor(RenderSkylineBox box) {
    final removed = _programmaticAnims.remove(box.nodeId);
    if (removed == null) return;
    if (_programmaticAnims.isEmpty && _progTicker.isActive) {
      _progTicker.stop();
      _lastProgTick = null;
    }
    if (!box.isDisposed) {
      syncScrollViewToEngine(box, box.scrollLeft, box.scrollTop, force: true);
    }
  }

  void _checkPageReachBottom(double scrollTop) {
    final rootBox = pageController.rootRenderBox;
    if (rootBox.isDisposed) return;
    final double maxScroll = rootBox.maxPageScrollTop;
    final double threshold = rootBox.onReachBottomDistance;
    final bool atBottom = maxScroll > 0.0 && scrollTop >= maxScroll - threshold;
    if (atBottom && !_pageReachBottomLatched) {
      _pageReachBottomLatched = true;
      pageController.onPageReachBottom?.call(scrollTop, rootBox.contentHeight);
    } else if (!atBottom && scrollTop < maxScroll - threshold * 2.0) {
      _pageReachBottomLatched = false;
    }
  }

  void _onPageRefreshBlinkTick(Duration elapsed) {
    final rootBox = pageController.rootRenderBox;
    if (!isMounted() || rootBox.isDisposed || !rootBox.pageRefresherRefreshing) {
      _pageRefreshBlinkTicker.stop();
      return;
    }
    final double phase = (elapsed.inMilliseconds % 900) / 900.0;
    rootBox.setPageRefresherState(animPhase: phase);
  }

  void _onPageRefreshAnimStep(double pull) {
    final rootBox = pageController.rootRenderBox;
    if (rootBox.isDisposed) {
      _pageRefreshAnimController.stop();
      return;
    }
    rootBox.setPageRefresherState(pullDistance: math.max(0.0, pull));
  }

  void _onPageRefreshAnimDone() {
    final cb = _pageRefreshAnimOnDone;
    _pageRefreshAnimOnDone = null;
    cb?.call();
  }

  void _enterPageRefreshing({required bool notifyHost}) {
    final rootBox = pageController.rootRenderBox;
    if (rootBox.isDisposed) return;
    _pagePullingDown = false;
    _pagePullReached = false;
    _pageRefreshAutoStopTimer?.cancel();
    _pageRefreshAutoStopTimer = null;
    rootBox.setPageRefresherState(refreshing: true);
    if (!_pageRefreshBlinkTicker.isActive) _pageRefreshBlinkTicker.start();
    if (notifyHost) {
      pageController.onPagePullDownRefresh?.call(rootBox.pageRefresherPull);
      _pageRefreshAutoStopTimer = Timer(_defaultPageRefreshAutoStop, () {
        _pageRefreshAutoStopTimer = null;
        if (!isMounted() || rootBox.isDisposed) return;
        if (rootBox.pageRefresherRefreshing) {
          _closePageRefreshing();
        }
      });
    }
    _pageRefreshAnimOnDone = null;
    _pageRefreshAnimController.startEaseTo(
      from: rootBox.pageRefresherPull,
      target: _pageRefreshThreshold,
      duration: const Duration(milliseconds: 220),
    );
  }

  void _closePageRefreshing() {
    _pageRefreshAutoStopTimer?.cancel();
    _pageRefreshAutoStopTimer = null;
    final rootBox = pageController.rootRenderBox;
    if (rootBox.isDisposed) return;
    _pagePullingDown = false;
    _pagePullReached = false;
    _pageRefreshBlinkTicker.stop();
    rootBox.setPageRefresherState(refreshing: false);
    if (rootBox.pageRefresherPull <= 0.1) {
      rootBox.setPageRefresherState(pullDistance: 0.0);
      return;
    }
    _pageRefreshAnimOnDone = () {
      if (!rootBox.isDisposed) {
        rootBox.setPageRefresherState(pullDistance: 0.0, refreshing: false);
      }
    };
    _pageRefreshAnimController.startEaseTo(
      from: rootBox.pageRefresherPull,
      target: 0.0,
      duration: const Duration(milliseconds: 220),
    );
  }

  void handlePagePropsUpdated(SetPagePropsOp op) {
    final rootBox = pageController.rootRenderBox;
    if (rootBox.isDisposed) return;
    if (op.disableScroll) {
      if (_flingPageRoot) stopFling();
      if (rootBox.pageRefresherPull > 0.0 || rootBox.pageRefresherRefreshing) {
        _closePageRefreshing();
      }
    }
    if (op.scrollToSeq != 0 && op.scrollToSeq != _lastPageScrollToSeq) {
      _lastPageScrollToSeq = op.scrollToSeq;
      if (_flingPageRoot) stopFling();
      final double target = op.scrollToTop.clamp(0.0, rootBox.maxPageScrollTop);
      if (op.scrollToDurationMs <= 0 || (target - rootBox.pageScrollTop).abs() < 0.5) {
        _pageProgrammaticAnim = null;
        rootBox.setPageScrollTop(target, clamp: true);
        syncPageScrollToEngine(target, force: true);
        pageController.onPageScrollDone?.call(target);
      } else {
        _pageProgrammaticAnim = _PageProgrammaticScrollAnim(
          fromTop: rootBox.pageScrollTop,
          targetTop: target,
          durationSec: math.max(0.016, op.scrollToDurationMs / 1000.0),
        );
        if (!_progTicker.isActive) {
          _lastProgTick = null;
          _progTicker.start();
        }
      }
    }
    if (op.refreshSeq != 0 && op.refreshSeq != _lastPageRefreshSeq) {
      _lastPageRefreshSeq = op.refreshSeq;
      if (op.pullDownRefreshing) {
        if (!rootBox.pageRefresherRefreshing) {
          _enterPageRefreshing(notifyHost: false);
        }
      } else {
        _closePageRefreshing();
        refresherController.closeAll();
      }
    }
  }

  void syncPageScrollToEngine(double scrollTop, {bool force = false}) {
    _checkPageReachBottom(scrollTop);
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
    SchedulerBinding.instance.addPostFrameCallback((Duration ts) {
      _pageScrollFlushScheduled = false;
      final double? pending = _pendingPageScrollTop;
      if (!isMounted() || pending == null) return;
      final int nowMs = ts.inMilliseconds;
      if (nowMs - _lastPageScrollSyncMs < _pageScrollSyncIntervalMs) {
        return;
      }
      _pendingPageScrollTop = null;
      if ((pending - _lastSyncedPageScrollTop).abs() < 0.5) return;
      _lastSyncedPageScrollTop = pending;
      _lastPageScrollSyncMs = nowMs;
      pageController.onPageScrollChanged?.call(pending);
    });
  }

  void syncScrollViewToEngine(
    RenderSkylineBox sv,
    double left,
    double top, {
    bool force = false,
  }) {
    final prevSynced = _lastSyncedScrollOffsets[sv.nodeId];
    if (force) {
      _pendingScrollSyncs.remove(sv.nodeId);
      if (prevSynced != null &&
          (prevSynced.left - left).abs() < 1e-4 &&
          (prevSynced.top - top).abs() < 1e-4) {
        return;
      }
      _lastSyncedScrollOffsets[sv.nodeId] = (left: left, top: top);
      pageController.onScrollChanged?.call(sv.nodeId, left, top);
      return;
    }
    if (prevSynced != null &&
        (prevSynced.left - left).abs() < 0.5 &&
        (prevSynced.top - top).abs() < 0.5) {
      return;
    }
    _pendingScrollSyncs[sv.nodeId] = (left: left, top: top);
    if (_scrollSyncFlushScheduled) return;
    _scrollSyncFlushScheduled = true;
    SchedulerBinding.instance.addPostFrameCallback((Duration ts) {
      _scrollSyncFlushScheduled = false;
      if (!isMounted() || _pendingScrollSyncs.isEmpty) return;
      final int nowMs = ts.inMilliseconds;
      if (nowMs - _lastScrollViewSyncMs < _scrollViewSyncIntervalMs) {
        return;
      }
      _lastScrollViewSyncMs = nowMs;
      final batch = Map<int, ({double left, double top})>.from(_pendingScrollSyncs);
      _pendingScrollSyncs.clear();
      for (final entry in batch.entries) {
        _lastSyncedScrollOffsets[entry.key] = entry.value;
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
      if (_flingTargetBox == box) {
        stopFling();
      }
      _programmaticAnims.remove(box.nodeId);
      final double targetLeft = next.scrollLeft;
      final double targetTop = next.scrollTop;
      final bool moveX = next.scrollX && (targetLeft - box.scrollLeft).abs() > 0.5;
      final bool moveY = next.scrollY && (targetTop - box.scrollTop).abs() > 0.5;
      if (next.scrollWithAnimation && (moveX || moveY)) {
        _programmaticAnims[box.nodeId] = _ProgrammaticScrollAnim(
          box: box,
          fromLeft: box.scrollLeft,
          fromTop: box.scrollTop,
          targetLeft: next.scrollX ? targetLeft : box.scrollLeft,
          targetTop: next.scrollY ? targetTop : box.scrollTop,
          durationSec: 0.25,
        );
        if (!_progTicker.isActive) {
          _lastProgTick = null;
          _progTicker.start();
        }
      } else {
        box.setScrollOffset(targetLeft, targetTop);
        _updateListBuildersForScrollView(box, targetTop, next.cacheExtent);
        if (_programmaticAnims.isEmpty && _progTicker.isActive) {
          _progTicker.stop();
          _lastProgTick = null;
        }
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
    _lastSyncedScrollOffsets.remove(nodeId);
    _programmaticAnims.remove(nodeId);
    if (_programmaticAnims.isEmpty && _progTicker.isActive) {
      _progTicker.stop();
      _lastProgTick = null;
    }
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

    final bool canBounce = sp.bounces && allowOverscroll && skylinePlatformAllowsBounce();
    final double nextPos = canBounce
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
    if (rootBox.disableScroll) return;
    if (rootBox.enablePullDownRefresh) {
      final bool atTopPullingDown = rootBox.pageScrollTop <= 0.01 && deltaY < 0.0;
      if (atTopPullingDown || _pagePullingDown || rootBox.pageRefresherPull > 0.01) {
        if (rootBox.pageRefresherRefreshing) {
          if (deltaY > 12.0) {
            _closePageRefreshing();
          }
          return;
        }
        _pageRefreshAnimController.stop();
        final double nextPull = (rootBox.pageRefresherPull - deltaY * 0.5).clamp(0.0, 120.0);
        _pagePullingDown = nextPull > 0.01;
        _pagePullReached = nextPull >= _pageRefreshThreshold;
        rootBox.setPageRefresherState(pullDistance: nextPull);
        return;
      }
    }
    final bool canBounce = skylinePlatformAllowsBounce();
    final double vpH = rootBox.hasSize ? rootBox.size.height : 667.0;
    final double nextTop = canBounce
        ? applyBouncingOverscrollDelta(
            current: rootBox.pageScrollTop,
            delta: deltaY,
            minExtent: 0.0,
            maxExtent: rootBox.maxPageScrollTop,
            viewportExtent: vpH,
          )
        : (rootBox.pageScrollTop + deltaY).clamp(0.0, rootBox.maxPageScrollTop);
    if ((nextTop - rootBox.pageScrollTop).abs() > 0.01) {
      rootBox.setPageScrollTop(nextTop, clamp: !canBounce);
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
        bounces: sp.bounces && skylinePlatformAllowsBounce(),
        fastDeceleration: sp.fastDeceleration,
      );
    }
  }

  void handlePageRootRelease(Offset velocity) {
    final rootBox = pageController.rootRenderBox;
    if (rootBox.disableScroll) return;
    if (rootBox.enablePullDownRefresh && (_pagePullingDown || rootBox.pageRefresherPull > 0.01)) {
      if (_pagePullReached) {
        _enterPageRefreshing(notifyHost: true);
      } else if (!rootBox.pageRefresherRefreshing) {
        _closePageRefreshing();
      }
      return;
    }
    final bool canBounce = skylinePlatformAllowsBounce();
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
        bounces: canBounce,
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
    } else if (!rootBox.disableScroll && axis == Axis.vertical && rootBox.maxPageScrollTop > 1.0) {
      final double nextTop =
          (rootBox.pageScrollTop + e.scrollDelta.dy).clamp(0.0, rootBox.maxPageScrollTop);
      if ((nextTop - rootBox.pageScrollTop).abs() > 0.01) {
        rootBox.setPageScrollTop(nextTop);
        syncPageScrollToEngine(nextTop, force: true);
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
      final bool canBounce = skylinePlatformAllowsBounce();
      final double maxScroll = rootBox.maxPageScrollTop;
      final double vpH = rootBox.hasSize ? rootBox.size.height : 667.0;
      final double maxPull = canBounce ? skylineMaxOverscrollExtent(vpH) : 0.0;
      final double boundedPos = pos.clamp(-maxPull, maxScroll + maxPull);
      if ((boundedPos - rootBox.pageScrollTop).abs() > 0.05) {
        rootBox.setPageScrollTop(boundedPos, clamp: !canBounce);
        syncPageScrollToEngine(boundedPos.clamp(0.0, maxScroll));
      }
      if (!canBounce && (pos <= 0.0 || pos >= maxScroll)) {
        _flingController.stop();
        _onFlingDone();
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
    final bool canBounce = sp.bounces && skylinePlatformAllowsBounce();
    final contentSize = sv.computeScrollContentSize();
    if (_flingAxis == Axis.horizontal) {
      final double maxX = math.max(0.0, contentSize.width - sv.size.width);
      final double maxPullX = canBounce ? skylineMaxOverscrollExtent(sv.size.width) : 0.0;
      final double nextLeft = pos.clamp(-maxPullX, maxX + maxPullX);
      if ((nextLeft - sv.scrollLeft).abs() > 0.05) {
        sv.setScrollOffset(nextLeft, sv.scrollTop);
        _markScrollActivity(sv, nextLeft, sv.scrollTop);
        syncScrollViewToEngine(
          sv,
          nextLeft.clamp(0.0, maxX),
          sv.scrollTop.clamp(0.0, math.max(0.0, contentSize.height - sv.size.height)),
        );
      }
      if (!canBounce && (pos <= 0.0 || pos >= maxX)) {
        _flingController.stop();
        _onFlingDone();
      }
    } else {
      final double maxY = math.max(0.0, contentSize.height - sv.size.height);
      final double maxPullY = canBounce ? skylineMaxOverscrollExtent(sv.size.height) : 0.0;
      final double nextTop = pos.clamp(-maxPullY, maxY + maxPullY);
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
      if (!canBounce && (pos <= 0.0 || pos >= maxY)) {
        _flingController.stop();
        _onFlingDone();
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

  void _onProgrammaticTick(Duration elapsed) {
    if (!isMounted() || (_programmaticAnims.isEmpty && _pageProgrammaticAnim == null)) {
      _programmaticAnims.clear();
      _pageProgrammaticAnim = null;
      _progTicker.stop();
      _lastProgTick = null;
      return;
    }
    final double dt = _lastProgTick == null
        ? (1.0 / 60.0)
        : ((elapsed - _lastProgTick!).inMicroseconds / 1000000.0).clamp(0.0, 0.05);
    _lastProgTick = elapsed;

    final pageAnim = _pageProgrammaticAnim;
    if (pageAnim != null) {
      final rootBox = pageController.rootRenderBox;
      if (rootBox.isDisposed) {
        _pageProgrammaticAnim = null;
      } else {
        pageAnim.elapsedSec += dt;
        final double t = (pageAnim.elapsedSec / pageAnim.durationSec).clamp(0.0, 1.0);
        final double curved = Curves.easeOutCubic.transform(t);
        final double curTop =
            (pageAnim.fromTop + (pageAnim.targetTop - pageAnim.fromTop) * curved)
                .clamp(0.0, rootBox.maxPageScrollTop);
        rootBox.setPageScrollTop(curTop, clamp: true);
        syncPageScrollToEngine(curTop, force: t >= 1.0);
        if (t >= 1.0) {
          _pageProgrammaticAnim = null;
          pageController.onPageScrollDone?.call(curTop);
        }
      }
    }

    final finished = <int>[];
    for (final entry in _programmaticAnims.entries) {
      final anim = entry.value;
      final box = anim.box;
      if (box.isDisposed) {
        finished.add(entry.key);
        continue;
      }
      anim.elapsedSec += dt;
      final double t = (anim.elapsedSec / anim.durationSec).clamp(0.0, 1.0);
      final double curved = Curves.easeOutCubic.transform(t);
      final double curLeft = anim.fromLeft + (anim.targetLeft - anim.fromLeft) * curved;
      final double curTop = anim.fromTop + (anim.targetTop - anim.fromTop) * curved;
      box.setScrollOffset(curLeft, curTop);
      final sp = box.scrollProps;
      if (sp != null) {
        _updateListBuildersForScrollView(box, curTop, sp.cacheExtent);
      }
      if (t >= 1.0) {
        finished.add(entry.key);
      }
    }
    for (final id in finished) {
      _programmaticAnims.remove(id);
    }
    if (_programmaticAnims.isEmpty && _pageProgrammaticAnim == null) {
      _progTicker.stop();
      _lastProgTick = null;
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
    _lastSyncedScrollOffsets.clear();
    _programmaticAnims.clear();
    _pageProgrammaticAnim = null;
    _progTicker.dispose();
    _pageRefreshAutoStopTimer?.cancel();
    _pageRefreshAutoStopTimer = null;
    _pageRefreshBlinkTicker.dispose();
    _pageRefreshAnimController.dispose();
    _flingTargetBox = null;
    _flingController.dispose();
  }
}

class _PageProgrammaticScrollAnim {
  _PageProgrammaticScrollAnim({
    required this.fromTop,
    required this.targetTop,
    required this.durationSec,
  });

  final double fromTop;
  final double targetTop;
  final double durationSec;
  double elapsedSec = 0.0;
}

class _ProgrammaticScrollAnim {
  _ProgrammaticScrollAnim({
    required this.box,
    required this.fromLeft,
    required this.fromTop,
    required this.targetLeft,
    required this.targetTop,
    required this.durationSec,
  });

  final RenderSkylineBox box;
  final double fromLeft;
  final double fromTop;
  final double targetLeft;
  final double targetTop;
  final double durationSec;
  double elapsedSec = 0.0;
}
