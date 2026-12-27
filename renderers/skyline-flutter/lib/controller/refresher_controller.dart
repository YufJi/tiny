import 'package:flutter/scheduler.dart';

import '../interaction/refresher_state.dart';
import '../interaction/scroll_physics.dart';
import '../protocol/engine_types.dart';
import '../rendering/render_skyline_box.dart';
import 'skyline_page_controller.dart';

/// Drives `<scroll-view refresher-enabled>` pull damping, threshold reach,
/// refreshing 3-dot blink animation, programmatic open, and restore/abort transitions.
class SkylineRefresherController {
  SkylineRefresherController({
    required TickerProvider vsync,
    required this.pageController,
  }) {
    _animController = SkylineScrollFlingController(
      vsync: vsync,
      onStep: _onAnimStep,
      onDone: _onAnimDone,
    );
    _blinkTicker = vsync.createTicker(_onBlinkTick);
  }

  SkylinePageController pageController;
  late final SkylineScrollFlingController _animController;
  late final Ticker _blinkTicker;

  RenderSkylineBox? _animBox;
  bool _animEmitPulling = false;
  VoidCallback? _animOnComplete;
  final Set<RenderSkylineBox> _refreshingBoxes = <RenderSkylineBox>{};

  void _onAnimStep(double pullDist) {
    final sv = _animBox;
    if (sv == null || sv.isDisposed) {
      _animController.stop();
      return;
    }
    sv.setRefresherPull(pullDist);
    if (_animEmitPulling) {
      pageController.onRefresherEvent?.call(
        sv.nodeId,
        tinySkylineEvtRefresherPulling,
        sv.refresherPullDistance,
      );
    }
  }

  void _onAnimDone() {
    final cb = _animOnComplete;
    _animOnComplete = null;
    _animEmitPulling = false;
    cb?.call();
  }

  void _onBlinkTick(Duration elapsed) {
    _refreshingBoxes.removeWhere(
      (b) => b.isDisposed || b.refresherState != SkylineRefresherState.refreshing,
    );
    if (_refreshingBoxes.isEmpty) {
      _blinkTicker.stop();
      return;
    }
    final double phase = (elapsed.inMilliseconds % 900) / 900.0;
    for (final b in _refreshingBoxes) {
      b.setRefresherAnimPhase(phase);
    }
  }

  void _syncBlinkTicker() {
    _refreshingBoxes.removeWhere(
      (b) => b.isDisposed || b.refresherState != SkylineRefresherState.refreshing,
    );
    if (_refreshingBoxes.isNotEmpty) {
      if (!_blinkTicker.isActive) _blinkTicker.start();
    } else if (_blinkTicker.isActive) {
      _blinkTicker.stop();
    }
  }

  /// Attempt to consume a vertical drag delta for pull-to-refresh.
  /// Returns `true` if the refresher state machine handled the delta.
  bool tryConsumeVerticalDelta(RenderSkylineBox sv, double delta) {
    final sp = sv.scrollProps;
    if (sp == null || !sp.refresherEnabled || !sp.scrollY) return false;

    final double threshold = effectiveRefresherThreshold(sp);
    final bool isPullingOrReached =
        sv.refresherState == SkylineRefresherState.pulling ||
        sv.refresherState == SkylineRefresherState.reached;

    if (sv.refresherState == SkylineRefresherState.refreshing && delta > 10.0) {
      close(sv, emitRestore: true);
      return true;
    }

    final bool shouldConsume = sv.refresherState != SkylineRefresherState.restoring &&
        sv.refresherState != SkylineRefresherState.aborting &&
        ((sv.scrollTop <= 0.01 && delta < 0.0) ||
            isPullingOrReached ||
            sv.refresherState == SkylineRefresherState.refreshing);
    if (!shouldConsume) return false;

    if (_animBox == sv && _animController.isActive) {
      _animController.stop();
    }
    final double nextPull = computeNextRefresherPullDistance(
      sp: sp,
      currentOffset: sv.refresherPullDistance,
      fingerDy: -delta,
      viewportHeight: sv.size.height,
    );
    SkylineRefresherState? nextState;
    if (sv.refresherState != SkylineRefresherState.refreshing) {
      if (nextPull <= 0.01) {
        nextState = SkylineRefresherState.idle;
      } else {
        nextState = nextPull >= threshold
            ? SkylineRefresherState.reached
            : SkylineRefresherState.pulling;
      }
      sv.setRefresherPull(nextPull, state: nextState);
      pageController.onRefresherEvent?.call(
        sv.nodeId,
        tinySkylineEvtRefresherPulling,
        nextPull,
      );
    } else {
      sv.setRefresherPull(nextPull);
    }
    return true;
  }

