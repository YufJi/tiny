import 'dart:ui' show Offset;

/// Axis lock resolved by the Skyline gesture arena when nested vertical
/// `<scroll-view>` and horizontal `<swiper>` / `<scroll-view>` compete.
enum GestureAxisLock {
  undecided,
  horizontal,
  vertical,
}

/// Lightweight Flutter-side gesture arbitrator resolving axis lock, tap vs drag,
/// double-tap, and edge-swipe-back priority without a UIKit touch overlay.
class SkylineGestureArbitrator {
  static const double dragSlop = 6.0;
  static const double edgeSwipeZonePx = 28.0;

  int? activePointerId;
  Offset downPosition = Offset.zero;
  Offset lastPosition = Offset.zero;
  int downTimestampMs = 0;
  int lastTimestampMs = 0;
  Offset velocityPxPerSec = Offset.zero;
  GestureAxisLock axisLock = GestureAxisLock.undecided;
  bool movedBeyondSlop = false;
  bool edgeSwipeEligible = false;

  void begin(int pointerId, Offset pos, int nowMs, {required bool canEdgeSwipeBack}) {
    activePointerId = pointerId;
    downPosition = pos;
    lastPosition = pos;
    downTimestampMs = nowMs;
    lastTimestampMs = nowMs;
    velocityPxPerSec = Offset.zero;
    axisLock = GestureAxisLock.undecided;
    movedBeyondSlop = false;
    edgeSwipeEligible = canEdgeSwipeBack && pos.dx <= edgeSwipeZonePx;
  }

  /// Update pointer movement and return the incremental delta `(dx, dy)`.
  Offset update(int pointerId, Offset pos, int nowMs) {
    if (activePointerId != pointerId) return Offset.zero;
    final delta = pos - lastPosition;
    final int dtMs = (nowMs - lastTimestampMs).clamp(1, 1000);
    velocityPxPerSec = Offset(delta.dx * 1000.0 / dtMs, delta.dy * 1000.0 / dtMs);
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

  void reset() {
    activePointerId = null;
    axisLock = GestureAxisLock.undecided;
    movedBeyondSlop = false;
    edgeSwipeEligible = false;
    velocityPxPerSec = Offset.zero;
  }
}
