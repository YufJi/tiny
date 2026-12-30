import 'dart:math' as math;

import 'package:flutter/gestures.dart';

/// Axis lock resolved by the Skyline gesture arena when nested vertical
/// `<scroll-view>` and horizontal `<swiper>` / `<scroll-view>` compete.
enum GestureAxisLock {
  undecided,
  horizontal,
  vertical,
}

/// Flutter-side gesture arbitrator resolving axis lock, tap vs drag, double-tap,
/// multi-pointer pinch scale, and edge-swipe-back priority without a UIKit touch overlay.
///
/// Uses Flutter's quadratic [LeastSquaresSolver] polynomial velocity fit over a
/// 100ms microsecond-precision window, matching Flutter's `VelocityTracker`
/// smoothness on 120Hz ProMotion displays without requiring a live `GestureBinding`.
class SkylineGestureArbitrator {
  static const double dragSlop = 6.0;
  static const double edgeSwipeZonePx = 28.0;
  static const int doubleTapWindowMs = 300;
  static const double doubleTapSlopPx = 24.0;
  static const int _maxVelocitySamples = 20;
  static const int _velocityHorizonUs = 100000; // 100ms
  static const int _assumeStoppedUs = 40000; // 40ms gap resets fit window
  static const double _maxFlingVelocity = 8000.0;

  int? activePointerId;
  final Map<int, Offset> activePointers = <int, Offset>{};
  Offset downPosition = Offset.zero;
  Offset lastPosition = Offset.zero;
  int downTimestampMs = 0;
  int lastTimestampMs = 0;
  Offset velocityPxPerSec = Offset.zero;
  final List<({int timeUs, Offset pos})> _velocitySamples =
      <({int timeUs, Offset pos})>[];
  GestureAxisLock axisLock = GestureAxisLock.undecided;
  bool movedBeyondSlop = false;
  bool edgeSwipeEligible = false;

  // Multi-pointer pinch scale state
  double _initialSpan = 0.0;
  double currentScale = 1.0;
  Offset focalPoint = Offset.zero;

  // Double-tap tracking
  int _lastTapUpMs = 0;
  Offset _lastTapUpPos = Offset.zero;
  bool isDoubleTap = false;

  int get pointerCount => activePointers.length;

  void begin(
    int pointerId,
    Offset pos,
    int nowMs, {
    required bool canEdgeSwipeBack,
    Duration? timestamp,
  }) {
    activePointers[pointerId] = pos;
    if (activePointers.length == 1) {
      final int nowUs = timestamp?.inMicroseconds ?? (nowMs * 1000);
      activePointerId = pointerId;
      downPosition = pos;
      lastPosition = pos;
      downTimestampMs = nowMs;
      lastTimestampMs = nowMs;
      velocityPxPerSec = Offset.zero;
      _velocitySamples
        ..clear()
        ..add((timeUs: nowUs, pos: pos));
      axisLock = GestureAxisLock.undecided;
      movedBeyondSlop = false;
      edgeSwipeEligible = canEdgeSwipeBack && pos.dx <= edgeSwipeZonePx;
      _initialSpan = 0.0;
      currentScale = 1.0;
      focalPoint = pos;
      isDoubleTap = false;
    } else if (activePointers.length >= 2) {
      _initialSpan = _computeSpan();
      currentScale = 1.0;
      focalPoint = _computeFocal();
      movedBeyondSlop = true;
      // Multi-touch pinch should never inherit single-finger fling velocity.
      velocityPxPerSec = Offset.zero;
      _velocitySamples.clear();
    }
  }

  /// Update pointer movement and return the incremental delta `(dx, dy)`.
  Offset update(int pointerId, Offset pos, int nowMs, {Duration? timestamp}) {
    if (!activePointers.containsKey(pointerId)) return Offset.zero;
    activePointers[pointerId] = pos;

    if (activePointers.length >= 2) {
      final span = _computeSpan();
      if (_initialSpan > 1.0 && span > 0.0) {
        currentScale = (span / _initialSpan).clamp(0.1, 10.0);
      }
      focalPoint = _computeFocal();
    }

    if (activePointerId != pointerId) return Offset.zero;
    final delta = pos - lastPosition;
    final int nowUs = timestamp?.inMicroseconds ?? (nowMs * 1000);
    if (delta.distanceSquared > 0.0001 || _velocitySamples.isEmpty) {
      if (_velocitySamples.isNotEmpty &&
          (nowUs - _velocitySamples.last.timeUs) > _assumeStoppedUs) {
        _velocitySamples.clear();
      }
      _velocitySamples.add((timeUs: nowUs, pos: pos));
      while (_velocitySamples.length > _maxVelocitySamples) {
        _velocitySamples.removeAt(0);
      }
      while (_velocitySamples.length > 2 &&
          (nowUs - _velocitySamples.first.timeUs) > _velocityHorizonUs) {
        _velocitySamples.removeAt(0);
      }
      velocityPxPerSec = _estimateVelocity();
    }
    lastPosition = pos;
    lastTimestampMs = nowMs;

    final total = pos - downPosition;
    if (!movedBeyondSlop && total.distance > dragSlop) {
      movedBeyondSlop = true;
      axisLock = total.dx.abs() >= total.dy.abs()
          ? GestureAxisLock.horizontal
          : GestureAxisLock.vertical;
    }
    return delta;
  }