  /// Handle pointer release on a scroll-view that may be in a refresher state.
  /// Returns `true` if refresher handling owned the release.
  bool handleRelease(RenderSkylineBox sv) {
    final sp = sv.scrollProps;
    if (sp == null) return false;
    if (sv.refresherState == SkylineRefresherState.reached) {
      enterRefreshing(sv);
      return true;
    }
    if (sv.refresherState == SkylineRefresherState.pulling) {
      close(sv, emitRestore: false);
      return true;
    }
    if (sv.refresherState == SkylineRefresherState.refreshing) {
      final double threshold = effectiveRefresherThreshold(sp);
      if ((sv.refresherPullDistance - threshold).abs() > 1.0) {
        _animBox = sv;
        _animEmitPulling = false;
        _animOnComplete = null;
        _animController.startEaseTo(
          from: sv.refresherPullDistance,
          target: threshold,
          duration: const Duration(milliseconds: 250),
        );
      }
      return true;
    }
    return false;
  }

  void handleCancel(RenderSkylineBox sv) {
    if (sv.refresherState == SkylineRefresherState.pulling ||
        sv.refresherState == SkylineRefresherState.reached) {
      close(sv, emitRestore: false);
    }
  }

  void programmaticOpen(RenderSkylineBox sv) {
    final sp = sv.scrollProps;
    if (sp == null || !sp.refresherEnabled) return;
    if (sv.refresherState == SkylineRefresherState.refreshing ||
        sv.refresherState == SkylineRefresherState.pulling) {
      return;
    }
    final double threshold = effectiveRefresherThreshold(sp);
    sv.refresherState = SkylineRefresherState.pulling;
    _animBox = sv;
    _animEmitPulling = true;
    _animOnComplete = () => enterRefreshing(sv);
    _animController.startEaseTo(
      from: sv.refresherPullDistance,
      target: threshold,
      duration: const Duration(milliseconds: 300),
    );
  }

  void enterRefreshing(RenderSkylineBox sv) {
    final sp = sv.scrollProps;
    if (sv.isDisposed || sp == null) return;
    final double threshold = effectiveRefresherThreshold(sp);
    final double dy = sv.refresherPullDistance;
    sv.refresherState = SkylineRefresherState.refreshing;
    _refreshingBoxes.add(sv);
    _syncBlinkTicker();
    pageController.onRefresherTriggered?.call(sv.nodeId);
    pageController.onRefresherEvent?.call(sv.nodeId, tinySkylineEvtRefresherRefresh, dy);
    _animBox = sv;
    _animEmitPulling = false;
    _animOnComplete = null;
    _animController.startEaseTo(
      from: sv.refresherPullDistance,
      target: threshold,
      duration: const Duration(milliseconds: 250),
    );
  }

  void close(RenderSkylineBox sv, {required bool emitRestore}) {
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
    _syncBlinkTicker();
    pageController.onRefresherEvent?.call(
      sv.nodeId,
      emitRestore ? tinySkylineEvtRefresherRestore : tinySkylineEvtRefresherAbort,
      dy,
    );
    _animBox = sv;
    _animEmitPulling = false;
    _animOnComplete = () {
      if (!sv.isDisposed) {
        sv.setRefresherPull(0.0, state: SkylineRefresherState.idle);
      }
    };
    _animController.startEaseTo(
      from: sv.refresherPullDistance,
      target: 0.0,
      duration: Duration(milliseconds: emitRestore ? 200 : 250),
    );
  }

  void handleNodeDisposed(int nodeId) {
    _refreshingBoxes.removeWhere((b) => b.nodeId == nodeId || b.isDisposed);
    if (_animBox?.nodeId == nodeId) {
      _animController.stop();
      _animBox = null;
      _animOnComplete = null;
    }
    _syncBlinkTicker();
  }

  void dispose() {
    _refreshingBoxes.clear();
    _animBox = null;
    _animOnComplete = null;
    _blinkTicker.dispose();
    _animController.dispose();
  }
}
