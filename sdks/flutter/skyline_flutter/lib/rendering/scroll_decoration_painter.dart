import 'dart:math' as math;
import 'dart:ui' as ui;

import '../interaction/refresher_state.dart';
import '../protocol/render_op_types.dart';
import '../protocol/render_ops.dart';

/// Paint WeChat's default 3-dot pull-to-refresh indicator inside the revealed band.
void paintSkylineRefresherDots({
  required ui.Canvas canvas,
  required ui.Offset offset,
  required double boxWidth,
  required double pullY,
  required SetScrollPropsOp scrollProps,
  required SkylineRefresherState refresherState,
  required double animPhase,
}) {
  final bool isWhite = scrollProps.refresherDefaultStyle == RefresherDefaultStyle.white;
  final ui.Color baseColor = isWhite ? const ui.Color(0xFFFFFFFF) : const ui.Color(0xFF000000);
  const double threshold = 55.0;
  final double centerY = offset.dy + pullY - math.min(pullY * 0.5, 27.5);
  final double centerX = offset.dx + boxWidth * 0.5;
  final double progress = pullY <= 17.0
      ? 0.0
      : ((pullY - 17.0) / (threshold - 17.0)).clamp(0.0, 1.0);
  final double spread = refresherState == SkylineRefresherState.refreshing
      ? 13.0
      : (13.0 * progress);
  const double radius = 3.5;

  double dotAlpha(int index) {
    if (refresherState == SkylineRefresherState.refreshing) {
      final double phase = (animPhase * 3.0 - index).abs();
      final double dist = math.min(phase, 3.0 - phase);
      final double pulse = (1.0 - dist.clamp(0.0, 1.0));
      return isWhite ? (0.45 + 0.50 * pulse) : (0.25 + 0.45 * pulse);
    }
    final double fade = (pullY / 24.0).clamp(0.0, 1.0);
    return (isWhite ? 0.55 : 0.30) * fade;
  }

  final offsets = <double>[-spread, 0.0, spread];
  for (var i = 0; i < 3; i++) {
    final paint = ui.Paint()..color = baseColor.withValues(alpha: dotAlpha(i));
    canvas.drawCircle(ui.Offset(centerX + offsets[i], centerY), radius, paint);
  }
}

/// Paint vertical and/or horizontal transient scrollbar thumbs for `<scroll-view>`.
void paintSkylineScrollbars({
  required ui.Canvas canvas,
  required ui.Offset offset,
  required ui.Size viewportSize,
  required ui.Size contentSize,
  required double scrollLeft,
  required double scrollTop,
  required double scrollbarOpacity,
  required SetScrollPropsOp scrollProps,
}) {
  final paint = ui.Paint()
    ..color = ui.Color.fromARGB((scrollbarOpacity * 96).round().clamp(0, 255), 0, 0, 0);
  const double thickness = 3.0;
  const double margin = 3.0;
  const double minThumb = 24.0;

  if (scrollProps.scrollY && contentSize.height > viewportSize.height + 1.0) {
    final double trackH = math.max(1.0, viewportSize.height - margin * 2);
    final double maxY = contentSize.height - viewportSize.height;
    final double overscroll = scrollTop < 0
        ? -scrollTop
        : (scrollTop > maxY ? scrollTop - maxY : 0.0);
    final double baseThumb = (viewportSize.height / contentSize.height) * trackH;
    final double thumbH = math.max(minThumb, baseThumb - overscroll * 0.5).clamp(minThumb, trackH);
    final double ratio = maxY > 0 ? (scrollTop.clamp(0.0, maxY) / maxY) : 0.0;
    final double thumbTop = offset.dy + margin + ratio * (trackH - thumbH);
    final rect = ui.RRect.fromRectAndRadius(
      ui.Rect.fromLTWH(offset.dx + viewportSize.width - margin - thickness, thumbTop, thickness, thumbH),
      const ui.Radius.circular(thickness * 0.5),
    );
    canvas.drawRRect(rect, paint);
  }

  if (scrollProps.scrollX && contentSize.width > viewportSize.width + 1.0) {
    final double trackW = math.max(1.0, viewportSize.width - margin * 2);
    final double maxX = contentSize.width - viewportSize.width;
    final double overscroll = scrollLeft < 0
        ? -scrollLeft
        : (scrollLeft > maxX ? scrollLeft - maxX : 0.0);
    final double baseThumb = (viewportSize.width / contentSize.width) * trackW;
    final double thumbW = math.max(minThumb, baseThumb - overscroll * 0.5).clamp(minThumb, trackW);
    final double ratio = maxX > 0 ? (scrollLeft.clamp(0.0, maxX) / maxX) : 0.0;
    final double thumbLeft = offset.dx + margin + ratio * (trackW - thumbW);
    final rect = ui.RRect.fromRectAndRadius(
      ui.Rect.fromLTWH(thumbLeft, offset.dy + viewportSize.height - margin - thickness, thumbW, thickness),
      const ui.Radius.circular(thickness * 0.5),
    );
    canvas.drawRRect(rect, paint);
  }
}

/// Compute indicator dot center coordinates shared by painting and tap hit-testing.
List<ui.Offset> skylineSwiperIndicatorCenters(
  ui.Rect bounds,
  int count,
  SetSwiperPropsOp sp,
) {
  const double spacing = 14.0;
  final double totalSpan = (count - 1) * spacing;
  if (sp.vertical) {
    final double startY = bounds.center.dy - totalSpan * 0.5;
    final double x = bounds.right - 12.0;
    return <ui.Offset>[for (var i = 0; i < count; i++) ui.Offset(x, startY + i * spacing)];
  }
  final double startX = bounds.center.dx - totalSpan * 0.5;
  final double y = bounds.bottom - 12.0;
  return <ui.Offset>[for (var i = 0; i < count; i++) ui.Offset(startX + i * spacing, y)];
}

void paintSkylineSwiperIndicators(
  ui.Canvas canvas,
  ui.Rect bounds,
  int count,
  int activeIdx,
  SetSwiperPropsOp sp,
) {
  const double dotRadius = 4.0;
  final ui.Color inactiveColor = ui.Color.fromARGB(
    sp.indicatorColor.a,
    sp.indicatorColor.r,
    sp.indicatorColor.g,
    sp.indicatorColor.b,
  );
  final ui.Color activeColor = ui.Color.fromARGB(
    sp.indicatorActiveColor.a,
    sp.indicatorActiveColor.r,
    sp.indicatorActiveColor.g,
    sp.indicatorActiveColor.b,
  );
  final centers = skylineSwiperIndicatorCenters(bounds, count, sp);
  for (var i = 0; i < centers.length; i++) {
    final paint = ui.Paint()..color = i == activeIdx ? activeColor : inactiveColor;
    canvas.drawCircle(centers[i], dotRadius, paint);
  }
}
