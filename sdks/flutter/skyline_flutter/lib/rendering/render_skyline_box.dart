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
    this.onImageError,
  });

  final int nodeId;
  final RenderNodeKind kind;
  final SkylineImageCache imageCache;
  final void Function(int nodeId, double natW, double natH)? onImageMetrics;
  final void Function(int nodeId, String errMsg)? onImageError;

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

  // Cached z-index sorted children list (invalidated on child mutations or zIndex change).
  List<RenderSkylineBox>? _sortedChildrenCache;
  // Cached static input paragraph (invalidated when inputProps or content width changes).
  ui.Paragraph? _cachedInputParagraph;
  SetInputPropsOp? _cachedInputProps;
  double _cachedInputWidth = -1.0;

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

  void invalidateChildrenOrder() {
    _sortedChildrenCache = null;
  }

  void setZIndex(int nextZIndex, bool nextHasZIndex) {
    if (zIndex == nextZIndex && hasZIndex == nextHasZIndex) return;
    zIndex = nextZIndex;
    hasZIndex = nextHasZIndex;
    final p = parent;
    if (p is RenderSkylineBox) {
      p.invalidateChildrenOrder();
      p.markNeedsPaint();
    }
  }

  void setInputProps(SetInputPropsOp next) {
    inputProps = next;
    _invalidateInputParagraph();
    markNeedsPaint();
  }

  void _invalidateInputParagraph() {
    _cachedInputParagraph?.dispose();
    _cachedInputParagraph = null;
    _cachedInputProps = null;
    _cachedInputWidth = -1.0;
  }

  @override
  void insert(RenderSkylineBox child, {RenderSkylineBox? after}) {
    super.insert(child, after: after);
    _sortedChildrenCache = null;
  }

  @override
  void remove(RenderSkylineBox child) {
    super.remove(child);
    _sortedChildrenCache = null;
  }

  @override
  void removeAll() {
    super.removeAll();
    _sortedChildrenCache = null;
  }

  @override
  void move(RenderSkylineBox child, {RenderSkylineBox? after}) {
    super.move(child, after: after);
    _sortedChildrenCache = null;
  }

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
        onError: (_, String errMsg) {
          onImageError?.call(nodeId, errMsg);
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
    final cached = _sortedChildrenCache;
    if (cached != null) return cached;
    final list = <RenderSkylineBox>[];
    var child = firstChild;
    bool anyZIndex = false;
    while (child != null) {
      list.add(child);
      if (child.hasZIndex && child.zIndex != 0) anyZIndex = true;
      child = childAfter(child);
    }
    if (!anyZIndex || list.length <= 1) {
      _sortedChildrenCache = list;
      return list;
    }
    final indexed = <({RenderSkylineBox box, int idx})>[
      for (var i = 0; i < list.length; i++) (box: list[i], idx: i),
    ];
    indexed.sort((a, b) {
      final za = a.box.hasZIndex ? a.box.zIndex : 0;
      final zb = b.box.hasZIndex ? b.box.zIndex : 0;
      final cmp = za.compareTo(zb);
      return cmp != 0 ? cmp : a.idx.compareTo(b.idx);
    });
    final sorted = <RenderSkylineBox>[for (final e in indexed) e.box];
    _sortedChildrenCache = sorted;
    return sorted;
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
          final st = swiperState!;
          final sp = st.props;
          final int count = children.length;
          final int baseIdx = st.currentIndex.clamp(0, count - 1);
          final double mainSize = sp.vertical ? size.height : size.width;
          final double slideStep = st.slideExtent(mainSize > 0 ? mainSize : 375.0);
          final double drag = st.dragOffset;
          final int minRel = math.max(
            -count - 1,
            ((-sp.previousMargin - drag) / slideStep).floor() - 1,
          );
          final int maxRel = math.min(
            count + 1,
            ((mainSize - sp.previousMargin - drag) / slideStep).ceil() + 1,
          );
          for (int rel = minRel; rel <= maxRel; rel++) {
            if (count == 1 && rel != 0) continue;
            final int slideIdx = sp.circular
                ? ((baseIdx + rel) % count + count) % count
                : baseIdx + rel;
            if (slideIdx < 0 || slideIdx >= count) continue;
            final double pos = sp.previousMargin + rel * slideStep + drag;
            if (pos + slideStep < -1.0 || pos > mainSize + 1.0) continue;
            final Offset slideOff = sp.vertical ? Offset(0, pos) : Offset(pos, 0);
            ctx.paintChild(children[slideIdx], off + slideOff);
          }
          if (sp.indicatorDots && count > 1) {
            _paintSwiperIndicators(ctx.canvas, off & size, count, baseIdx, sp);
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
      final bool isScroll = kind == RenderNodeKind.scrollView;
      final bool isWheelSnap = isScroll && sp != null && sp.snapInterval > 1.0 && sp.scrollY;
      final Offset childBase = isScroll
          ? off - Offset(scrollLeft, scrollTop - pullY)
          : off;
      const double cullMargin = 48.0;
      final double visLeft = off.dx - cullMargin;
      final double visRight = off.dx + size.width + cullMargin;
      final double visTop = off.dy - cullMargin;
      final double visBottom = off.dy + size.height + cullMargin;
      final double wheelCenterY = off.dy + size.height * 0.5;
      final double wheelHalfH = math.max(1.0, size.height * 0.5);
      for (final child in _sortedChildren()) {
        if (_isRefresherSlotChild(child)) continue;
        final pd = child.parentData! as SkylineBoxParentData;
        final Offset childPos = childBase + pd.offset;
        final double cw = child.size.width;
        final double ch = child.size.height;
        if (isScroll) {
          if (childPos.dx + cw < visLeft ||
              childPos.dx > visRight ||
              childPos.dy + ch < visTop ||
              childPos.dy > visBottom) {
            continue;
          }
        }
        if (isWheelSnap && !child.needsCompositing && cw > 0.5 && ch > 0.5) {
          final double childCenterY = childPos.dy + ch * 0.5;
          final double norm = ((childCenterY - wheelCenterY) / wheelHalfH).clamp(-1.0, 1.0);
          final double absNorm = norm.abs();
          if (absNorm > 0.12) {
            final double angle = norm * 0.92;
            final double scaleY = math.cos(angle).clamp(0.45, 1.0);
            final double scaleX = (1.0 - absNorm * 0.08).clamp(0.88, 1.0);
            final int alphaByte = ((1.0 - absNorm * 0.65).clamp(0.28, 1.0) * 255).round();
            final double cx = childPos.dx + cw * 0.5;
            final double cy = childPos.dy + ch * 0.5;
            ctx.canvas.save();
            ctx.canvas.translate(cx, cy);
            ctx.canvas.scale(scaleX, scaleY);
            ctx.canvas.translate(-cx, -cy);
            ctx.canvas.saveLayer(
              Rect.fromLTWH(childPos.dx - 2, childPos.dy - 2, cw + 4, ch + 4),
              Paint()..color = Color.fromARGB(alphaByte, 255, 255, 255),
            );
            ctx.paintChild(child, childPos);
            ctx.canvas.restore();
            ctx.canvas.restore();
            continue;
          }
        }
        ctx.paintChild(child, childPos);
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

  List<Offset> _swiperIndicatorCenters(Rect bounds, int count, SetSwiperPropsOp sp) {
    const double spacing = 14.0;
    final double totalSpan = (count - 1) * spacing;
    if (sp.vertical) {
      final double startY = bounds.center.dy - totalSpan * 0.5;
      final double x = bounds.right - 12.0;
      return <Offset>[for (var i = 0; i < count; i++) Offset(x, startY + i * spacing)];
    }
    final double startX = bounds.center.dx - totalSpan * 0.5;
    final double y = bounds.bottom - 12.0;
    return <Offset>[for (var i = 0; i < count; i++) Offset(startX + i * spacing, y)];
  }

  void _paintSwiperIndicators(
    Canvas canvas,
    Rect bounds,
    int count,
    int activeIdx,
    SetSwiperPropsOp sp,
  ) {
    const double dotRadius = 4.0;
    final Color inactiveColor = Color.fromARGB(
      sp.indicatorColor.a,
      sp.indicatorColor.r,
      sp.indicatorColor.g,
      sp.indicatorColor.b,
    );
    final Color activeColor = Color.fromARGB(
      sp.indicatorActiveColor.a,
      sp.indicatorActiveColor.r,
      sp.indicatorActiveColor.g,
      sp.indicatorActiveColor.b,
    );
    final centers = _swiperIndicatorCenters(bounds, count, sp);
    for (var i = 0; i < centers.length; i++) {
      final paint = Paint()..color = i == activeIdx ? activeColor : inactiveColor;
      canvas.drawCircle(centers[i], dotRadius, paint);
    }
  }

  /// Return the slide index if `localPosition` taps a visible `<swiper>` indicator dot.
  int? hitTestSwiperIndicatorDot(Offset localPosition) {
    final st = swiperState;
    if (kind != RenderNodeKind.swiper || st == null || !st.props.indicatorDots) return null;
    final count = childCount;
    if (count <= 1) return null;
    final centers = _swiperIndicatorCenters(Offset.zero & size, count, st.props);
    for (var i = 0; i < centers.length; i++) {
      if ((localPosition - centers[i]).distance <= 12.0) {
        return i;
      }
    }
    return null;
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
    final double padL = inp.paddingLeft;
    final double padT = inp.paddingTop;
    final double padR = inp.paddingRight;
    final double padB = inp.paddingBottom;
    final double contentW = math.max(0.0, bounds.width - padL - padR);
    final double contentH = math.max(0.0, bounds.height - padT - padB);
    ui.Paragraph? para = _cachedInputParagraph;
    if (para == null ||
        !identical(_cachedInputProps, inp) ||
        (_cachedInputWidth - contentW).abs() > 0.5) {
      para?.dispose();
      final color = showingPlaceholder
          ? Color.fromARGB(
              inp.placeholderColor.a,
              inp.placeholderColor.r,
              inp.placeholderColor.g,
              inp.placeholderColor.b,
            )
          : Color.fromARGB(inp.color.a, inp.color.r, inp.color.g, inp.color.b);
      final fs = inp.fontSize > 0 ? inp.fontSize : 15.0;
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
      para = builder.build()..layout(ui.ParagraphConstraints(width: contentW));
      _cachedInputParagraph = para;
      _cachedInputProps = inp;
      _cachedInputWidth = contentW;
    }
    final double dy = inp.multiline
        ? bounds.top + padT
        : bounds.top + padT + (contentH - para.height) * 0.5;
    canvas.save();
    canvas.clipRect(Rect.fromLTWH(bounds.left + padL, bounds.top + padT, contentW, contentH));
    canvas.drawParagraph(para, Offset(bounds.left + padL, dy));
    canvas.restore();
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
    if (kind == RenderNodeKind.swiper && swiperState != null) {
      if (!inside) return null;
      final slides = _sortedChildren();
      if (slides.isNotEmpty) {
        final st = swiperState!;
        final sp = st.props;
        final int count = slides.length;
        final int baseIdx = st.currentIndex.clamp(0, count - 1);
        final double mainSize = sp.vertical ? size.height : size.width;
        final double slideStep = st.slideExtent(mainSize > 0 ? mainSize : 375.0);
        final double drag = st.dragOffset;
        final int minRel = math.max(
          -count - 1,
          ((-sp.previousMargin - drag) / slideStep).floor() - 1,
        );
        final int maxRel = math.min(
          count + 1,
          ((mainSize - sp.previousMargin - drag) / slideStep).ceil() + 1,
        );
        for (int rel = maxRel; rel >= minRel; rel--) {
          if (count == 1 && rel != 0) continue;
          final int slideIdx = sp.circular
              ? ((baseIdx + rel) % count + count) % count
              : baseIdx + rel;
          if (slideIdx < 0 || slideIdx >= count) continue;
          final double pos = sp.previousMargin + rel * slideStep + drag;
          if (pos + slideStep < -1.0 || pos > mainSize + 1.0) continue;
          final Offset slideOff = sp.vertical ? Offset(0, pos) : Offset(pos, 0);
          final hit = slides[slideIdx].hitTestSkylineNode(shiftedPos - slideOff);
          if (hit != null) return hit;
        }
      }
      if (pointerEvents != PointerEventsMode.none && kind != RenderNodeKind.text) {
        return this;
      }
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
    _sortedChildrenCache = null;
    _invalidateInputParagraph();
    paragraph.dispose();
    _opacityLayer.layer = null;
    _transformLayer.layer = null;
    _clipLayer.layer = null;
    _backdropFilterLayer.layer = null;
    super.dispose();
  }
}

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
