import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';

import '../core/ffi_bindings.dart';
import '../core/render_op.dart';
import '../slivers/skyline_slivers.dart';
import 'render_skyline_image.dart';
import 'render_skyline_text.dart';

/// Callback invoked by [RenderSkylineRootBox.performLayout] to execute
/// Rust `float-pigment-forest` layout on the Flutter UI thread.
typedef SkylineLayoutCalculator =
    List<SkylineLayoutRect> Function(int rootNodeId, double availWidth, double availHeight);

class SkylineBoxParentData extends ContainerBoxParentData<RenderSkylineBox> {}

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

/// Persistent Flutter `RenderBox` backing one Skyline ShadowNode (ADR-0036).
///
/// Mutated directly by decoded binary `RenderOp`s without going through Flutter's
/// declarative Widget rebuild/diff cycle. Fast-path `opacity` and `transform`
/// mutations push GPU `OpacityLayer` / `TransformLayer` directly.
class RenderSkylineBox extends RenderBox
    with
        ContainerRenderObjectMixin<RenderSkylineBox, SkylineBoxParentData>,
        RenderBoxContainerDefaultsMixin<RenderSkylineBox, SkylineBoxParentData> {
  RenderSkylineBox({
    required this.nodeId,
    required this.kind,
    required this.imageCache,
    this.onImageMetrics,
  });

  final int nodeId;
  final RenderNodeKind kind;
  final SkylineImageCache imageCache;
  final void Function(int nodeId, double natW, double natH)? onImageMetrics;

  // Layout geometry computed by Rust float-pigment-forest.
  Size computedSize = Size.zero;
  Offset computedOffset = Offset.zero;

  // Visual / compositing state updated incrementally by RenderOps.
  bool visible = true;
  PointerEventsMode pointerEvents = PointerEventsMode.auto;
  double _opacity = 1.0;
  List<double> _transformMatrix = const <double>[1, 0, 0, 1, 0, 0];
  RgbaColor backgroundColor = const RgbaColor(0, 0, 0, 0);
  List<double> borderRadius = const <double>[0, 0, 0, 0];
  List<BorderEdgeOp> borders = const <BorderEdgeOp>[
    BorderEdgeOp(width: 0, style: BorderLineStyle.none, color: RgbaColor(0, 0, 0, 0)),
    BorderEdgeOp(width: 0, style: BorderLineStyle.none, color: RgbaColor(0, 0, 0, 0)),
    BorderEdgeOp(width: 0, style: BorderLineStyle.none, color: RgbaColor(0, 0, 0, 0)),
    BorderEdgeOp(width: 0, style: BorderLineStyle.none, color: RgbaColor(0, 0, 0, 0)),
  ];
  bool clipOverflow = false;
  int zIndex = 0;
  bool hasZIndex = false;
  double? gradientAngleDeg;
  List<GradientStopOp> gradientStops = const <GradientStopOp>[];
  List<BoxShadowOp> boxShadows = const <BoxShadowOp>[];
  String backgroundImageUrl = '';
  double backdropBlurSigma = 0.0;
  int? textureId;
  SkylineRefresherState refresherState = SkylineRefresherState.idle;
  double refresherPullDistance = 0.0;
  double refresherAnimPhase = 0.0;
  double scrollbarOpacity = 0.0;
  int lastProgrammaticScrollSeq = 0;
  int lastRefresherTriggeredSeq = 0;

  // Text / Image / Input / Scroll content state.
  final SkylineParagraphHolder paragraph = SkylineParagraphHolder();
  String imageSrc = '';
  ImageResizeMode imageMode = ImageResizeMode.scaleToFill;
  SetInputPropsOp? inputProps;
  SetScrollPropsOp? scrollProps;
  SetListBuilderPropsOp? listBuilderProps;
  SetGridPropsOp? gridProps;
  SetStickyHeaderPropsOp? stickyHeaderProps;
  SkylineSwiperState? swiperState;
  SkylineDraggableSheetState? sheetState;
  String? heroTag;
  double scrollLeft = 0.0;
  double scrollTop = 0.0;
  bool inspectorHighlighted = false;

  final LayerHandle<OpacityLayer> _opacityLayer = LayerHandle<OpacityLayer>();
  final LayerHandle<TransformLayer> _transformLayer = LayerHandle<TransformLayer>();
  final LayerHandle<ClipRRectLayer> _clipLayer = LayerHandle<ClipRRectLayer>();
  final LayerHandle<BackdropFilterLayer> _backdropFilterLayer =
      LayerHandle<BackdropFilterLayer>();
  bool _isDisposed = false;

  bool get isDisposed => _isDisposed;
  double get opacity => _opacity;

  /// Vertical visual shift applied to `<draggable-sheet>` based on its live detent fraction.
  double get sheetTranslateY {
    if (kind != RenderNodeKind.draggableSheet || sheetState == null) return 0.0;
    final double refHeight = size.height > 1.0 ? size.height / math.max(0.05, sheetState!.props.initialChildSize) : 667.0;
    return (sheetState!.props.initialChildSize - sheetState!.currentSize) * refHeight;
  }

  /// Paint a standalone visual proxy of this node for `<share-element>` Hero flights.
  void paintHeroProxy(Canvas canvas, Size targetSize) {
    if (_isDisposed || targetSize.isEmpty) return;
    final Rect bounds = Offset.zero & targetSize;
    final RRect rrect = _buildRRect(bounds);
    if (backgroundColor.a > 0) {
      canvas.drawRRect(
        rrect,
        Paint()
          ..color = Color.fromARGB(
            backgroundColor.a,
            backgroundColor.r,
            backgroundColor.g,
            backgroundColor.b,
          ),
      );
    }
    if (gradientAngleDeg != null && gradientStops.length >= 2) {
      _paintLinearGradient(canvas, bounds, rrect);
    }
    if (kind == RenderNodeKind.image && imageSrc.isNotEmpty) {
      final img = imageCache.get(imageSrc);
      if (img != null) {
        canvas.save();
        canvas.clipRRect(rrect);
        paintSkylineImage(canvas, img, bounds, imageMode);
        canvas.restore();
      }
    }
    if (paragraph.hasContent) {
      paragraph.paint(canvas, Offset.zero, targetSize);
    }
    _paintBorders(canvas, bounds, rrect);
  }

  @override
  bool get isRepaintBoundary => kind == RenderNodeKind.snapshot;

  /// Capture this `<snapshot>` subtree to PNG bytes via Flutter's `OffsetLayer.toImage()`.
  Future<Uint8List?> captureSnapshotPng({double pixelRatio = 2.0}) async {
    if (_isDisposed || !hasSize || size.isEmpty) return null;
    final currentLayer = layer;
    if (currentLayer is! OffsetLayer) return null;
    final ui.Image image = await currentLayer.toImage(Offset.zero & size, pixelRatio: pixelRatio);
    try {
      final ByteData? data = await image.toByteData(format: ui.ImageByteFormat.png);
      return data?.buffer.asUint8List();
    } finally {
      image.dispose();
    }
  }
  List<double> get transformMatrix => _transformMatrix;

  bool get _hasNonIdentityTransform =>
      (_transformMatrix[0] - 1.0).abs() > 1e-4 ||
      _transformMatrix[1].abs() > 1e-4 ||
      _transformMatrix[2].abs() > 1e-4 ||
      (_transformMatrix[3] - 1.0).abs() > 1e-4 ||
      _transformMatrix[4].abs() > 1e-4 ||
      _transformMatrix[5].abs() > 1e-4;

  @override
  bool get alwaysNeedsCompositing =>
      _opacity < 0.9999 ||
      _hasNonIdentityTransform ||
      backdropBlurSigma > 0.05 ||
      (textureId != null && textureId! >= 0);

  @override
  void setupParentData(RenderBox child) {
    if (child.parentData is! SkylineBoxParentData) {
      child.parentData = SkylineBoxParentData();
    }
  }

  void setOpacityFast(double next) {
    final clamped = next.clamp(0.0, 1.0);
    if ((_opacity - clamped).abs() < 1e-4) return;
    final bool wasComposited = alwaysNeedsCompositing;
    _opacity = clamped;
    if (wasComposited != alwaysNeedsCompositing) {
      markNeedsCompositingBitsUpdate();
    }
    markNeedsPaint();
  }

  void setTransformFast(List<double> next) {
    if (next.length != 6) return;
    final bool wasComposited = alwaysNeedsCompositing;
    _transformMatrix = List<double>.from(next, growable: false);
    if (wasComposited != alwaysNeedsCompositing) {
      markNeedsCompositingBitsUpdate();
    }
    markNeedsPaint();
  }

  void setImageProps(String src, ImageResizeMode mode) {
    final bool srcChanged = imageSrc != src;
    imageSrc = src;
    imageMode = mode;
    if (srcChanged && src.isNotEmpty) {
      imageCache.resolve(
        src,
        onLoaded: (_, ui.Image img) {
          onImageMetrics?.call(nodeId, img.width.toDouble(), img.height.toDouble());
          markNeedsPaint();
        },
      );
    }
    markNeedsPaint();
  }

  void setBackgroundImageUrl(String url) {
    if (backgroundImageUrl == url) return;
    backgroundImageUrl = url;
    if (url.isNotEmpty && !url.startsWith('data:image/svg+xml')) {
      imageCache.resolve(url, onLoaded: (_, _) => markNeedsPaint());
    }
    markNeedsPaint();
  }

  void setScrollOffset(double nextLeft, double nextTop) {
    if ((scrollLeft - nextLeft).abs() < 0.01 && (scrollTop - nextTop).abs() < 0.01) {
      return;
    }
    scrollLeft = nextLeft;
    scrollTop = nextTop;
    markNeedsPaint();
  }

  bool _isRefresherSlotChild(RenderSkylineBox child) {
    final sp = scrollProps;
    return kind == RenderNodeKind.scrollView &&
        sp != null &&
        sp.refresherSlotNodeId != 0 &&
        child.nodeId == sp.refresherSlotNodeId;
  }

  RenderSkylineBox? get refresherSlotChild {
    final sp = scrollProps;
    if (kind != RenderNodeKind.scrollView || sp == null || sp.refresherSlotNodeId == 0) {
      return null;
    }
    var child = firstChild;
    while (child != null) {
      if (child.nodeId == sp.refresherSlotNodeId) return child;
      child = childAfter(child);
    }
    return null;
  }

  /// Measure content bounds for `<scroll-view>` nodes so Flutter scroll physics
  /// know the exact scrollable extent. Excludes out-of-flow `slot="refresher"`.
  Size computeScrollContentSize() {
    double maxRight = computedSize.width;
    double maxBottom = computedSize.height;
    var child = firstChild;
    while (child != null) {
      if (!_isRefresherSlotChild(child)) {
        maxRight = math.max(maxRight, child.computedOffset.dx + child.computedSize.width);
        maxBottom = math.max(maxBottom, child.computedOffset.dy + child.computedSize.height);
      }
      child = childAfter(child);
    }
    return Size(maxRight, maxBottom);
  }

  SkylineTextMeasureMetrics measureText(double? maxWidth) => paragraph.measure(maxWidth);

  @override
  void performLayout() {
    size = constraints.constrain(computedSize);
    var child = firstChild;
    while (child != null) {
      final pd = child.parentData! as SkylineBoxParentData;
      pd.offset = child.computedOffset;
      child.layout(BoxConstraints.tight(child.computedSize), parentUsesSize: false);
      child = childAfter(child);
    }
  }

  List<RenderSkylineBox> _sortedChildren() {
    final list = <RenderSkylineBox>[];
    var child = firstChild;
    while (child != null) {
      list.add(child);
      child = childAfter(child);
    }
    if (list.length <= 1) return list;
    final indexed = <({RenderSkylineBox box, int idx})>[
      for (var i = 0; i < list.length; i++) (box: list[i], idx: i),
    ];
    indexed.sort((a, b) {
      final za = a.box.hasZIndex ? a.box.zIndex : 0;
      final zb = b.box.hasZIndex ? b.box.zIndex : 0;
      final cmp = za.compareTo(zb);
      return cmp != 0 ? cmp : a.idx.compareTo(b.idx);
    });
    return <RenderSkylineBox>[for (final e in indexed) e.box];
  }

  @override
  void paint(PaintingContext context, Offset offset) {
    if (!visible || _opacity <= 0.001) return;
    final Offset effectiveOffset = sheetTranslateY.abs() > 0.01
        ? offset + Offset(0, sheetTranslateY)
        : offset;

    void paintWithTransform(PaintingContext ctx, Offset off) {
      if (_hasNonIdentityTransform) {
        final m = _transformMatrix;
        // 2D affine [a, b, c, d, e, f] -> column-major 4x4 Matrix4.
        final mat = Matrix4(
          m[0], m[1], 0, 0,
          m[2], m[3], 0, 0,
          0, 0, 1, 0,
          m[4], m[5], 0, 1,
        );
        _transformLayer.layer = ctx.pushTransform(
          needsCompositing,
          off,
          mat,
          _paintSelfAndChildren,
          oldLayer: _transformLayer.layer,
        );
      } else {
        _transformLayer.layer = null;
        _paintSelfAndChildren(ctx, off);
      }
    }

    if (_opacity < 0.9999) {
      _opacityLayer.layer = context.pushOpacity(
        effectiveOffset,
        (_opacity * 255).round().clamp(0, 255),
        paintWithTransform,
        oldLayer: _opacityLayer.layer,
      );
    } else {
      _opacityLayer.layer = null;
      paintWithTransform(context, effectiveOffset);
    }
  }

  void _paintSelfAndChildren(PaintingContext context, Offset offset) {
    final Rect bounds = offset & size;
    final RRect rrect = _buildRRect(bounds);
    final Canvas canvas = context.canvas;

    // 1. Outset box-shadows (painted outside border box).
    for (final s in boxShadows) {
      if (s.inset) continue;
      final shadowRect = rrect.shift(Offset(s.offsetX, s.offsetY)).inflate(s.spread);
      final paint = Paint()
        ..color = Color.fromARGB(s.color.a, s.color.r, s.color.g, s.color.b);
      if (s.blur > 0) {
        paint.maskFilter = MaskFilter.blur(BlurStyle.normal, s.blur * 0.5);
      }
      canvas.drawRRect(shadowRect, paint);
    }

    // 2. Background fill (solid color, linear gradient, background-image / inline SVG).
    if (backgroundColor.a > 0) {
      canvas.drawRRect(
        rrect,
        Paint()
          ..color = Color.fromARGB(
            backgroundColor.a,
            backgroundColor.r,
            backgroundColor.g,
            backgroundColor.b,
          ),
      );
    }
    if (gradientAngleDeg != null && gradientStops.length >= 2) {
      _paintLinearGradient(canvas, bounds, rrect);
    }
    if (backgroundImageUrl.isNotEmpty) {
      if (backgroundImageUrl.startsWith('data:image/svg+xml')) {
        paintInlineSvgDataUri(canvas, bounds, backgroundImageUrl);
      } else {
        final bgImg = imageCache.get(backgroundImageUrl);
        if (bgImg != null) {
          canvas.save();
          canvas.clipRRect(rrect);
          paintSkylineImage(canvas, bgImg, bounds, ImageResizeMode.scaleToFill);
          canvas.restore();
        }
      }
    }

    // 3. Leaf content: image, text, or input placeholder/value.
    final int? texId = textureId;
    if (texId != null && texId >= 0) {
      context.addLayer(TextureLayer(rect: bounds, textureId: texId));
    }
    if (backdropBlurSigma > 0.05) {
      _backdropFilterLayer.layer ??= BackdropFilterLayer();
      _backdropFilterLayer.layer!.filter = ui.ImageFilter.blur(
        sigmaX: backdropBlurSigma,
        sigmaY: backdropBlurSigma,
      );
      context.pushLayer(
        _backdropFilterLayer.layer!,
        (PaintingContext ctx, Offset off) {},
        offset,
      );
    } else {
      _backdropFilterLayer.layer = null;
    }
    if (kind == RenderNodeKind.image && imageSrc.isNotEmpty) {
      final img = imageCache.get(imageSrc);
      if (img != null) {
        canvas.save();
        canvas.clipRRect(rrect);
        paintSkylineImage(canvas, img, bounds, imageMode);
        canvas.restore();
      }
    }
    if (paragraph.hasContent) {
      paragraph.paint(canvas, offset, size);
    }
    if (inputProps != null && !inputProps!.focused) {
      _paintStaticInput(canvas, bounds, inputProps!);
    }

    // 4. Children (clipped & scroll-shifted when overflow hidden or scroll-view).
    final bool shouldClip = clipOverflow ||
        kind == RenderNodeKind.scrollView ||
        kind == RenderNodeKind.swiper;
    void paintChildren(PaintingContext ctx, Offset off) {
      if (kind == RenderNodeKind.swiper && swiperState != null) {
        final children = _sortedChildren();
        if (children.isNotEmpty) {
          final int idx = swiperState!.currentIndex.clamp(0, children.length - 1);
          final Offset drag = swiperState!.props.vertical
              ? Offset(0, swiperState!.dragOffset)
              : Offset(swiperState!.dragOffset, 0);
          ctx.paintChild(children[idx], off + drag);
          if (swiperState!.props.indicatorDots && children.length > 1) {
            _paintSwiperIndicators(ctx.canvas, off & size, children.length, idx);
          }
        }
        return;
      }
      final double pullY = kind == RenderNodeKind.scrollView ? refresherPullDistance : 0.0;
      final sp = scrollProps;
      if (kind == RenderNodeKind.scrollView && sp != null && pullY > 0.5) {
        final Rect band = Rect.fromLTWH(off.dx, off.dy, size.width, pullY);
        if (sp.refresherBackground.a > 0) {
          ctx.canvas.drawRect(
            band,
            Paint()
              ..color = Color.fromARGB(
                sp.refresherBackground.a,
                sp.refresherBackground.r,
                sp.refresherBackground.g,
                sp.refresherBackground.b,
              ),
          );
        }
        final slotBox = refresherSlotChild;
        if (sp.refresherDefaultStyle == RefresherDefaultStyle.none && slotBox != null) {
          ctx.canvas.save();
          ctx.canvas.clipRect(band);
          final double slotH = slotBox.computedSize.height > 0
              ? slotBox.computedSize.height
              : sp.refresherThreshold;
          ctx.paintChild(slotBox, Offset(off.dx, off.dy + pullY - slotH));
          ctx.canvas.restore();
        } else if (sp.refresherDefaultStyle != RefresherDefaultStyle.none) {
          _paintRefresherDots(ctx.canvas, off, pullY, sp);
        }
      }
      final Offset childBase = kind == RenderNodeKind.scrollView
          ? off - Offset(scrollLeft, scrollTop - pullY)
          : off;
      for (final child in _sortedChildren()) {
        if (_isRefresherSlotChild(child)) continue;
        final pd = child.parentData! as SkylineBoxParentData;
        ctx.paintChild(child, childBase + pd.offset);
      }
      if (kind == RenderNodeKind.scrollView &&
          sp != null &&
          sp.showScrollbar &&
          scrollbarOpacity > 0.01) {
        _paintScrollbars(ctx.canvas, off, sp);
      }
    }

    if (shouldClip && firstChild != null) {
      _clipLayer.layer = context.pushClipRRect(
        needsCompositing,
        offset,
        Offset.zero & size,
        _buildRRect(Offset.zero & size),
        paintChildren,
        oldLayer: _clipLayer.layer,
      );
    } else {
      _clipLayer.layer = null;
      paintChildren(context, offset);
    }

    // 5. Borders (supports unequal per-side widths, colors, solid/dashed/dotted).
    _paintBorders(context.canvas, bounds, rrect);

    // 6. DevTools inspector highlight overlay if active on this node.
    if (inspectorHighlighted) {
      context.canvas.drawRect(
        bounds,
        Paint()..color = const Color(0x4442A5F5),
      );
      context.canvas.drawRect(
        bounds,
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.5
          ..color = const Color(0xFF1E88E5),
      );
    }
  }

  void _paintRefresherDots(Canvas canvas, Offset off, double pullY, SetScrollPropsOp sp) {
    final bool isWhite = sp.refresherDefaultStyle == RefresherDefaultStyle.white;
    final Color baseColor = isWhite ? const Color(0xFFFFFFFF) : const Color(0xFF000000);
    // Default style always uses WeChat's 55px threshold and 53px inner wrap.
    const double threshold = 55.0;
    final double centerY = off.dy + pullY - math.min(pullY * 0.5, 27.5);
    final double centerX = off.dx + size.width * 0.5;
    // Exact WeChat / Tiny WebView 3-dot spread (0 -> 13px center-to-center over 17..55px).
    final double progress = pullY <= 17.0
        ? 0.0
        : ((pullY - 17.0) / (threshold - 17.0)).clamp(0.0, 1.0);
    final double spread = refresherState == SkylineRefresherState.refreshing
        ? 13.0
        : (13.0 * progress);
    const double radius = 3.5;

    double dotAlpha(int index) {
      if (refresherState == SkylineRefresherState.refreshing) {
        final double phase = (refresherAnimPhase * 3.0 - index).abs();
        final double dist = math.min(phase, 3.0 - phase);
        final double pulse = (1.0 - dist.clamp(0.0, 1.0));
        return isWhite ? (0.45 + 0.50 * pulse) : (0.25 + 0.45 * pulse);
      }
      final double fade = (pullY / 24.0).clamp(0.0, 1.0);
      return (isWhite ? 0.55 : 0.30) * fade;
    }

    final offsets = <double>[-spread, 0.0, spread];
    for (var i = 0; i < 3; i++) {
      final paint = Paint()..color = baseColor.withValues(alpha: dotAlpha(i));
      canvas.drawCircle(Offset(centerX + offsets[i], centerY), radius, paint);
    }
  }

  void _paintScrollbars(Canvas canvas, Offset off, SetScrollPropsOp sp) {
    final contentSize = computeScrollContentSize();
    final paint = Paint()
      ..color = Color.fromARGB((scrollbarOpacity * 96).round().clamp(0, 255), 0, 0, 0);
    const double thickness = 3.0;
    const double margin = 3.0;
    const double minThumb = 24.0;

    if (sp.scrollY && contentSize.height > size.height + 1.0) {
      final double trackH = math.max(1.0, size.height - margin * 2);
      final double maxY = contentSize.height - size.height;
      final double overscroll = scrollTop < 0
          ? -scrollTop
          : (scrollTop > maxY ? scrollTop - maxY : 0.0);
      final double baseThumb = (size.height / contentSize.height) * trackH;
      final double thumbH = math.max(minThumb, baseThumb - overscroll * 0.5).clamp(minThumb, trackH);
      final double ratio = maxY > 0 ? (scrollTop.clamp(0.0, maxY) / maxY) : 0.0;
      final double thumbTop = off.dy + margin + ratio * (trackH - thumbH);
      final rect = RRect.fromRectAndRadius(
        Rect.fromLTWH(off.dx + size.width - margin - thickness, thumbTop, thickness, thumbH),
        const Radius.circular(thickness * 0.5),
      );
      canvas.drawRRect(rect, paint);
    }

    if (sp.scrollX && contentSize.width > size.width + 1.0) {
      final double trackW = math.max(1.0, size.width - margin * 2);
      final double maxX = contentSize.width - size.width;
      final double overscroll = scrollLeft < 0
          ? -scrollLeft
          : (scrollLeft > maxX ? scrollLeft - maxX : 0.0);
      final double baseThumb = (size.width / contentSize.width) * trackW;
      final double thumbW = math.max(minThumb, baseThumb - overscroll * 0.5).clamp(minThumb, trackW);
      final double ratio = maxX > 0 ? (scrollLeft.clamp(0.0, maxX) / maxX) : 0.0;
      final double thumbLeft = off.dx + margin + ratio * (trackW - thumbW);
      final rect = RRect.fromRectAndRadius(
        Rect.fromLTWH(thumbLeft, off.dy + size.height - margin - thickness, thumbW, thickness),
        const Radius.circular(thickness * 0.5),
      );
      canvas.drawRRect(rect, paint);
    }
  }

  void _paintSwiperIndicators(Canvas canvas, Rect bounds, int count, int activeIdx) {
    const double dotRadius = 3.5;
    const double spacing = 12.0;
    final double totalW = (count - 1) * spacing;
    final double startX = bounds.center.dx - totalW * 0.5;
    final double y = bounds.bottom - 12.0;
    for (var i = 0; i < count; i++) {
      final paint = Paint()
        ..color = i == activeIdx ? const Color(0xFF07C160) : const Color(0x66000000);
      canvas.drawCircle(Offset(startX + i * spacing, y), dotRadius, paint);
    }
  }

  /// Find the innermost `<swiper>` box containing `localPosition`.
  RenderSkylineBox? findSwiperAt(Offset localPosition) {
    if (!visible) return null;
    final bool inside = (Offset.zero & size).contains(localPosition);
    if ((clipOverflow || kind == RenderNodeKind.scrollView || kind == RenderNodeKind.swiper) &&
        !inside) {
      return null;
    }
    final Offset childPos = kind == RenderNodeKind.scrollView
        ? localPosition + Offset(scrollLeft, scrollTop - refresherPullDistance)
        : localPosition;
    final sorted = _sortedChildren();
    for (var i = sorted.length - 1; i >= 0; i--) {
      final child = sorted[i];
      if (_isRefresherSlotChild(child)) continue;
      final pd = child.parentData! as SkylineBoxParentData;
      final found = child.findSwiperAt(childPos - pd.offset);
      if (found != null) return found;
    }
    if (inside && kind == RenderNodeKind.swiper && swiperState != null) {
      return this;
    }
    return null;
  }

  /// Find the innermost `<draggable-sheet>` box containing `localPosition`.
  RenderSkylineBox? findDraggableSheetAt(Offset localPosition) {
    if (!visible) return null;
    final Offset shiftedPos = sheetTranslateY.abs() > 0.01
        ? localPosition - Offset(0, sheetTranslateY)
        : localPosition;
    final bool inside = (Offset.zero & size).contains(shiftedPos);
    if ((clipOverflow || kind == RenderNodeKind.scrollView) && !inside) return null;
    final Offset childPos = kind == RenderNodeKind.scrollView
        ? shiftedPos + Offset(scrollLeft, scrollTop - refresherPullDistance)
        : shiftedPos;
    final sorted = _sortedChildren();
    for (var i = sorted.length - 1; i >= 0; i--) {
      final child = sorted[i];
      if (_isRefresherSlotChild(child)) continue;
      final pd = child.parentData! as SkylineBoxParentData;
      final found = child.findDraggableSheetAt(childPos - pd.offset);
      if (found != null) return found;
    }
    if (inside && kind == RenderNodeKind.draggableSheet && sheetState != null) {
      return this;
    }
    return null;
  }

  RRect _buildRRect(Rect bounds) {
    final minSide = math.min(bounds.width, bounds.height);
    final maxR = minSide > 0 ? minSide * 0.5 : 0.0;
    double clampR(double r) {
      final resolved = r < 0 ? (-r) * (minSide > 0 ? minSide : 0.0) : r;
      return resolved.clamp(0.0, maxR);
    }
    return RRect.fromRectAndCorners(
      bounds,
      topLeft: Radius.circular(clampR(borderRadius[0])),
      topRight: Radius.circular(clampR(borderRadius[1])),
      bottomRight: Radius.circular(clampR(borderRadius[2])),
      bottomLeft: Radius.circular(clampR(borderRadius[3])),
    );
  }

  void _paintLinearGradient(Canvas canvas, Rect bounds, RRect rrect) {
    final double rad = ((gradientAngleDeg ?? 180.0) - 90.0) * math.pi / 180.0;
    final double dx = math.cos(rad);
    final double dy = math.sin(rad);
    final Offset center = bounds.center;
    final double halfLen =
        (bounds.width * dx.abs() + bounds.height * dy.abs()) * 0.5;
    final Offset start = center - Offset(dx * halfLen, dy * halfLen);
    final Offset end = center + Offset(dx * halfLen, dy * halfLen);

    final colors = <Color>[
      for (final s in gradientStops) Color.fromARGB(s.color.a, s.color.r, s.color.g, s.color.b),
    ];
    final bool hasPositions = gradientStops.any((s) => s.position != null);
    final List<double>? stops = hasPositions
        ? <double>[
            for (var i = 0; i < gradientStops.length; i++)
              gradientStops[i].position ?? (i / (gradientStops.length - 1)),
          ]
        : null;
    final shader = ui.Gradient.linear(start, end, colors, stops);
    canvas.drawRRect(rrect, Paint()..shader = shader);
  }

  void _paintBorders(Canvas canvas, Rect bounds, RRect rrect) {
    final top = borders[0];
    final right = borders[1];
    final bottom = borders[2];
    final left = borders[3];
    if (top.width <= 0 && right.width <= 0 && bottom.width <= 0 && left.width <= 0) {
      return;
    }

    // Fast path: uniform solid border with border-radius.
    final bool uniform = top.width == right.width &&
        top.width == bottom.width &&
        top.width == left.width &&
        top.style == BorderLineStyle.solid &&
        right.style == BorderLineStyle.solid &&
        bottom.style == BorderLineStyle.solid &&
        left.style == BorderLineStyle.solid &&
        top.color == right.color &&
        top.color == bottom.color &&
        top.color == left.color;

    if (uniform) {
      final paint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = top.width
        ..color = Color.fromARGB(top.color.a, top.color.r, top.color.g, top.color.b);
      canvas.drawRRect(rrect.deflate(top.width * 0.5), paint);
      return;
    }

    void drawEdge(BorderEdgeOp edge, Offset a, Offset b) {
      if (edge.width <= 0 || edge.style == BorderLineStyle.none) return;
      final paint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = edge.width
        ..color = Color.fromARGB(edge.color.a, edge.color.r, edge.color.g, edge.color.b);
      if (edge.style == BorderLineStyle.dashed || edge.style == BorderLineStyle.dotted) {
        final double dash = edge.style == BorderLineStyle.dotted ? edge.width : edge.width * 3.0;
        final double gap = edge.style == BorderLineStyle.dotted ? edge.width : edge.width * 2.0;
        final double total = (b - a).distance;
        if (total <= 0) return;
        final Offset dir = (b - a) / total;
        double dist = 0;
        while (dist < total) {
          final double next = math.min(dist + dash, total);
          canvas.drawLine(a + dir * dist, a + dir * next, paint);
          dist = next + gap;
        }
      } else {
        canvas.drawLine(a, b, paint);
      }
    }

    drawEdge(top, Offset(bounds.left, bounds.top + top.width * 0.5), Offset(bounds.right, bounds.top + top.width * 0.5));
    drawEdge(right, Offset(bounds.right - right.width * 0.5, bounds.top), Offset(bounds.right - right.width * 0.5, bounds.bottom));
    drawEdge(bottom, Offset(bounds.left, bounds.bottom - bottom.width * 0.5), Offset(bounds.right, bounds.bottom - bottom.width * 0.5));
    drawEdge(left, Offset(bounds.left + left.width * 0.5, bounds.top), Offset(bounds.left + left.width * 0.5, bounds.bottom));
  }

  void _paintStaticInput(Canvas canvas, Rect bounds, SetInputPropsOp inp) {
    final bool showingPlaceholder = inp.value.isEmpty;
    final String display = showingPlaceholder
        ? inp.placeholder
        : (inp.password ? '•' * inp.value.length : inp.value);
    if (display.isEmpty) return;
    final color = showingPlaceholder
        ? Color.fromARGB(
            inp.placeholderColor.a,
            inp.placeholderColor.r,
            inp.placeholderColor.g,
            inp.placeholderColor.b,
          )
        : Color.fromARGB(inp.color.a, inp.color.r, inp.color.g, inp.color.b);
    final fs = inp.fontSize > 0 ? inp.fontSize : 15.0;
    final double padL = inp.paddingLeft;
    final double padT = inp.paddingTop;
    final double padR = inp.paddingRight;
    final double padB = inp.paddingBottom;
    final double contentW = math.max(0.0, bounds.width - padL - padR);
    final double contentH = math.max(0.0, bounds.height - padT - padB);
    final builder = ui.ParagraphBuilder(
      ui.ParagraphStyle(
        textDirection: ui.TextDirection.ltr,
        maxLines: inp.multiline ? null : 1,
        ellipsis: inp.multiline ? null : '…',
        fontSize: fs,
      ),
    )
      ..pushStyle(ui.TextStyle(color: color, fontSize: fs))
      ..addText(display);
    final para = builder.build()..layout(ui.ParagraphConstraints(width: contentW));
    final double dy = inp.multiline
        ? bounds.top + padT
        : bounds.top + padT + (contentH - para.height) * 0.5;
    canvas.save();
    canvas.clipRect(Rect.fromLTWH(bounds.left + padL, bounds.top + padT, contentW, contentH));
    canvas.drawParagraph(para, Offset(bounds.left + padL, dy));
    canvas.restore();
    para.dispose();
  }

  /// Hit-test in reverse paint order (`z-index` descending) to resolve the topmost
  /// Skyline node under a local coordinate.
  RenderSkylineBox? hitTestSkylineNode(Offset localPosition) {
    if (!visible) return null;
    final Offset shiftedPos = sheetTranslateY.abs() > 0.01
        ? localPosition - Offset(0, sheetTranslateY)
        : localPosition;
    final bool inside = (Offset.zero & size).contains(shiftedPos);
    if ((clipOverflow || kind == RenderNodeKind.scrollView) && !inside) {
      return null;
    }
    final Offset childPos = kind == RenderNodeKind.scrollView
        ? shiftedPos + Offset(scrollLeft, scrollTop - refresherPullDistance)
        : shiftedPos;
    final sorted = _sortedChildren();
    for (var i = sorted.length - 1; i >= 0; i--) {
      final child = sorted[i];
      if (_isRefresherSlotChild(child)) continue;
      final pd = child.parentData! as SkylineBoxParentData;
      final hit = child.hitTestSkylineNode(childPos - pd.offset);
      if (hit != null) return hit;
    }
    if (inside && pointerEvents != PointerEventsMode.none && kind != RenderNodeKind.text) {
      return this;
    }
    return null;
  }

  /// Find the innermost `<scroll-view>` box containing `localPosition`.
  RenderSkylineBox? findScrollViewAt(Offset localPosition) {
    if (!visible) return null;
    final bool inside = (Offset.zero & size).contains(localPosition);
    if ((clipOverflow || kind == RenderNodeKind.scrollView) && !inside) {
      return null;
    }
    final Offset childPos = kind == RenderNodeKind.scrollView
        ? localPosition + Offset(scrollLeft, scrollTop - refresherPullDistance)
        : localPosition;
    final sorted = _sortedChildren();
    for (var i = sorted.length - 1; i >= 0; i--) {
      final child = sorted[i];
      if (_isRefresherSlotChild(child)) continue;
      final pd = child.parentData! as SkylineBoxParentData;
      final found = child.findScrollViewAt(childPos - pd.offset);
      if (found != null) return found;
    }
    if (inside && kind == RenderNodeKind.scrollView && scrollProps != null) {
      return this;
    }
    return null;
  }

  @override
  bool hitTestSelf(Offset position) => visible && pointerEvents != PointerEventsMode.none;

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) =>
      defaultHitTestChildren(result, position: position);

  @override
  void dispose() {
    if (_isDisposed) return;
    _isDisposed = true;
    paragraph.dispose();
    _opacityLayer.layer = null;
    _transformLayer.layer = null;
    _clipLayer.layer = null;
    _backdropFilterLayer.layer = null;
    super.dispose();
  }
}

