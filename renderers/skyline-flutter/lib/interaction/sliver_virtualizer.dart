import 'dart:math' as math;

import '../protocol/render_ops.dart';

/// Lazy window virtualizer for Skyline `<list-builder>` / `<grid-builder>` Slivers.
///
/// Tracks the visible index window `[first..last]` expanded by `cacheExtent` and
/// invokes `onMountChild` / `onUnmountChild` only for delta indices.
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
