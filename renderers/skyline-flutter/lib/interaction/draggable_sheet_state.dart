import '../protocol/render_ops.dart';

/// Interactive detent/snap state for Skyline `<draggable-sheet>` boxes.
class SkylineDraggableSheetState {
  SkylineDraggableSheetState({required this.props})
    : currentSize = props.initialChildSize.clamp(props.minChildSize, props.maxChildSize);

  SetDraggableSheetPropsOp props;
  double currentSize;

  double applyDragDelta(double dy, double viewportHeight) {
    if (viewportHeight <= 0) return currentSize;
    final double deltaFraction = -dy / viewportHeight;
    currentSize = (currentSize + deltaFraction).clamp(props.minChildSize, props.maxChildSize);
    return currentSize;
  }

  double snapIfEnabled() {
    if (!props.snap) return currentSize;
    final detents = <double>[
      props.minChildSize,
      props.initialChildSize.clamp(props.minChildSize, props.maxChildSize),
      props.maxChildSize,
    ];
    double best = detents.first;
    double bestDist = (currentSize - best).abs();
    for (final d in detents.skip(1)) {
      final dist = (currentSize - d).abs();
      if (dist < bestDist) {
        best = d;
        bestDist = dist;
      }
    }
    currentSize = best;
    return currentSize;
  }
}
