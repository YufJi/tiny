import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';

import '../interaction/draggable_sheet_state.dart';
import '../interaction/refresher_state.dart';
import '../interaction/swiper_state.dart';
import '../protocol/engine_types.dart';
import '../protocol/render_op_types.dart';
import '../protocol/render_ops.dart';
import 'box_decoration_painter.dart';
import 'hit_test_walker.dart' as hit_walker;
import 'image_cache.dart';
import 'image_painter.dart';
import 'render_skyline_text.dart';
import 'scroll_decoration_painter.dart';

class SkylineBoxParentData extends ContainerBoxParentData<RenderSkylineBox> {}

/// Scroll compositing role computed once per layout pass for nodes inside a
/// non-wheel `<scroll-view>` so scrolling uses GPU `TransformLayer` + per-item
/// `RepaintBoundary` caching + recursive offscreen viewport culling.
enum SkylineScrollLayerRole {
  /// Outside a `<scroll-view>`, or inside an already-bounded scroll item.
  none,
  /// Tall/wide non-transformed wrapper inside a `<scroll-view>` (e.g.
  /// `<view class="shell-body">`, custom component hosts) that transparently
  /// culls offscreen children against the active scroll viewport.
  flowWrapper,
  /// Bounded scroll item/card promoted into its own GPU `RepaintBoundary`
  /// so scrolling reuses cached `OffsetLayer`s and mutations stay isolated
  /// to the single dirty card.
  itemBoundary,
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
  SkylineScrollLayerRole _scrollLayerRole = SkylineScrollLayerRole.none;
  int _debugPaintCount = 0;

  static Rect? _activeScrollCullRect;

  int get debugPaintCount => _debugPaintCount;
  SkylineScrollLayerRole get scrollLayerRole => _scrollLayerRole;

  List<RenderSkylineBox>? _sortedChildrenCache;
  Size? _cachedScrollContentSize;
  ui.Paragraph? _cachedInputParagraph;
  SetInputPropsOp? _cachedInputProps;
  double _cachedInputWidth = -1.0;

  final LayerHandle<OpacityLayer> _opacityLayer = LayerHandle<OpacityLayer>();
  final LayerHandle<TransformLayer> _transformLayer = LayerHandle<TransformLayer>();
  final LayerHandle<TransformLayer> _scrollTransformLayer = LayerHandle<TransformLayer>();
  final LayerHandle<ClipRRectLayer> _clipLayer = LayerHandle<ClipRRectLayer>();
  final LayerHandle<ClipRectLayer> _clipRectLayer = LayerHandle<ClipRectLayer>();
  final LayerHandle<BackdropFilterLayer> _backdropFilterLayer =
      LayerHandle<BackdropFilterLayer>();
  bool _isDisposed = false;

  bool get isDisposed => _isDisposed;
  double get opacity => _opacity;
  List<double> get transformMatrix => _transformMatrix;

  /// Vertical visual shift applied to `<draggable-sheet>` based on its live detent fraction.
  double get sheetTranslateY {
    if (kind != RenderNodeKind.draggableSheet || sheetState == null) return 0.0;
    final double refHeight = size.height > 1.0
        ? size.height / math.max(0.05, sheetState!.props.initialChildSize)
        : 667.0;
    return (sheetState!.props.initialChildSize - sheetState!.currentSize) * refHeight;
  }

  /// Paint a standalone visual proxy of this node for `<share-element>` Hero flights.
  void paintHeroProxy(Canvas canvas, Size targetSize) {
    if (_isDisposed || targetSize.isEmpty) return;
    final Rect bounds = Offset.zero & targetSize;
    final RRect rrect = buildSkylineRRect(bounds, borderRadius);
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
      paintSkylineLinearGradient(canvas, bounds, rrect, gradientAngleDeg!, gradientStops);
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
    paintSkylineBorders(canvas, bounds, rrect, borders);
  }

  @override
  bool get isRepaintBoundary {
    if (kind == RenderNodeKind.snapshot ||
        kind == RenderNodeKind.scrollView ||
        kind == RenderNodeKind.swiper) {
      return true;
    }
    return _scrollLayerRole == SkylineScrollLayerRole.itemBoundary;
  }

  void setScrollLayerRole(SkylineScrollLayerRole next) {
    if (_scrollLayerRole == next) return;
    _scrollLayerRole = next;
    markNeedsCompositingBitsUpdate();
  }

