import 'dart:math' as math;
import 'dart:ui' as ui;

import '../protocol/render_op_types.dart';
import 'render_skyline_svg.dart';

/// Paint a decoded `ui.Image` using all 14 WeChat `<image mode="...">` modes.
void paintSkylineImage(
  ui.Canvas canvas,
  ui.Image image,
  ui.Rect dstBox,
  ImageResizeMode mode,
) {
  if (dstBox.width <= 0 || dstBox.height <= 0) return;
  final double natW = image.width.toDouble();
  final double natH = image.height.toDouble();
  if (natW <= 0 || natH <= 0) return;

  final ui.Rect fullSrc = ui.Rect.fromLTWH(0, 0, natW, natH);
  ui.Rect src = fullSrc;
  ui.Rect dst = dstBox;

  switch (mode) {
    case ImageResizeMode.scaleToFill:
    case ImageResizeMode.widthFix:
    case ImageResizeMode.heightFix:
      break;
    case ImageResizeMode.aspectFit:
      final scale = math.min(dstBox.width / natW, dstBox.height / natH);
      final dw = natW * scale;
      final dh = natH * scale;
      dst = ui.Rect.fromLTWH(
        dstBox.left + (dstBox.width - dw) * 0.5,
        dstBox.top + (dstBox.height - dh) * 0.5,
        dw,
        dh,
      );
    case ImageResizeMode.aspectFill:
      final scale = math.max(dstBox.width / natW, dstBox.height / natH);
      final sw = dstBox.width / scale;
      final sh = dstBox.height / scale;
      src = ui.Rect.fromLTWH((natW - sw) * 0.5, (natH - sh) * 0.5, sw, sh);
    default:
      final bool isLeft =
          mode == ImageResizeMode.left ||
          mode == ImageResizeMode.topLeft ||
          mode == ImageResizeMode.bottomLeft;
      final bool isRight =
          mode == ImageResizeMode.right ||
          mode == ImageResizeMode.topRight ||
          mode == ImageResizeMode.bottomRight;
      final bool isTop =
          mode == ImageResizeMode.top ||
          mode == ImageResizeMode.topLeft ||
          mode == ImageResizeMode.topRight;
      final bool isBottom =
          mode == ImageResizeMode.bottom ||
          mode == ImageResizeMode.bottomLeft ||
          mode == ImageResizeMode.bottomRight;
      final double dx = isLeft
          ? 0.0
          : isRight
              ? dstBox.width - natW
              : (dstBox.width - natW) * 0.5;
      final double dy = isTop
          ? 0.0
          : isBottom
              ? dstBox.height - natH
              : (dstBox.height - natH) * 0.5;
      dst = ui.Rect.fromLTWH(dstBox.left + dx, dstBox.top + dy, natW, natH);
  }

  final paint = ui.Paint()..filterQuality = ui.FilterQuality.medium;
  canvas.drawImageRect(image, src, dst, paint);
}

/// Lightweight built-in SVG data-URI painter for Skyline UA assets (such as
/// WeChat's `button.wx-button-loading::before` 12-spoke spinner) with zero extra deps.
void paintInlineSvgDataUri(ui.Canvas canvas, ui.Rect bounds, String dataUri) {
  if (bounds.width <= 0 || bounds.height <= 0) return;
  if (SkylineSvgRenderer.paintDataUri(canvas, bounds, dataUri)) {
    return;
  }
  final String lower = dataUri.toLowerCase();
  final bool darkStroke =
      lower.contains('%23000') || lower.contains('#000') || lower.contains('rgb(0');
  final ui.Color baseColor = darkStroke
      ? const ui.Color(0xFF353535)
      : const ui.Color(0xFFFFFFFF);

  final center = bounds.center;
  final double outerR = math.min(bounds.width, bounds.height) * 0.45;
  final double innerR = outerR * 0.48;
  final double strokeW = math.max(1.2, outerR * 0.18);
  final paint = ui.Paint()
    ..style = ui.PaintingStyle.stroke
    ..strokeWidth = strokeW
    ..strokeCap = ui.StrokeCap.round;

  for (var i = 0; i < 12; i++) {
    final double angle = (i * math.pi * 2.0) / 12.0;
    final double alpha = 0.18 + 0.82 * ((i + 1) / 12.0);
    paint.color = baseColor.withValues(alpha: alpha);
    final cosA = math.cos(angle);
    final sinA = math.sin(angle);
    canvas.drawLine(
      ui.Offset(center.dx + cosA * innerR, center.dy + sinA * innerR),
      ui.Offset(center.dx + cosA * outerR, center.dy + sinA * outerR),
      paint,
    );
  }
}
