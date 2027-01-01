import 'dart:math' as math;

import 'package:flutter/rendering.dart';

import '../protocol/engine_types.dart';
import 'box_decoration_painter.dart';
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
  Color _pageBackgroundColor = const Color(0xFFFFFFFF);
  Color _pageBackgroundColorTop = const Color(0xFFFFFFFF);
  Color _pageBackgroundColorBottom = const Color(0xFFFFFFFF);
  bool _pageBackgroundTextLight = false;
  bool _disableScroll = false;
  bool _enablePullDownRefresh = false;
  double _onReachBottomDistance = 50.0;
  double _pageRefresherPull = 0.0;
  bool _pageRefresherRefreshing = false;
  double _pageRefresherAnimPhase = 0.0;
  final LayerHandle<ClipRectLayer> _pageClipLayer = LayerHandle<ClipRectLayer>();
  final LayerHandle<TransformLayer> _pageTransformLayer = LayerHandle<TransformLayer>();

  @override
  bool get alwaysNeedsCompositing => true;

  RenderSkylineBox? get rootChild => _rootSkylineChild;
  int? get rootNodeId => _rootNodeId;
  bool get isDisposed => _disposed;
  double get pageScrollTop => _pageScrollTop;
  bool get disableScroll => _disableScroll;
  bool get enablePullDownRefresh => _enablePullDownRefresh;
  double get onReachBottomDistance => _onReachBottomDistance;
  double get pageRefresherPull => _pageRefresherPull;
  bool get pageRefresherRefreshing => _pageRefresherRefreshing;

  double get contentHeight {
    final c = _rootSkylineChild;
    if (c == null) return 0.0;
    return math.max(c.computedSize.height, c.computeScrollContentSize().height);
  }

  double get maxPageScrollTop {
    if (_rootSkylineChild == null || !hasSize) return 0.0;
    return math.max(0.0, contentHeight - size.height);
  }

  void applyPageVisualProps({
    required Color backgroundColor,
    required Color backgroundColorTop,
    required Color backgroundColorBottom,
    required bool backgroundTextLight,
    required bool disableScroll,
    required bool enablePullDownRefresh,
    required double onReachBottomDistance,
  }) {
    if (_disposed) return;
    _pageBackgroundColor = backgroundColor;
    _pageBackgroundColorTop = backgroundColorTop;
    _pageBackgroundColorBottom = backgroundColorBottom;
    _pageBackgroundTextLight = backgroundTextLight;
    _disableScroll = disableScroll;
    _enablePullDownRefresh = enablePullDownRefresh;
    _onReachBottomDistance = math.max(0.0, onReachBottomDistance);
    markNeedsPaint();
  }

  void setPageRefresherState({
    double? pullDistance,
    bool? refreshing,
    double? animPhase,
  }) {
    if (_disposed) return;
    bool changed = false;
    if (pullDistance != null && (pullDistance - _pageRefresherPull).abs() > 0.01) {
      _pageRefresherPull = pullDistance;
      changed = true;
    }
    if (refreshing != null && refreshing != _pageRefresherRefreshing) {
      _pageRefresherRefreshing = refreshing;
      changed = true;
    }
    if (animPhase != null && (animPhase - _pageRefresherAnimPhase).abs() > 0.005) {
      _pageRefresherAnimPhase = animPhase;
      changed = true;
    }
    if (changed) {
      markNeedsPaint();
    }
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

    rootChild.refreshScrollLayerRoles();
    _contentBoundary.layout(BoxConstraints.tight(rootChild.computedSize), parentUsesSize: true);
    final maxScroll = maxPageScrollTop;
    if (_pageScrollTop > maxScroll) {
      _pageScrollTop = maxScroll;
    }
    onLayoutUpdated?.call();
  }

  @override
  void applyPaintTransform(RenderBox child, Matrix4 transform) {
    final double dy = _pageRefresherPull - _pageScrollTop;
    if (dy.abs() > 0.01) {
      transform.translateByDouble(0.0, dy, 0.0, 1.0);
    }
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    final canvas = context.canvas;
    final Rect viewportRect = offset & size;
    canvas.drawRect(viewportRect, Paint()..color = _pageBackgroundColor);

    final double topReveal = math.max(0.0, _pageRefresherPull - _pageScrollTop);
    if (topReveal > 0.5) {
      final Rect topBand = Rect.fromLTWH(
        offset.dx,
        offset.dy,
        size.width,
        math.min(size.height, topReveal),
      );
      canvas.drawRect(topBand, Paint()..color = _pageBackgroundColorTop);
      if (_pageRefresherPull > 6.0) {
        canvas.save();
        canvas.clipRect(topBand);
        _paintPullDownDots(
          canvas,
          Offset(offset.dx, offset.dy - math.max(0.0, _pageScrollTop)),
          _pageRefresherPull,
        );
        canvas.restore();
      }
    }
    final double bottomOverscroll = _pageScrollTop - maxPageScrollTop;
    if (bottomOverscroll > 0.5) {
      final double revealH = math.min(size.height, bottomOverscroll);
      canvas.drawRect(
        Rect.fromLTWH(offset.dx, offset.dy + size.height - revealH, size.width, revealH),
        Paint()..color = _pageBackgroundColorBottom,
      );
    }

    if (_rootSkylineChild == null) return;
    final double snappedY = snapToPhysicalPixel(_pageRefresherPull - _pageScrollTop);
    _pageClipLayer.layer = context.pushClipRect(
      true,
      offset,
      Offset.zero & size,
      (PaintingContext ctx, Offset off) {
        _pageTransformLayer.layer = ctx.pushTransform(
          true,
          off,
          Matrix4.translationValues(0.0, snappedY, 0.0),
          (PaintingContext innerCtx, Offset innerOff) {
            innerCtx.paintChild(_contentBoundary, innerOff);
          },
          oldLayer: _pageTransformLayer.layer,
        );
      },
      clipBehavior: Clip.hardEdge,
      oldLayer: _pageClipLayer.layer,
    );
  }

  void _paintPullDownDots(Canvas canvas, Offset offset, double pullHeight) {
    const double dotRadius = 3.2;
    const double dotGap = 14.0;
    final double cx = offset.dx + size.width * 0.5;
    final double cy = offset.dy + math.min(pullHeight, 54.0) * 0.5;
    final Color baseColor = _pageBackgroundTextLight
        ? const Color(0xFFFFFFFF)
        : const Color(0xFF666666);
    final double progress = (pullHeight / 54.0).clamp(0.0, 1.0);
    for (var i = 0; i < 3; i++) {
      double alpha;
      if (_pageRefresherRefreshing) {
        final double wave = math.sin((_pageRefresherAnimPhase * 2.0 * math.pi) - i * 1.1);
        alpha = 0.28 + 0.65 * ((wave + 1.0) * 0.5);
      } else {
        alpha = (0.25 + 0.65 * progress).clamp(0.0, 0.9);
      }
      final double dx = cx + (i - 1) * dotGap;
      canvas.drawCircle(
        Offset(dx, cy),
        dotRadius,
        Paint()..color = baseColor.withValues(alpha: alpha),
      );
    }
  }

  @override
  bool hitTestSelf(Offset position) => true;

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) {
    return child?.hitTest(result, position: position) ?? false;
  }
}