  /// Recompute [SkylineScrollLayerRole] across the subtree rooted at this box
  /// after layout updates `computedSize`. Tall/wide transparent wrappers inside
  /// non-wheel `<scroll-view>`s become [SkylineScrollLayerRole.flowWrapper]
  /// (propagating viewport culling), while individual bounded items/cards become
  /// [SkylineScrollLayerRole.itemBoundary] (`isRepaintBoundary = true`).
  void refreshScrollLayerRoles({double? scrollViewportW, double? scrollViewportH}) {
    final bool isNonWheelScroll =
        kind == RenderNodeKind.scrollView && (scrollProps?.snapInterval ?? 0.0) <= 1.0;

    if (isNonWheelScroll) {
      setScrollLayerRole(SkylineScrollLayerRole.none);
      final double vpW = computedSize.width;
      final double vpH = computedSize.height;
      RenderSkylineBox? child = firstChild;
      while (child != null) {
        if (isRefresherSlotChild(child)) {
          child.refreshScrollLayerRoles();
        } else {
          child.refreshScrollLayerRoles(scrollViewportW: vpW, scrollViewportH: vpH);
        }
        child = childAfter(child);
      }
      return;
    }

    if (kind == RenderNodeKind.scrollView ||
        kind == RenderNodeKind.swiper ||
        kind == RenderNodeKind.snapshot) {
      setScrollLayerRole(SkylineScrollLayerRole.none);
      RenderSkylineBox? child = firstChild;
      while (child != null) {
        child.refreshScrollLayerRoles();
        child = childAfter(child);
      }
      return;
    }

    if (scrollViewportW != null && scrollViewportH != null) {
      final bool exceedsViewport =
          (scrollViewportH > 1.0 && computedSize.height > scrollViewportH * 1.25) ||
          (scrollViewportW > 1.0 && computedSize.width > scrollViewportW * 1.25);
      final bool canUnwrapFlow = kind == RenderNodeKind.view &&
          firstChild != null &&
          exceedsViewport &&
          !_hasNonIdentityTransform &&
          _opacity >= 0.9999 &&
          backdropBlurSigma <= 0.05 &&
          !clipOverflow;

      if (canUnwrapFlow) {
        setScrollLayerRole(SkylineScrollLayerRole.flowWrapper);
        RenderSkylineBox? child = firstChild;
        while (child != null) {
          child.refreshScrollLayerRoles(
            scrollViewportW: scrollViewportW,
            scrollViewportH: scrollViewportH,
          );
          child = childAfter(child);
        }
      } else {
        setScrollLayerRole(SkylineScrollLayerRole.itemBoundary);
        RenderSkylineBox? child = firstChild;
        while (child != null) {
          child.refreshScrollLayerRoles();
          child = childAfter(child);
        }
      }
      return;
    }

    setScrollLayerRole(SkylineScrollLayerRole.none);
    RenderSkylineBox? child = firstChild;
    while (child != null) {
      child.refreshScrollLayerRoles();
      child = childAfter(child);
    }
  }

