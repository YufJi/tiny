import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' show Offset;

import 'package:flutter/scheduler.dart';

import '../protocol/render_ops.dart';
import '../rendering/render_skyline_box.dart';
import 'skyline_page_controller.dart';

class _SwiperDragAnim {
  _SwiperDragAnim({required this.fromOffset, required this.durationSec});

  final double fromOffset;
  final double durationSec;
  double elapsedSec = 0.0;
}

/// Manages `<swiper>` slide ease animations, autoplay timers, drag transitions,
/// and indicator dot taps across all swiper nodes on one Skyline page.
class SkylineSwiperInteractionController {
  SkylineSwiperInteractionController({
    required TickerProvider vsync,
    required this.pageController,
    required this.isMounted,
  }) {
    _animTicker = vsync.createTicker(_onAnimTick);
  }

  SkylinePageController pageController;
  final bool Function() isMounted;

  late final Ticker _animTicker;
  Duration _lastElapsed = Duration.zero;
  final Map<RenderSkylineBox, _SwiperDragAnim> _anims = <RenderSkylineBox, _SwiperDragAnim>{};
  final Map<int, Timer> _autoplayTimers = <int, Timer>{};
  RenderSkylineBox? _draggingBox;

  void cancelAnimationFor(RenderSkylineBox sw) {
    _anims.remove(sw);
    _draggingBox = sw;
  }

  void clearDraggingBox() {
    _draggingBox = null;
  }

  void handleNodeDisposed(int nodeId) {
    _autoplayTimers.remove(nodeId)?.cancel();
    _anims.removeWhere((box, _) => box.nodeId == nodeId || box.isDisposed);
    if (_draggingBox?.nodeId == nodeId) {
      _draggingBox = null;
    }
  }

  double _mainViewportExtent(RenderSkylineBox sw, SetSwiperPropsOp props) {
    return props.vertical
        ? (sw.size.height > 0 ? sw.size.height : 150.0)
        : (sw.size.width > 0 ? sw.size.width : 375.0);
  }

  void handleDragUpdate(RenderSkylineBox sw, Offset step) {
    final st = sw.swiperState;
    if (st == null || sw.isDisposed) return;
    final double extent = _mainViewportExtent(sw, st.props);
    st.applyDragDelta(st.props.vertical ? step.dy : step.dx, sw.childCount, extent);
    sw.markNeedsPaint();
  }

  void handleRelease(RenderSkylineBox sw, Offset velocity) {
    final st = sw.swiperState;
    if (st == null || sw.isDisposed) return;
    final double extent = _mainViewportExtent(sw, st.props);
    final double vel = st.props.vertical ? velocity.dy : velocity.dx;
    final res = st.resolveRelease(sw.childCount, extent, vel);
    startEaseToZero(sw, res.animStartOffset, st.props.durationMs);
    if (res.changed) {
      pageController.onSwiperChanged?.call(sw.nodeId, res.nextIndex, 'touch');
    }
  }

  void handleIndicatorTap(RenderSkylineBox sw, Offset localPositionInPage) {
    final st = sw.swiperState;
    if (st == null || sw.isDisposed) return;
    final swRect = pageController.rectOfNodeInRoot(sw.nodeId);
    if (swRect == null) return;
    final int? tappedDot = sw.hitTestSwiperIndicatorDot(localPositionInPage - swRect.topLeft);
    if (tappedDot != null && tappedDot != st.currentIndex) {
      final double extent = _mainViewportExtent(sw, st.props);
      final double startOff = st.beginTransitionTo(tappedDot, sw.childCount, extent);
      startEaseToZero(sw, startOff, st.props.durationMs);
      pageController.onSwiperChanged?.call(sw.nodeId, tappedDot, 'touch');
    }
  }

  void handlePropsUpdated(
    RenderSkylineBox box,
    SetSwiperPropsOp? prev,
    SetSwiperPropsOp next, {
    required bool currentChanged,
  }) {
    if (box.isDisposed || box.swiperState == null) return;
    final st = box.swiperState!;
    if (currentChanged && _draggingBox != box) {
      final double mainSize = _mainViewportExtent(box, next);
      final double startOff = st.beginTransitionTo(next.current, box.childCount, mainSize);
      startEaseToZero(box, startOff, next.durationMs);
    }
    final bool autoplayChanged =
        prev == null || prev.autoplay != next.autoplay || prev.intervalMs != next.intervalMs;
    if (autoplayChanged) {
      _autoplayTimers.remove(box.nodeId)?.cancel();
      if (next.autoplay) {
        final int periodMs = math.max(300, next.intervalMs);
        _autoplayTimers[box.nodeId] = Timer.periodic(
          Duration(milliseconds: periodMs),
          (_) => _onAutoplayTick(box),
        );
      }
    }
  }

  void _onAutoplayTick(RenderSkylineBox box) {
    if (!isMounted() || box.isDisposed || box.swiperState == null) {
      _autoplayTimers.remove(box.nodeId)?.cancel();
      return;
    }
    if (_draggingBox == box) return;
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
    final double mainSize = _mainViewportExtent(box, curProps);
    final double startOff = curSt.beginTransitionTo(
      nextIdx,
      count,
      mainSize,
      forceForwardStep: curProps.circular,
    );
    startEaseToZero(box, startOff, curProps.durationMs);
    pageController.onSwiperChanged?.call(box.nodeId, nextIdx, 'autoplay');
  }

  void startEaseToZero(RenderSkylineBox sw, double fromOffset, int durationMs) {
    if (sw.isDisposed || sw.swiperState == null) return;
    if (fromOffset.abs() < 0.5 || durationMs <= 0) {
      sw.setSwiperDragOffset(0.0);
      _anims.remove(sw);
      return;
    }
    _anims[sw] = _SwiperDragAnim(
      fromOffset: fromOffset,
      durationSec: (durationMs / 1000.0).clamp(0.08, 1.5),
    );
    if (!_animTicker.isActive) {
      _lastElapsed = Duration.zero;
      _animTicker.start();
    }
  }

  void _onAnimTick(Duration elapsed) {
    final double dt = _lastElapsed == Duration.zero
        ? 0.016
        : ((elapsed - _lastElapsed).inMicroseconds / Duration.microsecondsPerSecond)
            .clamp(0.0, 0.05);
    _lastElapsed = elapsed;
    final done = <RenderSkylineBox>[];
    for (final entry in _anims.entries) {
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
      box.setSwiperDragOffset(anim.fromOffset * (1.0 - eased));
      if (t >= 1.0) {
        box.setSwiperDragOffset(0.0);
        done.add(box);
      }
    }
    for (final b in done) {
      _anims.remove(b);
    }
    if (_anims.isEmpty) {
      _animTicker.stop();
      _lastElapsed = Duration.zero;
    }
  }

  void dispose() {
    for (final timer in _autoplayTimers.values) {
      timer.cancel();
    }
    _autoplayTimers.clear();
    _anims.clear();
    _draggingBox = null;
    _animTicker.dispose();
  }
}
