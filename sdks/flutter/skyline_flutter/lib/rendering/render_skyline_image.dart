import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import '../core/render_op.dart';
import 'render_skyline_svg.dart';

typedef ImageLoadedCallback = void Function(String src, ui.Image image);
typedef ImageErrorCallback = void Function(String src, String error);

/// Shared asynchronous image decoder & cache for Skyline `<image>` and `background-image`.
///
/// Decodes local files, `data:` base64 images, and `http(s)://` URLs directly inside
/// the Flutter isolate without needing a MethodChannel round-trip.
class SkylineImageCache {
  SkylineImageCache({this.appRootPath, this.appId});

  String? appRootPath;
  String? appId;
  final Map<String, ui.Image> _decoded = <String, ui.Image>{};
  final Map<String, List<({ImageLoadedCallback onLoaded, ImageErrorCallback? onError})>> _pending =
      <String, List<({ImageLoadedCallback onLoaded, ImageErrorCallback? onError})>>{};
  final Set<String> _failed = <String>{};

  ui.Image? get(String src) => _decoded[src];

  void resolve(
    String src, {
    required ImageLoadedCallback onLoaded,
    ImageErrorCallback? onError,
  }) {
    if (src.isEmpty || src.startsWith('data:image/svg+xml')) return;
    final cached = _decoded[src];
    if (cached != null) {
      onLoaded(src, cached);
      return;
    }
    if (_failed.contains(src)) {
      onError?.call(src, 'previous load failed');
      return;
    }
    final waiters = _pending[src];
    if (waiters != null) {
      waiters.add((onLoaded: onLoaded, onError: onError));
      return;
    }
    _pending[src] = <({ImageLoadedCallback onLoaded, ImageErrorCallback? onError})>[
      (onLoaded: onLoaded, onError: onError),
    ];
    unawaited(_loadAndDecode(src));
  }

  Future<void> _loadAndDecode(String src) async {
    try {
      final bytes = await _fetchBytes(src);
      if (bytes == null || bytes.isEmpty) {
        throw StateError('empty image payload for $src');
      }
      final codec = await ui.instantiateImageCodec(bytes);
      final frame = await codec.getNextFrame();
      codec.dispose();
      final image = frame.image;
      _decoded[src] = image;
      final waiters = _pending.remove(src) ?? const [];
      for (final w in waiters) {
        w.onLoaded(src, image);
      }
    } catch (e) {
      final waiters = _pending.remove(src) ?? const [];
      _failed.add(src);
      final msg = e.toString();
      for (final w in waiters) {
        w.onError?.call(src, msg);
      }
    }
  }

  Future<Uint8List?> _fetchBytes(String src) async {
    if (src.startsWith('data:')) {
      final comma = src.indexOf(',');
      if (comma <= 0) return null;
      final meta = src.substring(0, comma);
      final data = src.substring(comma + 1);
      if (meta.contains(';base64')) {
        return base64Decode(data);
      }
      return Uint8List.fromList(utf8.encode(Uri.decodeComponent(data)));
    }
    if (src.startsWith('http://') || src.startsWith('https://')) {
      final client = HttpClient();
      try {
        final req = await client.getUrl(Uri.parse(src));
        final resp = await req.close();
        if (resp.statusCode != 200) return null;
        final builder = BytesBuilder(copy: false);
        await for (final chunk in resp) {
          builder.add(chunk);
        }
        return builder.takeBytes();
      } finally {
        client.close();
      }
    }
    String cleaned = src;
    if (cleaned.startsWith('tinyapp://app/')) {
      cleaned = cleaned.substring('tinyapp://app/'.length);
    } else if (cleaned.startsWith('tinyapp://')) {
      cleaned = cleaned.substring('tinyapp://'.length);
    } else if (cleaned.startsWith('file://')) {
      cleaned = Uri.parse(cleaned).toFilePath();
    }
    final int queryIdx = cleaned.indexOf('?');
    if (queryIdx >= 0) {
      cleaned = cleaned.substring(0, queryIdx);
    }
    final File direct = File(cleaned);
    if (direct.existsSync()) {
      return direct.readAsBytes();
    }
    if (appRootPath != null && appRootPath!.isNotEmpty) {
      final rel = cleaned.startsWith('/') ? cleaned.substring(1) : cleaned;
      final candidates = <String>[
        '$appRootPath/$rel',
        if (appId != null && appId!.isNotEmpty) '$appRootPath/apps/$appId/assets/$rel',
        if (appId != null && appId!.isNotEmpty) '$appRootPath/apps/$appId/$rel',
      ];
      for (final path in candidates) {
        final candidate = File(path);
        if (candidate.existsSync()) {
          return candidate.readAsBytes();
        }
      }
    }
    return null;
  }

  void dispose() {
    for (final img in _decoded.values) {
      img.dispose();
    }
    _decoded.clear();
    _pending.clear();
    _failed.clear();
  }
}

/// Paint a decoded `ui.Image` using all 13 WeChat `<image mode="...">` modes.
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
  // First try parsing real SVG primitives (`<path>`, `<circle>`, `<rect>`, etc.).
  if (SkylineSvgRenderer.paintDataUri(canvas, bounds, dataUri)) {
    return;
  }
  final String lower = dataUri.toLowerCase();
  final bool darkStroke = lower.contains('%23000') || lower.contains('#000') || lower.contains('rgb(0');
  final ui.Color baseColor = darkStroke
      ? const ui.Color(0xFF353535)
      : const ui.Color(0xFFFFFFFF);

  // Draw the classic 12-spoke WeChat loading spinner inside `bounds`.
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