  Offset _estimateVelocity() {
    final int n = _velocitySamples.length;
    if (n < 2) return Offset.zero;
    final newest = _velocitySamples.last;
    final first = _velocitySamples.first;
    final double totalDtSec = (newest.timeUs - first.timeUs) / 1000000.0;
    if (totalDtSec <= 1e-4) return Offset.zero;
    final Offset totalDiff = newest.pos - first.pos;
    final Offset avgVel = Offset(totalDiff.dx / totalDtSec, totalDiff.dy / totalDtSec);

    Offset clampVel(double vx, double vy) {
      final double cx = vx.isFinite ? vx.clamp(-_maxFlingVelocity, _maxFlingVelocity) : 0.0;
      final double cy = vy.isFinite ? vy.clamp(-_maxFlingVelocity, _maxFlingVelocity) : 0.0;
      return Offset(cx, cy);
    }

    if (n == 2 || totalDtSec < 0.008) {
      return clampVel(avgVel.dx, avgVel.dy);
    }

    final xs = List<double>.filled(n, 0.0);
    final ys = List<double>.filled(n, 0.0);
    final times = List<double>.filled(n, 0.0);
    final weights = List<double>.filled(n, 1.0);
    for (var i = 0; i < n; i++) {
      final s = _velocitySamples[i];
      // Negative age in seconds relative to newest sample so c1 is velocity at t = 0.
      times[i] = (s.timeUs - newest.timeUs) / 1000000.0;
      xs[i] = s.pos.dx;
      ys[i] = s.pos.dy;
    }
    final PolynomialFit? fitX = LeastSquaresSolver(times, xs, weights).solve(2);
    final PolynomialFit? fitY = LeastSquaresSolver(times, ys, weights).solve(2);
    if (fitX != null &&
        fitY != null &&
        fitX.coefficients.length >= 2 &&
        fitY.coefficients.length >= 2) {
      final double vx = fitX.coefficients[1];
      final double vy = fitY.coefficients[1];
      if (vx.isFinite && vy.isFinite) {
        // Guard against clustered emulator mouse timestamps exploding the degree-2 derivative.
        final double maxReasonableX = math.max(avgVel.dx.abs() * 2.5, 400.0);
        final double maxReasonableY = math.max(avgVel.dy.abs() * 2.5, 400.0);
        return clampVel(
          vx.clamp(-maxReasonableX, maxReasonableX),
          vy.clamp(-maxReasonableY, maxReasonableY),
        );
      }
    }
    return clampVel(avgVel.dx, avgVel.dy);
  }

  /// Finalize a pointer release and evaluate double-tap when no drag occurred.
  bool endPointer(int pointerId, Offset pos, int nowMs) {
    activePointers.remove(pointerId);
    bool doubleTapped = false;
    if (!movedBeyondSlop && activePointers.isEmpty) {
      if (_lastTapUpMs > 0 &&
          (nowMs - _lastTapUpMs) <= doubleTapWindowMs &&
          (pos - _lastTapUpPos).distance <= doubleTapSlopPx) {
        doubleTapped = true;
        _lastTapUpMs = 0;
      } else {
        _lastTapUpMs = nowMs;
        _lastTapUpPos = pos;
      }
    }
    isDoubleTap = doubleTapped;
    if (activePointers.isEmpty) {
      reset();
    } else if (activePointerId == pointerId) {
      final nextEntry = activePointers.entries.first;
      activePointerId = nextEntry.key;
      lastPosition = nextEntry.value;
      // Clear samples from the lifted pointer so pointer handoff cannot spike velocity.
      velocityPxPerSec = Offset.zero;
      _velocitySamples.clear();
    }
    return doubleTapped;
  }

  double _computeSpan() {
    if (activePointers.length < 2) return 0.0;
    final pts = activePointers.values.toList(growable: false);
    return (pts[0] - pts[1]).distance;
  }

  Offset _computeFocal() {
    if (activePointers.isEmpty) return Offset.zero;
    double sx = 0.0;
    double sy = 0.0;
    for (final p in activePointers.values) {
      sx += p.dx;
      sy += p.dy;
    }
    final n = math.max(1, activePointers.length);
    return Offset(sx / n, sy / n);
  }

  void reset() {
    activePointerId = null;
    activePointers.clear();
    axisLock = GestureAxisLock.undecided;
    movedBeyondSlop = false;
    edgeSwipeEligible = false;
    _initialSpan = 0.0;
    currentScale = 1.0;
    velocityPxPerSec = Offset.zero;
    _velocitySamples.clear();
  }
}
