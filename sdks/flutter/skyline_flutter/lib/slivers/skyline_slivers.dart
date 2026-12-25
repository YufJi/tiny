import 'dart:math' as math;

import '../core/render_op.dart';

/// Lazy window virtualizer for Skyline `<list-builder>` / `<grid-builder>` Slivers.
///
/// Tracks the visible index window `[first..last]` expanded by `cacheExtent` and
/// invokes `onMount` / `onUnmount` only for delta indices (matching WeChat's
/// `_ListViewMountChild` / `_GridViewMountChild` contract).
class SkylineSliverVirtualizer {
  SkylineSliverVirtualizer({
    required this.onMountChild,
    required this.onUnmountChild,
  });

  final void Function(int containerId, int index) onMountChild;
  final void Function(int containerId, int index) onUnmountChild;

  final Map<int, Set<int>> _mountedByContainer = <int, Set<int>>{};

  Set<int> mountedIndices(int containerId) =>
      Set<int>.unmodifiable(_mountedByContainer[containerId] ?? const <int>{});

  void updateViewport({
    required int containerId,
    required SetListBuilderPropsOp props,
    required double scrollOffset,
    required double viewportExtent,
    double cacheExtent = 250.0,
  }) {
    if (props.childCount <= 0) {
      disposeContainer(containerId);
      return;
    }
    final double itemExtent = props.defaultItemExtent > 1.0 ? props.defaultItemExtent : 64.0;
    final double startPx = math.max(0.0, scrollOffset - cacheExtent);
    final double endPx = scrollOffset + viewportExtent + cacheExtent;
    final int first = (startPx / itemExtent).floor().clamp(0, props.childCount - 1);
    final int last = (endPx / itemExtent).ceil().clamp(first, props.childCount - 1);

    final mounted = _mountedByContainer.putIfAbsent(containerId, () => <int>{});
    final desired = <int>{for (var i = first; i <= last; i++) i};

    for (final oldIdx in mounted.difference(desired).toList()..sort()) {
      mounted.remove(oldIdx);
      onUnmountChild(containerId, oldIdx);
    }
    for (final newIdx in desired.difference(mounted).toList()..sort()) {
      mounted.add(newIdx);
      onMountChild(containerId, newIdx);
    }
  }

  void disposeContainer(int containerId) {
    final mounted = _mountedByContainer.remove(containerId);
    if (mounted == null) return;
    for (final idx in mounted.toList()..sort()) {
      onUnmountChild(containerId, idx);
    }
  }

  void dispose() {
    for (final id in _mountedByContainer.keys.toList()) {
      disposeContainer(id);
    }
  }
}

/// Interactive paging controller for Skyline `<swiper>` boxes.
class SkylineSwiperState {
  SkylineSwiperState({required this.props, int? initialIndex})
    : currentIndex = initialIndex ?? props.current;

  SetSwiperPropsOp props;
  int currentIndex;
  double dragOffset = 0.0;

  int snapPage(int itemCount, double viewportExtent, double velocity) {
    if (itemCount <= 0) return 0;
    final double threshold = viewportExtent * 0.25;
    int target = currentIndex;
    if (dragOffset < -threshold || velocity < -300) {
      target = currentIndex + 1;
    } else if (dragOffset > threshold || velocity > 300) {
      target = currentIndex - 1;
    }
    if (props.circular) {
      target = ((target % itemCount) + itemCount) % itemCount;
    } else {
      target = target.clamp(0, itemCount - 1);
    }
    currentIndex = target;
    dragOffset = 0.0;
    return currentIndex;
  }
}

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
