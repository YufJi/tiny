import 'dart:math' as math;
import 'dart:ui' as ui;

import '../protocol/render_op_types.dart';

/// Snap a logical-pixel coordinate to the active display's physical pixel grid
/// so GPU layer translation and scroll offsets stay crisp on 2x/3x screens.
double snapToPhysicalPixel(double logicalPx) {
  final views = ui.PlatformDispatcher.instance.views;
  final double dpr = views.isNotEmpty ? views.first.devicePixelRatio : 1.0;
  if (dpr <= 0.0 || !dpr.isFinite) return logicalPx;
  return (logicalPx * dpr).roundToDouble() / dpr;
}

bool hasNonZeroBorderRadius(List<double> borderRadius) =>
    borderRadius[0].abs() > 0.01 ||
    borderRadius[1].abs() > 0.01 ||
    borderRadius[2].abs() > 0.01 ||
    borderRadius[3].abs() > 0.01;

/// Returns true when the box is a circle (`width ≈ height` and every corner
/// radius reaches at least half the side). Drawing circles via `drawOval`
/// avoids Impeller OpenGLES RRect SDF artifacts on Android emulators/GPUs.
bool isSkylineCircle(ui.Rect bounds, List<double> borderRadius) {
  if (bounds.width <= 0 || bounds.height <= 0) return false;
  if ((bounds.width - bounds.height).abs() > 0.5) return false;
  final double half = math.min(bounds.width, bounds.height) * 0.5;
  for (var i = 0; i < 4; i++) {
    final double raw = borderRadius[i];
    final double r = raw < 0 ? (-raw) * math.min(bounds.width, bounds.height) : raw;
    if (r < half - 0.1) return false;
  }
  return true;
}

/// Build an [ui.RRect] resolving negative percentage radii against the shorter side.
ui.RRect buildSkylineRRect(ui.Rect bounds, List<double> borderRadius) {
  final minSide = math.min(bounds.width, bounds.height);
  final maxR = minSide > 0 ? minSide * 0.5 : 0.0;
  double clampR(double r) {
    final resolved = r < 0 ? (-r) * (minSide > 0 ? minSide : 0.0) : r;
    return resolved.clamp(0.0, maxR);
  }
  return ui.RRect.fromRectAndCorners(
    bounds,
    topLeft: ui.Radius.circular(clampR(borderRadius[0])),
    topRight: ui.Radius.circular(clampR(borderRadius[1])),
    bottomRight: ui.Radius.circular(clampR(borderRadius[2])),
    bottomLeft: ui.Radius.circular(clampR(borderRadius[3])),
  );
}

void paintSkylineOutsetShadows(
  ui.Canvas canvas,
  ui.RRect rrect,
  List<BoxShadowOp> boxShadows, {
  bool isCircle = false,
}) {
  for (final s in boxShadows) {
    if (s.inset) continue;
    final paint = ui.Paint()
      ..color = ui.Color.fromARGB(s.color.a, s.color.r, s.color.g, s.color.b);
    if (s.blur > 0) {
      paint.maskFilter = ui.MaskFilter.blur(ui.BlurStyle.normal, s.blur * 0.5);
    }
    if (isCircle) {
      final shadowBounds = rrect.outerRect.shift(ui.Offset(s.offsetX, s.offsetY)).inflate(s.spread);
      canvas.drawOval(shadowBounds, paint);
    } else {
      final shadowRect = rrect.shift(ui.Offset(s.offsetX, s.offsetY)).inflate(s.spread);
      canvas.drawRRect(shadowRect, paint);
    }
  }
}

