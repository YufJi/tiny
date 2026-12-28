import 'package:flutter/rendering.dart';

import '../protocol/render_op_types.dart';
import 'render_skyline_box.dart';
import 'scroll_decoration_painter.dart';

/// Generic reverse z-order hit-test walk over a [RenderSkylineBox] subtree.
///
/// Unifies node hit-testing, `<scroll-view>` lookup, `<swiper>` lookup, and
/// `<draggable-sheet>` lookup into one single coordinate-transforming traversal.
RenderSkylineBox? _walkReverseZOrder(
  RenderSkylineBox box,
  Offset localPosition, {
  required bool applySheetTranslate,
  required bool clipAtSwiper,
  required bool walkSwiperSlides,
  required bool Function(RenderSkylineBox node) matches,
}) {
  if (!box.visible) return null;
  final Offset shiftedPos = applySheetTranslate && box.sheetTranslateY.abs() > 0.01
      ? localPosition - Offset(0, box.sheetTranslateY)
      : localPosition;
  final bool inside = (Offset.zero & box.size).contains(shiftedPos);
  final bool clips = box.clipOverflow ||
      box.kind == RenderNodeKind.scrollView ||
      (clipAtSwiper && box.kind == RenderNodeKind.swiper);
  if (clips && !inside) return null;

  if (walkSwiperSlides && box.kind == RenderNodeKind.swiper && box.swiperState != null) {
    if (!inside) return null;
    final slides = box.sortedChildren();
    if (slides.isNotEmpty) {
      final st = box.swiperState!;
      final double mainSize = st.props.vertical ? box.size.height : box.size.width;
      final placements = st.visibleSlides(slides.length, mainSize);
      for (var i = placements.length - 1; i >= 0; i--) {
        final placement = placements[i];
        final hit = _walkReverseZOrder(
          slides[placement.slideIndex],
          shiftedPos - placement.offset,
          applySheetTranslate: applySheetTranslate,
          clipAtSwiper: clipAtSwiper,
          walkSwiperSlides: walkSwiperSlides,
          matches: matches,
        );
        if (hit != null) return hit;
      }
    }
    return matches(box) ? box : null;
  }

  final Offset childPos = box.kind == RenderNodeKind.scrollView
      ? shiftedPos + Offset(box.scrollLeft, box.scrollTop - box.refresherPullDistance)
      : shiftedPos;
  final sorted = box.sortedChildren();
  for (var i = sorted.length - 1; i >= 0; i--) {
    final child = sorted[i];
    if (box.isRefresherSlotChild(child)) continue;
    final pd = child.parentData! as SkylineBoxParentData;
    final found = _walkReverseZOrder(
      child,
      childPos - pd.offset,
      applySheetTranslate: applySheetTranslate,
      clipAtSwiper: clipAtSwiper,
      walkSwiperSlides: walkSwiperSlides,
      matches: matches,
    );
    if (found != null) return found;
  }

  return inside && matches(box) ? box : null;
}

/// Hit-test in reverse paint order (`z-index` descending) to resolve the topmost
/// interactive Skyline node under `localPosition`.
RenderSkylineBox? hitTestSkylineNode(RenderSkylineBox root, Offset localPosition) =>
    _walkReverseZOrder(
      root,
      localPosition,
      applySheetTranslate: true,
      clipAtSwiper: false,
      walkSwiperSlides: true,
      matches: (box) =>
          box.pointerEvents != PointerEventsMode.none && box.kind != RenderNodeKind.text,
    );

/// Find the innermost `<scroll-view>` box containing `localPosition`.
RenderSkylineBox? findScrollViewAt(RenderSkylineBox root, Offset localPosition) =>
    _walkReverseZOrder(
      root,
      localPosition,
      applySheetTranslate: false,
      clipAtSwiper: false,
      walkSwiperSlides: false,
      matches: (box) => box.kind == RenderNodeKind.scrollView && box.scrollProps != null,
    );

/// Find the innermost `<swiper>` box containing `localPosition`.
RenderSkylineBox? findSwiperAt(RenderSkylineBox root, Offset localPosition) =>
    _walkReverseZOrder(
      root,
      localPosition,
      applySheetTranslate: false,
      clipAtSwiper: true,
      walkSwiperSlides: false,
      matches: (box) => box.kind == RenderNodeKind.swiper && box.swiperState != null,
    );

/// Find the innermost `<draggable-sheet>` box containing `localPosition`.
RenderSkylineBox? findDraggableSheetAt(RenderSkylineBox root, Offset localPosition) =>
    _walkReverseZOrder(
      root,
      localPosition,
      applySheetTranslate: true,
      clipAtSwiper: false,
      walkSwiperSlides: false,
      matches: (box) => box.kind == RenderNodeKind.draggableSheet && box.sheetState != null,
    );

/// Return the slide index if `localPosition` taps a visible `<swiper>` indicator dot.
int? hitTestSwiperIndicatorDot(RenderSkylineBox swiperBox, Offset localPosition) {
  final st = swiperBox.swiperState;
  if (swiperBox.kind != RenderNodeKind.swiper || st == null || !st.props.indicatorDots) {
    return null;
  }
  final count = swiperBox.childCount;
  if (count <= 1) return null;
  final centers = skylineSwiperIndicatorCenters(Offset.zero & swiperBox.size, count, st.props);
  for (var i = 0; i < centers.length; i++) {
    if ((localPosition - centers[i]).distance <= 12.0) {
      return i;
    }
  }
  return null;
}

/// Walk up from `start` (inclusive) to find the innermost `<scroll-view>` supporting `axis`.
RenderSkylineBox? findScrollableOnAxis(RenderSkylineBox? start, Axis axis) {
  RenderObject? node = start;
  while (node is RenderSkylineBox) {
    final sp = node.scrollProps;
    if (node.kind == RenderNodeKind.scrollView &&
        sp != null &&
        sp.scrollEnabled &&
        (axis == Axis.horizontal ? sp.scrollX : sp.scrollY)) {
      return node;
    }
    node = node.parent;
  }
  return null;
}

/// Walk up from `sv.parent` to find the nearest ancestor `<scroll-view>` supporting `axis`.
RenderSkylineBox? findAncestorScrollableOnAxis(RenderSkylineBox sv, Axis axis) {
  final parent = sv.parent;
  return parent is RenderSkylineBox ? findScrollableOnAxis(parent, axis) : null;
}
