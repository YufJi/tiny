import 'dart:math' as math;

import 'package:flutter/rendering.dart';

import '../protocol/engine_types.dart';
import 'render_skyline_box.dart';

class _SkylineScrollBoundary extends RenderProxyBox {
  @override
  bool get isRepaintBoundary => true;
}

/// Viewport root `RenderBox` that hosts the active Skyline page's root [RenderSkylineBox]
/// inside a dedicated GPU `RepaintBoundary` so page scrolling translates a cached GPU
/// `OffsetLayer` via `TransformLayer` without repainting any descendant nodes.
class RenderSkylineRootBox extends RenderBox
    with RenderObjectWithChildMixin<RenderBox> {
  RenderSkylineRootBox({
    required this.lookupNode,
    required this.calculateLayout,
    this.onLayoutUpdated,
  }) : _contentBoundary = _SkylineScrollBoundary() {
    child = _contentBoundary;
  }

  final RenderSkylineBox? Function(int nodeId) lookupNode;
  SkylineLayoutCalculator calculateLayout;
  VoidCallback? onLayoutUpdated;

  final _SkylineScrollBoundary _contentBoundary;
  RenderSkylineBox? _rootSkylineChild;
  int? _rootNodeId;
  bool _disposed = false;
  double _pageScrollTop = 0.0;
  final LayerHandle<ClipRectLayer> _pageClipLayer = LayerHandle<ClipRectLayer>();
  final LayerHandle<TransformLayer> _pageTransformLayer = LayerHandle<TransformLayer>();

  @override
  bool get alwaysNeedsCompositing => true;

  RenderSkylineBox? get rootChild => _rootSkylineChild;
  int? get rootNodeId => _rootNodeId;
  bool get isDisposed => _disposed;
  double get pageScrollTop => _pageScrollTop;

  double get maxPageScrollTop {
    final c = _rootSkylineChild;
    if (c == null || !hasSize) return 0.0;
    final contentH = math.max(c.computedSize.height, c.computeScrollContentSize().height);
    return math.max(0.0, contentH - size.height);
  }

  void setPageScrollTop(double next, {bool clamp = true}) {
    if (_disposed) return;
    final target = clamp ? next.clamp(0.0, maxPageScrollTop) : next;
    if ((target - _pageScrollTop).abs() > 0.01) {
      _pageScrollTop = target;
      markNeedsPaint();
      onLayoutUpdated?.call();
    }
  }

  void setRoot(int? nodeId, RenderSkylineBox? rootBox) {
    if (_disposed) return;
    if (_rootNodeId == nodeId && _rootSkylineChild == rootBox) return;
    _rootNodeId = nodeId;
    _rootSkylineChild = rootBox;
    _contentBoundary.child = rootBox;
    markNeedsLayout();
  }

  @override
  void dispose() {
    if (_disposed) return;
    _disposed = true;
    _contentBoundary.child = null;
    _rootSkylineChild = null;
    _pageClipLayer.layer = null;
    _pageTransformLayer.layer = null;
    child = null;
    super.dispose();
  }

  @override
  void performLayout() {
    final double availW = constraints.maxWidth.isFinite ? constraints.maxWidth : 375.0;
    final double availH = constraints.maxHeight.isFinite ? constraints.maxHeight : 667.0;
    size = constraints.constrain(Size(availW, availH));

    final rootId = _rootNodeId;
    final rootChild = _rootSkylineChild;
    if (rootId == null || rootChild == null) {
      _contentBoundary.layout(BoxConstraints.tight(Size.zero), parentUsesSize: true);
      return;
    }

    final rects = calculateLayout(rootId, availW, availH);
    final dirtyParents = <RenderSkylineBox>{};
    for (final rect in rects) {
      final node = lookupNode(rect.nodeId);
      if (node == null) continue;
      final nextOffset = Offset(rect.left, rect.top);
      final nextSize = Size(rect.width, rect.height);
      if (node.computedOffset != nextOffset || node.computedSize != nextSize) {
        final parent = node.parent;
        if (parent is RenderSkylineBox) dirtyParents.add(parent);
      }
      node.computedOffset = nextOffset;
      node.computedSize = nextSize;
    }
    if (dirtyParents.isNotEmpty) {
      invokeLayoutCallback<BoxConstraints>((BoxConstraints _) {
        for (final parent in dirtyParents) {
          parent.markNeedsLayout();
        }
      });
    }

    _contentBoundary.layout(BoxConstraints.tight(rootChild.computedSize), parentUsesSize: true);
    final maxScroll = maxPageScrollTop;
    if (_pageScrollTop > maxScroll) {
      _pageScrollTop = maxScroll;
    }
    onLayoutUpdated?.call();
  }

  @override
  void applyPaintTransform(RenderBox child, Matrix4 transform) {
    if (_pageScrollTop.abs() > 0.01) {
      transform.translateByDouble(0.0, -_pageScrollTop, 0.0, 1.0);
    }
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    if (_rootSkylineChild == null) return;
    if (_pageScrollTop.abs() > 0.01) {
      _pageClipLayer.layer = context.pushClipRect(
        true,
        offset,
        Offset.zero & size,
        (PaintingContext ctx, Offset off) {
          _pageTransformLayer.layer = ctx.pushTransform(
            true,
            off,
            Matrix4.translationValues(0.0, -_pageScrollTop, 0.0),
            (PaintingContext innerCtx, Offset innerOff) {
              innerCtx.paintChild(_contentBoundary, innerOff);
            },
            oldLayer: _pageTransformLayer.layer,
          );
        },
        oldLayer: _pageClipLayer.layer,
      );
    } else {
      _pageClipLayer.layer = null;
      _pageTransformLayer.layer = null;
      context.paintChild(_contentBoundary, offset);
    }
  }

  @override
  bool hitTestSelf(Offset position) => true;

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) {
    return child?.hitTest(result, position: position) ?? false;
  }
}