void paintSkylineLinearGradient(
  ui.Canvas canvas,
  ui.Rect bounds,
  ui.RRect rrect,
  double angleDeg,
  List<GradientStopOp> gradientStops,
) {
  final double rad = (angleDeg - 90.0) * math.pi / 180.0;
  final double dx = math.cos(rad);
  final double dy = math.sin(rad);
  final ui.Offset center = bounds.center;
  final double halfLen = (bounds.width * dx.abs() + bounds.height * dy.abs()) * 0.5;
  final ui.Offset start = center - ui.Offset(dx * halfLen, dy * halfLen);
  final ui.Offset end = center + ui.Offset(dx * halfLen, dy * halfLen);

  final colors = <ui.Color>[
    for (final s in gradientStops)
      ui.Color.fromARGB(s.color.a, s.color.r, s.color.g, s.color.b),
  ];
  final bool hasPositions = gradientStops.any((s) => s.position != null);
  final List<double>? stops = hasPositions
      ? <double>[
          for (var i = 0; i < gradientStops.length; i++)
            gradientStops[i].position ?? (i / (gradientStops.length - 1)),
        ]
      : null;
  final shader = ui.Gradient.linear(start, end, colors, stops);
  canvas.drawRRect(rrect, ui.Paint()..shader = shader);
}

void paintSkylineBorders(
  ui.Canvas canvas,
  ui.Rect bounds,
  ui.RRect rrect,
  List<BorderEdgeOp> borders, {
  bool isCircle = false,
}) {
  final top = borders[0];
  final right = borders[1];
  final bottom = borders[2];
  final left = borders[3];
  if (top.width <= 0 && right.width <= 0 && bottom.width <= 0 && left.width <= 0) {
    return;
  }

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
    final paint = ui.Paint()
      ..style = ui.PaintingStyle.stroke
      ..strokeWidth = top.width
      ..color = ui.Color.fromARGB(top.color.a, top.color.r, top.color.g, top.color.b);
    if (isCircle) {
      canvas.drawOval(bounds.deflate(top.width * 0.5), paint);
    } else {
      canvas.drawRRect(rrect.deflate(top.width * 0.5), paint);
    }
    return;
  }

  void drawEdge(BorderEdgeOp edge, ui.Offset a, ui.Offset b) {
    if (edge.width <= 0 || edge.style == BorderLineStyle.none) return;
    final paint = ui.Paint()
      ..style = ui.PaintingStyle.stroke
      ..strokeWidth = edge.width
      ..color = ui.Color.fromARGB(edge.color.a, edge.color.r, edge.color.g, edge.color.b);
    if (edge.style == BorderLineStyle.dashed || edge.style == BorderLineStyle.dotted) {
      final double dash = edge.style == BorderLineStyle.dotted ? edge.width : edge.width * 3.0;
      final double gap = edge.style == BorderLineStyle.dotted ? edge.width : edge.width * 2.0;
      final double total = (b - a).distance;
      if (total <= 0) return;
      final ui.Offset dir = (b - a) / total;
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

  drawEdge(
    top,
    ui.Offset(bounds.left, bounds.top + top.width * 0.5),
    ui.Offset(bounds.right, bounds.top + top.width * 0.5),
  );
  drawEdge(
    right,
    ui.Offset(bounds.right - right.width * 0.5, bounds.top),
    ui.Offset(bounds.right - right.width * 0.5, bounds.bottom),
  );
  drawEdge(
    bottom,
    ui.Offset(bounds.left, bounds.bottom - bottom.width * 0.5),
    ui.Offset(bounds.right, bounds.bottom - bottom.width * 0.5),
  );
  drawEdge(
    left,
    ui.Offset(bounds.left + left.width * 0.5, bounds.top),
    ui.Offset(bounds.left + left.width * 0.5, bounds.bottom),
  );
}

void paintSkylineInspectorHighlight(ui.Canvas canvas, ui.Rect bounds) {
  canvas.drawRect(bounds, ui.Paint()..color = const ui.Color(0x4442A5F5));
  canvas.drawRect(
    bounds,
    ui.Paint()
      ..style = ui.PaintingStyle.stroke
      ..strokeWidth = 1.5
      ..color = const ui.Color(0xFF1E88E5),
  );
}