/// Viewport root `RenderBox` that hosts the active Skyline page's root [RenderSkylineBox]
/// and runs Rust `float-pigment-forest` layout inside Flutter's `performLayout()`.
class RenderSkylineRootBox extends RenderBox
    with RenderObjectWithChildMixin<RenderSkylineBox> {
  RenderSkylineRootBox({
    required this.lookupNode,
    required this.calculateLayout,
    this.onLayoutUpdated,
  });

  final RenderSkylineBox? Function(int nodeId) lookupNode;
  SkylineLayoutCalculator calculateLayout;
  VoidCallback? onLayoutUpdated;

  int? _rootNodeId;
  bool _disposed = false;
  double _pageScrollTop = 0.0;
  final LayerHandle<ClipRectLayer> _pageClipLayer = LayerHandle<ClipRectLayer>();

  int? get rootNodeId => _rootNodeId;
  bool get isDisposed => _disposed;
  double get pageScrollTop => _pageScrollTop;
  double get maxPageScrollTop {
    final c = child;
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
    }
  }

  void setRoot(int? nodeId, RenderSkylineBox? rootBox) {
    if (_disposed) return;
    if (_rootNodeId == nodeId && child == rootBox) return;
    _rootNodeId = nodeId;
    child = rootBox;
    markNeedsLayout();
  }

  @override
  void dispose() {
    if (_disposed) return;
    _disposed = true;
    _pageClipLayer.layer = null;
    child = null;
    super.dispose();
  }

  @override
  void performLayout() {
    final double availW = constraints.maxWidth.isFinite ? constraints.maxWidth : 375.0;
    final double availH = constraints.maxHeight.isFinite ? constraints.maxHeight : 667.0;
    size = constraints.constrain(Size(availW, availH));

    final rootId = _rootNodeId;
    final rootChild = child;
    if (rootId == null || rootChild == null) return;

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
    // Flutter caches a child's layout by its constraints, so a box whose engine
    // result changed is not laid out again unless its parent is invalidated.
    // Mutating descendants is only allowed inside a layout callback.
    if (dirtyParents.isNotEmpty) {
      invokeLayoutCallback<BoxConstraints>((BoxConstraints _) {
        for (final parent in dirtyParents) {
          parent.markNeedsLayout();
        }
      });
    }

    rootChild.layout(BoxConstraints.tight(rootChild.computedSize), parentUsesSize: true);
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
    final rootChild = child;
    if (rootChild == null) return;
    if (_pageScrollTop.abs() > 0.01) {
      _pageClipLayer.layer = context.pushClipRect(
        needsCompositing,
        offset,
        Offset.zero & size,
        (PaintingContext ctx, Offset off) {
          ctx.paintChild(rootChild, off - Offset(0, _pageScrollTop));
        },
        oldLayer: _pageClipLayer.layer,
      );
    } else {
      _pageClipLayer.layer = null;
      context.paintChild(rootChild, offset);
    }
  }

  @override
  bool hitTestSelf(Offset position) => true;

  @override
  bool hitTestChildren(BoxHitTestResult result, {required Offset position}) {
    return child?.hitTest(result, position: position) ?? false;
  }
}
