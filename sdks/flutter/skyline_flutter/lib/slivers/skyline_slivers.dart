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
    : currentIndex = initialIndex ?? props.current,
      lastCurrentSeq = props.currentSeq;

  SetSwiperPropsOp props;
  int currentIndex;
  int lastCurrentSeq;
  double dragOffset = 0.0;

  double slideExtent(double mainViewportExtent) {
    final double usable = math.max(
      1.0,
      mainViewportExtent - props.previousMargin - props.nextMargin,
    );
    final int multi = math.max(1, props.displayMultipleItems);
    return usable / multi;
  }

  int maxStartIndex(int itemCount) {
    if (itemCount <= 0) return 0;
    if (props.circular) return itemCount - 1;
    final int multi = math.max(1, props.displayMultipleItems);
    return math.max(0, itemCount - multi);
  }

  /// Apply a drag delta along the swiper's main axis with iOS-style rubber-band
  /// damping at the leading/trailing edges when `circular == false`.
  void applyDragDelta(double delta, int itemCount, double mainViewportExtent) {
    if (itemCount <= 1 || delta == 0.0) return;
    final double extent = slideExtent(mainViewportExtent);
    if (!props.circular) {
      final int maxIdx = maxStartIndex(itemCount);
      final double next = dragOffset + delta;
      if ((currentIndex <= 0 && next > 0.0) || (currentIndex >= maxIdx && next < 0.0)) {
        final double maxOver = extent * 0.42;
        dragOffset = (dragOffset + delta * 0.35).clamp(-maxOver, maxOver);
        return;
      }
    }
    dragOffset += delta;
  }

  /// Resolve the target slide on pointer release and return the exact starting
  /// `dragOffset` from which to ease smoothly to `0.0` with zero visual jump.
  ({int nextIndex, double animStartOffset, bool changed}) resolveRelease(
    int itemCount,
    double mainViewportExtent,
    double velocity,
  ) {
    if (itemCount <= 1) {
      return (nextIndex: 0, animStartOffset: dragOffset, changed: false);
    }
    final double extent = slideExtent(mainViewportExtent);
    final double threshold = extent * 0.25;
    int step = 0;
    if (dragOffset.abs() >= extent * 0.5) {
      step = (-dragOffset / extent).round();
    } else if (dragOffset < -threshold || velocity < -300.0) {
      step = 1;
    } else if (dragOffset > threshold || velocity > 300.0) {
      step = -1;
    }

    int nextIdx;
    int appliedStep;
    if (props.circular) {
      nextIdx = ((currentIndex + step) % itemCount + itemCount) % itemCount;
      appliedStep = step;
    } else {
      final int maxIdx = maxStartIndex(itemCount);
      nextIdx = (currentIndex + step).clamp(0, maxIdx);
      appliedStep = nextIdx - currentIndex;
    }

    final bool changed = nextIdx != currentIndex;
    final double animStart = dragOffset + appliedStep * extent;
    currentIndex = nextIdx;
    dragOffset = animStart;
    return (nextIndex: nextIdx, animStartOffset: animStart, changed: changed);
  }

  /// Prepare a smooth transition from [currentIndex] to [targetIndex] by
  /// updating [currentIndex] and returning the signed starting [dragOffset]
  /// to animate back to `0.0`.
  double beginTransitionTo(
    int targetIndex,
    int itemCount,
    double mainViewportExtent, {
    bool forceForwardStep = false,
  }) {
    if (itemCount <= 1) {
      currentIndex = 0;
      dragOffset = 0.0;
      return 0.0;
    }
    final int maxIdx = maxStartIndex(itemCount);
    final int clamped = props.circular
        ? ((targetIndex % itemCount) + itemCount) % itemCount
        : targetIndex.clamp(0, maxIdx);
    if (clamped == currentIndex && !forceForwardStep) {
      return dragOffset;
    }
    final double extent = slideExtent(mainViewportExtent);
    int step;
    if (forceForwardStep && props.circular) {
      step = 1;
    } else if (props.circular) {
      final int fwd = (clamped - currentIndex + itemCount) % itemCount;
      final int bwd = (currentIndex - clamped + itemCount) % itemCount;
      step = fwd <= bwd ? fwd : -bwd;
    } else {
      step = clamped - currentIndex;
    }
    currentIndex = clamped;
    dragOffset = dragOffset + step * extent;
    return dragOffset;
  }

  int snapPage(int itemCount, double viewportExtent, double velocity) {
    final res = resolveRelease(itemCount, viewportExtent, velocity);
    dragOffset = 0.0;
    return res.nextIndex;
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
