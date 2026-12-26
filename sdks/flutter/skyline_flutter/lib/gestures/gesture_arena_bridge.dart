import 'dart:math' as math;
import 'dart:ui' show Offset;

/// Axis lock resolved by the Skyline gesture arena when nested vertical
/// `<scroll-view>` and horizontal `<swiper>` / `<scroll-view>` compete.
enum GestureAxisLock {
  undecided,
  horizontal,
  vertical,
}

/// Flutter-side gesture arbitrator resolving axis lock, tap vs drag, double-tap,
/// multi-pointer pinch scale, and edge-swipe-back priority without a UIKit touch overlay.
class SkylineGestureArbitrator {
  static const double dragSlop = 6.0;
  static const double edgeSwipeZonePx = 28.0;
  static const int doubleTapWindowMs = 300;
  static const double doubleTapSlopPx = 24.0;

  int? activePointerId;
  final Map<int, Offset> activePointers = <int, Offset>{};
  Offset downPosition = Offset.zero;
  Offset lastPosition = Offset.zero;
  int downTimestampMs = 0;
  int lastTimestampMs = 0;
  Offset velocityPxPerSec = Offset.zero;
  final List<({int timeMs, Offset pos})> _velocitySamples = <({int timeMs, Offset pos})>[];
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

  void begin(int pointerId, Offset pos, int nowMs, {required bool canEdgeSwipeBack}) {
    activePointers[pointerId] = pos;
    if (activePointers.length == 1) {
      activePointerId = pointerId;
      downPosition = pos;
      lastPosition = pos;
      downTimestampMs = nowMs;
      lastTimestampMs = nowMs;
      velocityPxPerSec = Offset.zero;
      _velocitySamples
        ..clear()
        ..add((timeMs: nowMs, pos: pos));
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
    }
  }

  /// Update pointer movement and return the incremental delta `(dx, dy)`.
  Offset update(int pointerId, Offset pos, int nowMs) {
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
    // Record non-zero moves (or update timestamp) in a 100ms sliding window so a
    // final 0-delta settle event right before PointerUp does not wipe fling velocity.
    if (delta.distanceSquared > 0.0001 || _velocitySamples.isEmpty) {
      _velocitySamples.add((timeMs: nowMs, pos: pos));
      while (_velocitySamples.length > 8) {
        _velocitySamples.removeAt(0);
      }
      while (_velocitySamples.length > 2 &&
          (nowMs - _velocitySamples.first.timeMs) > 100) {
        _velocitySamples.removeAt(0);
      }
    }
    if (_velocitySamples.length >= 2) {
      final first = _velocitySamples.first;
      final last = _velocitySamples.last;
      final int spanMs = last.timeMs - first.timeMs;
      if (spanMs >= 1) {
        final totalDelta = last.pos - first.pos;
        velocityPxPerSec = Offset(
          totalDelta.dx * 1000.0 / spanMs,
          totalDelta.dy * 1000.0 / spanMs,
        );
      }
    } else {
      final int dtMs = (nowMs - lastTimestampMs).clamp(1, 1000);
      velocityPxPerSec = Offset(delta.dx * 1000.0 / dtMs, delta.dy * 1000.0 / dtMs);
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
