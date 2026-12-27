import 'dart:math' as math;

import '../protocol/render_op_types.dart';
import '../protocol/render_ops.dart';

/// Pull-to-refresh state machine for `<scroll-view refresher-enabled>` matching
/// WeChat 3.17.5 & Tiny WebView's `pull-down-refresher`.
enum SkylineRefresherState {
  idle,
  pulling,
  reached,
  refreshing,
  aborting,
  restoring,
}

/// WeChat 3.17.5 & Tiny WebView fix the default black/white refresher threshold
/// and resting height to 55px regardless of `refresher-threshold`.
double effectiveRefresherThreshold(SetScrollPropsOp sp) {
  if (sp.refresherDefaultStyle != RefresherDefaultStyle.none) {
    return 55.0;
  }
  return sp.refresherThreshold > 0 ? sp.refresherThreshold : 55.0;
}

/// Compute the next damped refresher pull distance for a vertical drag delta
/// (`fingerDy > 0` when dragging downward).
double computeNextRefresherPullDistance({
  required SetScrollPropsOp sp,
  required double currentOffset,
  required double fingerDy,
  required double viewportHeight,
}) {
  final double threshold = effectiveRefresherThreshold(sp);
  final double vpH = math.max(viewportHeight, 1.0);
  final double damping = fingerDy > 0
      ? 0.52 * math.pow(1.0 - (currentOffset / vpH).clamp(0.0, 1.0), 2)
      : 1.0;
  final double maxPull = sp.refresherDefaultStyle != RefresherDefaultStyle.none
      ? 105.0
      : math.max(threshold * 1.8, 120.0);
  return (currentOffset + fingerDy * damping).clamp(0.0, maxPull);
}