  void invalidateChildrenOrder() {
    _sortedChildrenCache = null;
    _cachedScrollContentSize = null;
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

  void setRefresherPull(double distance, {SkylineRefresherState? state}) {
    refresherPullDistance = math.max(0.0, distance);
    if (state != null) {
      refresherState = state;
    }
    markNeedsPaint();
  }

  void setRefresherAnimPhase(double phase) {
    refresherAnimPhase = phase;
    markNeedsPaint();
  }

  void setScrollbarOpacity(double opacity) {
    if ((scrollbarOpacity - opacity).abs() < 0.005) return;
    scrollbarOpacity = opacity;
    markNeedsPaint();
  }

  void setSwiperDragOffset(double offset) {
    final st = swiperState;
    if (st == null) return;
    st.dragOffset = offset;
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
    _cachedScrollContentSize = null;
  }

  @override
  void remove(RenderSkylineBox child) {
    super.remove(child);
    _sortedChildrenCache = null;
    _cachedScrollContentSize = null;
  }

  @override
  void removeAll() {
    super.removeAll();
    _sortedChildrenCache = null;
    _cachedScrollContentSize = null;
  }

  @override
  void move(RenderSkylineBox child, {RenderSkylineBox? after}) {
    super.move(child, after: after);
    _sortedChildrenCache = null;
    _cachedScrollContentSize = null;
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
    if (_opacity < 0.9999 && _scrollLayerRole == SkylineScrollLayerRole.flowWrapper) {
      setScrollLayerRole(SkylineScrollLayerRole.itemBoundary);
    }
    if (wasComposited != alwaysNeedsCompositing) {
      markNeedsCompositingBitsUpdate();
    }
    markNeedsPaint();
  }

  void setTransformFast(List<double> next) {
    if (next.length != 6) return;
    final bool wasComposited = alwaysNeedsCompositing;
    _transformMatrix = List<double>.from(next, growable: false);
    if (_hasNonIdentityTransform && _scrollLayerRole == SkylineScrollLayerRole.flowWrapper) {
      setScrollLayerRole(SkylineScrollLayerRole.itemBoundary);
    }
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

  bool isRefresherSlotChild(RenderSkylineBox child) {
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
    final cached = _cachedScrollContentSize;
    if (cached != null) return cached;
    double maxRight = computedSize.width;
    double maxBottom = computedSize.height;
    var child = firstChild;
    while (child != null) {
      if (!isRefresherSlotChild(child)) {
        maxRight = math.max(maxRight, child.computedOffset.dx + child.computedSize.width);
        maxBottom = math.max(maxBottom, child.computedOffset.dy + child.computedSize.height);
      }
      child = childAfter(child);
    }
    final result = Size(maxRight, maxBottom);
    _cachedScrollContentSize = result;
    return result;
  }

  SkylineTextMeasureMetrics measureText(double? maxWidth) {
    final inp = inputProps;
    if (kind == RenderNodeKind.input && inp != null && inp.multiline) {
      return _measureMultilineInput(inp, maxWidth);
    }
    return paragraph.measure(maxWidth);
  }

  SkylineTextMeasureMetrics _measureMultilineInput(SetInputPropsOp inp, double? maxWidth) {
    final double fs = inp.fontSize > 0 ? inp.fontSize : 15.0;
    final double? heightMult = inp.lineHeight > 0 ? inp.lineHeight / fs : null;
    final String raw = inp.value.isEmpty
        ? (inp.placeholder.isEmpty ? ' ' : inp.placeholder)
        : inp.value;
    final String measuredText = raw.endsWith('\n') ? '$raw ' : raw;
    // `float-pigment-forest` passes the content-box maxWidth into `measure_func`
    // and adds padding/border to the returned content-box size automatically.
    final double contentMaxW =
        maxWidth != null && maxWidth.isFinite ? math.max(1.0, maxWidth) : double.infinity;
    final builder = ui.ParagraphBuilder(
      ui.ParagraphStyle(
        textDirection: ui.TextDirection.ltr,
        fontSize: fs,
        height: heightMult,
      ),
    )
      ..pushStyle(ui.TextStyle(fontSize: fs, height: heightMult))
      ..addText(measuredText);
    final para = builder.build()..layout(ui.ParagraphConstraints(width: contentMaxW));
    final double w = maxWidth != null && maxWidth.isFinite ? maxWidth : para.maxIntrinsicWidth;
    final double h = para.height;
    para.dispose();
    return SkylineTextMeasureMetrics(width: w, height: h, baseline: h);
  }

  @override
  void performLayout() {
    _cachedScrollContentSize = null;
    size = constraints.constrain(computedSize);
    var child = firstChild;
    while (child != null) {
      final pd = child.parentData! as SkylineBoxParentData;
      pd.offset = child.computedOffset;
      child.layout(BoxConstraints.tight(child.computedSize), parentUsesSize: false);
      child = childAfter(child);
    }
  }

  List<RenderSkylineBox> sortedChildren() {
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
    assert(() {
      _debugPaintCount += 1;
      return true;
    }());
    final Rect? savedCull = _activeScrollCullRect;
    // Never let an outer scroll viewport cull inside a standalone RepaintBoundary's
    // own cached DisplayList recording.
    if (isRepaintBoundary) {
      _activeScrollCullRect = null;
    }
    try {
      final Offset effectiveOffset = sheetTranslateY.abs() > 0.01
          ? offset + Offset(0, sheetTranslateY)
          : offset;

      void paintWithTransform(PaintingContext ctx, Offset off) {
        if (_hasNonIdentityTransform) {
          final m = _transformMatrix;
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
    } finally {
      _activeScrollCullRect = savedCull;
    }
  }

  @override
  void applyPaintTransform(RenderBox child, Matrix4 transform) {
    if (sheetTranslateY.abs() > 0.01) {
      transform.translate(0.0, sheetTranslateY);
    }
    if (_hasNonIdentityTransform) {
      final m = _transformMatrix;
      transform.multiply(Matrix4(
        m[0], m[1], 0, 0,
        m[2], m[3], 0, 0,
        0, 0, 1, 0,
        m[4], m[5], 0, 1,
      ));
    }
    if (kind == RenderNodeKind.scrollView) {
      final double pullY = refresherPullDistance;
      if (scrollLeft.abs() > 0.01 || (scrollTop - pullY).abs() > 0.01) {
        transform.translate(
          -snapToPhysicalPixel(scrollLeft),
          -snapToPhysicalPixel(scrollTop - pullY),
        );
      }
    }
    super.applyPaintTransform(child, transform);
  }

  void _paintSelfAndChildren(PaintingContext context, Offset offset) {
    final Rect bounds = offset & size;
    final RRect rrect = buildSkylineRRect(bounds, borderRadius);
    final bool circle = isSkylineCircle(bounds, borderRadius);
    final Canvas canvas = context.canvas;

    // 1. Outset box-shadows.
    paintSkylineOutsetShadows(canvas, rrect, boxShadows, isCircle: circle);

    // 2. Background fill, linear gradient, and background-image / inline SVG.
    if (backgroundColor.a > 0) {
      final bgPaint = Paint()
        ..color = Color.fromARGB(
          backgroundColor.a,
          backgroundColor.r,
          backgroundColor.g,
          backgroundColor.b,
        );
      if (circle) {
        canvas.drawOval(bounds, bgPaint);
      } else {
        canvas.drawRRect(rrect, bgPaint);
      }
    }
    if (gradientAngleDeg != null && gradientStops.length >= 2) {
      paintSkylineLinearGradient(canvas, bounds, rrect, gradientAngleDeg!, gradientStops);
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

    // 3. Leaf content: texture, backdrop filter, image, text, or static input.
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
      final double insetT = paragraph.paddingTop + borders[0].width;
      final double insetR = paragraph.paddingRight + borders[1].width;
      final double insetB = paragraph.paddingBottom + borders[2].width;
      final double insetL = paragraph.paddingLeft + borders[3].width;
      final Offset textOffset = Offset(offset.dx + insetL, offset.dy + insetT);
      final Size textSize = Size(
        math.max(0.0, size.width - insetL - insetR),
        math.max(0.0, size.height - insetT - insetB),
      );
      if (clipOverflow) {
        canvas.save();
        if (hasNonZeroBorderRadius(borderRadius)) {
          canvas.clipRRect(rrect);
        } else {
          canvas.clipRect(bounds);
        }
        paragraph.paint(canvas, textOffset, textSize);
        canvas.restore();
      } else {
        paragraph.paint(canvas, textOffset, textSize);
      }
    }
    if (inputProps != null && !inputProps!.focused) {
      _paintStaticInput(canvas, bounds, inputProps!);
    }

    // 4. Children (clipped & scroll-shifted when overflow hidden or scroll-view/swiper).
    final bool shouldClip =
        clipOverflow || kind == RenderNodeKind.scrollView || kind == RenderNodeKind.swiper;
    if (shouldClip && firstChild != null) {
      if (hasNonZeroBorderRadius(borderRadius)) {
        _clipRectLayer.layer = null;
        _clipLayer.layer = context.pushClipRRect(
          needsCompositing,
          offset,
          Offset.zero & size,
          buildSkylineRRect(Offset.zero & size, borderRadius),
          _paintChildren,
          oldLayer: _clipLayer.layer,
        );
      } else {
        _clipLayer.layer = null;
        _clipRectLayer.layer = context.pushClipRect(
          needsCompositing,
          offset,
          Offset.zero & size,
          _paintChildren,
          clipBehavior: Clip.hardEdge,
          oldLayer: _clipRectLayer.layer,
        );
      }
    } else {
      _clipLayer.layer = null;
      _clipRectLayer.layer = null;
      _paintChildren(context, offset);
    }

    // 5. Borders.
    paintSkylineBorders(context.canvas, bounds, rrect, borders, isCircle: circle);

    // 6. DevTools inspector highlight overlay.
    if (inspectorHighlighted) {
      paintSkylineInspectorHighlight(context.canvas, bounds);
    }
  }

  void _paintChildren(PaintingContext ctx, Offset off) {
    if (kind == RenderNodeKind.swiper && swiperState != null) {
      _paintSwiperChildren(ctx, off);
      return;
    }
    final double pullY = kind == RenderNodeKind.scrollView ? refresherPullDistance : 0.0;
    final double visibleRefresherH = pullY - scrollTop;
    final sp = scrollProps;
    if (kind == RenderNodeKind.scrollView && sp != null && visibleRefresherH > 0.5) {
      _paintRefresherBand(ctx, off, pullY, scrollTop, visibleRefresherH, sp);
    }

    final bool isScroll = kind == RenderNodeKind.scrollView;
    final bool isWheelSnap = isScroll && sp != null && sp.snapInterval > 1.0 && sp.scrollY;
    final double snappedScrollX = isScroll ? snapToPhysicalPixel(scrollLeft) : 0.0;
    final double snappedScrollY = isScroll ? snapToPhysicalPixel(scrollTop - pullY) : 0.0;
    const double cullMargin = 64.0;

    if (isScroll && !isWheelSnap) {
      _scrollTransformLayer.layer = ctx.pushTransform(
        true,
        off,
        Matrix4.translationValues(-snappedScrollX, -snappedScrollY, 0.0),
        (PaintingContext innerCtx, Offset innerOff) {
          final Rect? prevCull = _activeScrollCullRect;
          final Rect cullRect = Rect.fromLTRB(
            innerOff.dx + snappedScrollX - cullMargin,
            innerOff.dy + snappedScrollY - cullMargin,
            innerOff.dx + snappedScrollX + size.width + cullMargin,
            innerOff.dy + snappedScrollY + size.height + cullMargin,
          );
          _activeScrollCullRect = cullRect;
          try {
            for (final child in sortedChildren()) {
              if (isRefresherSlotChild(child)) continue;
              final pd = child.parentData! as SkylineBoxParentData;
              final double cx = innerOff.dx + pd.offset.dx;
              final double cy = innerOff.dy + pd.offset.dy;
              final double cw = child.size.width;
              final double ch = child.size.height;
              final bool hasBounds = cw > 0.5 || ch > 0.5 || child.firstChild == null;
              if (hasBounds &&
                  (cx + cw < cullRect.left ||
                      cx > cullRect.right ||
                      cy + ch < cullRect.top ||
                      cy > cullRect.bottom)) {
                continue;
              }
              innerCtx.paintChild(child, innerOff + pd.offset);
            }
          } finally {
            _activeScrollCullRect = prevCull;
          }
        },
        oldLayer: _scrollTransformLayer.layer,
      );
    } else {
      _scrollTransformLayer.layer = null;
      final Offset childBase = isScroll
          ? off - Offset(snappedScrollX, snappedScrollY)
          : off;
      final Rect? flowCull = (!isScroll && _scrollLayerRole == SkylineScrollLayerRole.flowWrapper)
          ? _activeScrollCullRect
          : null;
      final double visLeft = off.dx - cullMargin;
      final double visRight = off.dx + size.width + cullMargin;
      final double visTop = off.dy - cullMargin;
      final double visBottom = off.dy + size.height + cullMargin;
      final double wheelCenterY = off.dy + size.height * 0.5;
      final double wheelHalfH = math.max(1.0, size.height * 0.5);

      for (final child in sortedChildren()) {
        if (isRefresherSlotChild(child)) continue;
        final pd = child.parentData! as SkylineBoxParentData;
        final Offset childPos = childBase + pd.offset;
        final double cw = child.size.width;
        final double ch = child.size.height;
        if (isScroll &&
            (childPos.dx + cw < visLeft ||
                childPos.dx > visRight ||
                childPos.dy + ch < visTop ||
                childPos.dy > visBottom)) {
          continue;
        }
        if (flowCull != null) {
          final bool hasBounds = cw > 0.5 || ch > 0.5 || child.firstChild == null;
          if (hasBounds &&
              (childPos.dx + cw < flowCull.left ||
                  childPos.dx > flowCull.right ||
                  childPos.dy + ch < flowCull.top ||
                  childPos.dy > flowCull.bottom)) {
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
    }

    if (kind == RenderNodeKind.scrollView &&
        sp != null &&
        sp.showScrollbar &&
        scrollbarOpacity > 0.01) {
      paintSkylineScrollbars(
        canvas: ctx.canvas,
        offset: off,
        viewportSize: size,
        contentSize: computeScrollContentSize(),
        scrollLeft: scrollLeft,
        scrollTop: scrollTop,
        scrollbarOpacity: scrollbarOpacity,
        scrollProps: sp,
      );
    }
  }

  void _paintSwiperChildren(PaintingContext ctx, Offset off) {
    final children = sortedChildren();
    if (children.isEmpty) return;
    final st = swiperState!;
    final sp = st.props;
    final int count = children.length;
    final int baseIdx = st.currentIndex.clamp(0, count - 1);
    final double mainSize = sp.vertical ? size.height : size.width;
    for (final slide in st.visibleSlides(count, mainSize)) {
      final snappedOffset = Offset(
        snapToPhysicalPixel(slide.offset.dx),
        snapToPhysicalPixel(slide.offset.dy),
      );
      ctx.paintChild(children[slide.slideIndex], off + snappedOffset);
    }
    if (sp.indicatorDots && count > 1) {
      paintSkylineSwiperIndicators(ctx.canvas, off & size, count, baseIdx, sp);
    }
  }

  void _paintRefresherBand(
    PaintingContext ctx,
    Offset off,
    double pullY,
    double currentScrollTop,
    double visibleHeight,
    SetScrollPropsOp sp,
  ) {
    final Rect visibleBand = Rect.fromLTWH(off.dx, off.dy, size.width, visibleHeight);
    ctx.canvas.save();
    ctx.canvas.clipRect(visibleBand);
    if (sp.refresherBackground.a > 0) {
      ctx.canvas.drawRect(
        visibleBand,
        Paint()
          ..color = Color.fromARGB(
            sp.refresherBackground.a,
            sp.refresherBackground.r,
            sp.refresherBackground.g,
            sp.refresherBackground.b,
          ),
      );
    }
    final Offset bandOrigin = Offset(off.dx, off.dy - currentScrollTop);
    final slotBox = refresherSlotChild;
    if (sp.refresherDefaultStyle == RefresherDefaultStyle.none && slotBox != null) {
      final double slotH = slotBox.computedSize.height > 0
          ? slotBox.computedSize.height
          : sp.refresherThreshold;
      ctx.paintChild(slotBox, Offset(bandOrigin.dx, bandOrigin.dy + pullY - slotH));
    } else if (sp.refresherDefaultStyle != RefresherDefaultStyle.none) {
      paintSkylineRefresherDots(
        canvas: ctx.canvas,
        offset: bandOrigin,
        boxWidth: size.width,
        pullY: pullY,
        scrollProps: sp,
        refresherState: refresherState,
        animPhase: refresherAnimPhase,
      );
    }
    ctx.canvas.restore();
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
      final double? heightMult = inp.lineHeight > 0 ? inp.lineHeight / fs : null;
      final builder = ui.ParagraphBuilder(
        ui.ParagraphStyle(
          textDirection: ui.TextDirection.ltr,
          maxLines: inp.multiline ? null : 1,
          ellipsis: inp.multiline ? null : '…',
          fontSize: fs,
          height: heightMult,
        ),
      )
        ..pushStyle(ui.TextStyle(color: color, fontSize: fs, height: heightMult))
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

  int? hitTestSwiperIndicatorDot(Offset localPosition) =>
      hit_walker.hitTestSwiperIndicatorDot(this, localPosition);

  RenderSkylineBox? hitTestSkylineNode(Offset localPosition) =>
      hit_walker.hitTestSkylineNode(this, localPosition);

  RenderSkylineBox? findScrollViewAt(Offset localPosition) =>
      hit_walker.findScrollViewAt(this, localPosition);

  RenderSkylineBox? findSwiperAt(Offset localPosition) =>
      hit_walker.findSwiperAt(this, localPosition);

  RenderSkylineBox? findDraggableSheetAt(Offset localPosition) =>
      hit_walker.findDraggableSheetAt(this, localPosition);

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
    _scrollTransformLayer.layer = null;
    _clipLayer.layer = null;
    _clipRectLayer.layer = null;
    _backdropFilterLayer.layer = null;
    super.dispose();
  }
}
