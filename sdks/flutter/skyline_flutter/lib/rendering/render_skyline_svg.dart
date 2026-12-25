import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' as ui;

/// Lightweight, dependency-free SVG `data:image/svg+xml` parser & Canvas painter
/// supporting `viewBox`, `<path>`, `<rect>`, `<circle>`, `<ellipse>`, `<line>`,
/// `<polygon>`, `<polyline>`, `fill`, `stroke`, `stroke-width`, `opacity`,
/// `fill-opacity`, and `stroke-linecap` (ADR-0036 P1-6).
class ParsedSvgDocument {
  const ParsedSvgDocument({
    required this.viewBox,
    required this.elements,
  });

  final ui.Rect viewBox;
  final List<SvgDrawable> elements;
}

class SvgDrawable {
  const SvgDrawable({
    required this.path,
    this.fillColor,
    this.strokeColor,
    this.strokeWidth = 1.0,
    this.strokeCap = ui.StrokeCap.butt,
  });

  final ui.Path path;
  final ui.Color? fillColor;
  final ui.Color? strokeColor;
  final double strokeWidth;
  final ui.StrokeCap strokeCap;
}

class SkylineSvgRenderer {
  static final Map<String, ParsedSvgDocument?> _cache = <String, ParsedSvgDocument?>{};

  static ParsedSvgDocument? parseDataUri(String uri) {
    if (_cache.containsKey(uri)) return _cache[uri];
    final parsed = _parseInternal(uri);
    if (_cache.length > 128) _cache.clear();
    _cache[uri] = parsed;
    return parsed;
  }

  static bool paintDataUri(ui.Canvas canvas, ui.Rect target, String uri) {
    final doc = parseDataUri(uri);
    if (doc == null || doc.elements.isEmpty || target.isEmpty) return false;

    final double sx = doc.viewBox.width > 0 ? target.width / doc.viewBox.width : 1.0;
    final double sy = doc.viewBox.height > 0 ? target.height / doc.viewBox.height : 1.0;
    final double scale = math.min(sx, sy);
    final double dx = target.left + (target.width - doc.viewBox.width * scale) * 0.5;
    final double dy = target.top + (target.height - doc.viewBox.height * scale) * 0.5;

    canvas.save();
    canvas.translate(dx, dy);
    canvas.scale(scale, scale);
    canvas.translate(-doc.viewBox.left, -doc.viewBox.top);

    for (final el in doc.elements) {
      if (el.fillColor != null) {
        final paint = ui.Paint()
          ..color = el.fillColor!
          ..style = ui.PaintingStyle.fill
          ..isAntiAlias = true;
        canvas.drawPath(el.path, paint);
      }
      if (el.strokeColor != null && el.strokeWidth > 0) {
        final paint = ui.Paint()
          ..color = el.strokeColor!
          ..style = ui.PaintingStyle.stroke
          ..strokeWidth = el.strokeWidth
          ..strokeCap = el.strokeCap
          ..isAntiAlias = true;
        canvas.drawPath(el.path, paint);
      }
    }

    canvas.restore();
    return true;
  }

  static ParsedSvgDocument? _parseInternal(String uri) {
    final String? xml = _decodeSvgXml(uri);
    if (xml == null || xml.isEmpty) return null;

    final svgTagMatch = RegExp(r'<svg\b([^>]*)>', caseSensitive: false).firstMatch(xml);
    final svgAttrs = svgTagMatch != null ? _parseAttrs(svgTagMatch.group(1) ?? '') : <String, String>{};
    final viewBox = _parseViewBox(svgAttrs);

    final elements = <SvgDrawable>[];
    final tagPattern = RegExp(
      r'<(path|rect|circle|ellipse|line|polygon|polyline)\b([^>]*)/?>',
      caseSensitive: false,
    );
    for (final m in tagPattern.allMatches(xml)) {
      final tag = (m.group(1) ?? '').toLowerCase();
      final attrs = _parseAttrs(m.group(2) ?? '');
      final ui.Path? p = switch (tag) {
        'path' => _parsePathData(attrs['d'] ?? ''),
        'rect' => _buildRect(attrs),
        'circle' => _buildCircle(attrs),
        'ellipse' => _buildEllipse(attrs),
        'line' => _buildLine(attrs),
        'polygon' => _buildPoly(attrs['points'] ?? '', close: true),
        'polyline' => _buildPoly(attrs['points'] ?? '', close: false),
        _ => null,
      };
      if (p == null) continue;

      final double opacity = _num(attrs['opacity'], 1.0).clamp(0.0, 1.0);
      final double fillOp = (_num(attrs['fill-opacity'], 1.0) * opacity).clamp(0.0, 1.0);
      final double strokeOp = (_num(attrs['stroke-opacity'], 1.0) * opacity).clamp(0.0, 1.0);

      final String rawFill = (attrs['fill'] ?? (tag == 'line' || tag == 'polyline' ? 'none' : '#000000')).trim();
      final String rawStroke = (attrs['stroke'] ?? 'none').trim();
      final ui.Color? fillColor = _parseColor(rawFill, fillOp);
      final ui.Color? strokeColor = _parseColor(rawStroke, strokeOp);
      final double strokeWidth = _num(attrs['stroke-width'], 1.0);
      final ui.StrokeCap cap = switch ((attrs['stroke-linecap'] ?? '').trim().toLowerCase()) {
        'round' => ui.StrokeCap.round,
        'square' => ui.StrokeCap.square,
        _ => ui.StrokeCap.butt,
      };

      elements.add(
        SvgDrawable(
          path: p,
          fillColor: fillColor,
          strokeColor: strokeColor,
          strokeWidth: strokeWidth,
          strokeCap: cap,
        ),
      );
    }

    return ParsedSvgDocument(viewBox: viewBox, elements: elements);
  }

  static String? _decodeSvgXml(String uri) {
    final trimmed = uri.trim();
    if (trimmed.startsWith('<svg')) return trimmed;
    final lower = trimmed.toLowerCase();
    if (!lower.startsWith('data:image/svg+xml')) return null;
    final comma = trimmed.indexOf(',');
    if (comma < 0) return null;
    final meta = lower.substring(0, comma);
    final body = trimmed.substring(comma + 1);
    try {
      if (meta.contains(';base64')) {
        return utf8.decode(base64Decode(body.replaceAll(RegExp(r'\s+'), '')));
      }
      return Uri.decodeComponent(body);
    } catch (_) {
      return body;
    }
  }

  static Map<String, String> _parseAttrs(String raw) {
    final map = <String, String>{};
    final attrRe = RegExp(r'''([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')''');
    for (final m in attrRe.allMatches(raw)) {
      final key = (m.group(1) ?? '').toLowerCase();
      final val = m.group(2) ?? m.group(3) ?? '';
      map[key] = val;
    }
    return map;
  }

  static ui.Rect _parseViewBox(Map<String, String> attrs) {
    final vb = attrs['viewbox'];
    if (vb != null) {
      final nums = _parseNumberList(vb);
      if (nums.length >= 4 && nums[2] > 0 && nums[3] > 0) {
        return ui.Rect.fromLTWH(nums[0], nums[1], nums[2], nums[3]);
      }
    }
    final w = _num(attrs['width']?.replaceAll('px', ''), 24.0);
    final h = _num(attrs['height']?.replaceAll('px', ''), 24.0);
    return ui.Rect.fromLTWH(0, 0, w > 0 ? w : 24.0, h > 0 ? h : 24.0);
  }

  static ui.Path _buildRect(Map<String, String> a) {
    final x = _num(a['x'], 0);
    final y = _num(a['y'], 0);
    final w = _num(a['width'], 0);
    final h = _num(a['height'], 0);
    final rx = _num(a['rx'] ?? a['ry'], 0);
    final ry = _num(a['ry'] ?? a['rx'], 0);
    final p = ui.Path();
    if (rx > 0 || ry > 0) {
      p.addRRect(ui.RRect.fromRectXY(ui.Rect.fromLTWH(x, y, w, h), rx, ry));
    } else {
      p.addRect(ui.Rect.fromLTWH(x, y, w, h));
    }
    return p;
  }

  static ui.Path _buildCircle(Map<String, String> a) {
    final cx = _num(a['cx'], 0);
    final cy = _num(a['cy'], 0);
    final r = _num(a['r'], 0);
    return ui.Path()..addOval(ui.Rect.fromCircle(center: ui.Offset(cx, cy), radius: r));
  }

  static ui.Path _buildEllipse(Map<String, String> a) {
    final cx = _num(a['cx'], 0);
    final cy = _num(a['cy'], 0);
    final rx = _num(a['rx'], 0);
    final ry = _num(a['ry'], 0);
    return ui.Path()..addOval(ui.Rect.fromCenter(center: ui.Offset(cx, cy), width: rx * 2, height: ry * 2));
  }

  static ui.Path _buildLine(Map<String, String> a) {
    return ui.Path()
      ..moveTo(_num(a['x1'], 0), _num(a['y1'], 0))
      ..lineTo(_num(a['x2'], 0), _num(a['y2'], 0));
  }

  static ui.Path? _buildPoly(String points, {required bool close}) {
    final nums = _parseNumberList(points);
    if (nums.length < 4) return null;
    final p = ui.Path()..moveTo(nums[0], nums[1]);
    for (var i = 2; i + 1 < nums.length; i += 2) {
      p.lineTo(nums[i], nums[i + 1]);
    }
    if (close) p.close();
    return p;
  }

  static ui.Path? _parsePathData(String d) {
    if (d.trim().isEmpty) return null;
    final tokens = RegExp(r'[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?')
        .allMatches(d)
        .map((m) => m.group(0)!)
        .toList();
    if (tokens.isEmpty) return null;

    final path = ui.Path();
    double cx = 0, cy = 0, sx = 0, sy = 0;
    String cmd = '';
    var i = 0;

    double nextNum() => i < tokens.length ? (double.tryParse(tokens[i++]) ?? 0.0) : 0.0;
    bool hasNum() => i < tokens.length && !RegExp(r'^[a-zA-Z]$').hasMatch(tokens[i]);

    while (i < tokens.length) {
      if (RegExp(r'^[a-zA-Z]$').hasMatch(tokens[i])) {
        cmd = tokens[i++];
      }
      switch (cmd) {
        case 'M':
          cx = nextNum();
          cy = nextNum();
          sx = cx;
          sy = cy;
          path.moveTo(cx, cy);
          cmd = 'L';
        case 'm':
          cx += nextNum();
          cy += nextNum();
          sx = cx;
          sy = cy;
          path.moveTo(cx, cy);
          cmd = 'l';
        case 'L':
          cx = nextNum();
          cy = nextNum();
          path.lineTo(cx, cy);
        case 'l':
          cx += nextNum();
          cy += nextNum();
          path.lineTo(cx, cy);
        case 'H':
          cx = nextNum();
          path.lineTo(cx, cy);
        case 'h':
          cx += nextNum();
          path.lineTo(cx, cy);
        case 'V':
          cy = nextNum();
          path.lineTo(cx, cy);
        case 'v':
          cy += nextNum();
          path.lineTo(cx, cy);
        case 'C':
          final x1 = nextNum(), y1 = nextNum(), x2 = nextNum(), y2 = nextNum();
          cx = nextNum();
          cy = nextNum();
          path.cubicTo(x1, y1, x2, y2, cx, cy);
        case 'c':
          final x1 = cx + nextNum(), y1 = cy + nextNum(), x2 = cx + nextNum(), y2 = cy + nextNum();
          cx += nextNum();
          cy += nextNum();
          path.cubicTo(x1, y1, x2, y2, cx, cy);
        case 'Q':
          final qx = nextNum(), qy = nextNum();
          cx = nextNum();
          cy = nextNum();
          path.quadraticBezierTo(qx, qy, cx, cy);
        case 'q':
          final qx = cx + nextNum(), qy = cy + nextNum();
          cx += nextNum();
          cy += nextNum();
          path.quadraticBezierTo(qx, qy, cx, cy);
        case 'Z':
        case 'z':
          path.close();
          cx = sx;
          cy = sy;
          if (!hasNum()) cmd = '';
        default:
          i++;
      }
    }
    return path;
  }

  static List<double> _parseNumberList(String raw) {
    return RegExp(r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?')
        .allMatches(raw)
        .map((m) => double.tryParse(m.group(0)!) ?? 0.0)
        .toList();
  }

  static double _num(String? raw, double fallback) =>
      raw == null ? fallback : (double.tryParse(raw.trim()) ?? fallback);

  static ui.Color? _parseColor(String raw, double alphaScale) {
    final s = raw.trim().toLowerCase();
    if (s.isEmpty || s == 'none' || s == 'transparent') return null;
    if (s == 'white' || s == '#fff' || s == '#ffffff') {
      return ui.Color.fromARGB((255 * alphaScale).round().clamp(0, 255), 255, 255, 255);
    }
    if (s == 'black' || s == '#000' || s == '#000000' || s == 'currentcolor') {
      return ui.Color.fromARGB((255 * alphaScale).round().clamp(0, 255), 0, 0, 0);
    }
    if (s.startsWith('#')) {
      final hex = s.substring(1);
      if (hex.length == 3) {
        final r = int.tryParse(hex[0] * 2, radix: 16) ?? 0;
        final g = int.tryParse(hex[1] * 2, radix: 16) ?? 0;
        final b = int.tryParse(hex[2] * 2, radix: 16) ?? 0;
        return ui.Color.fromARGB((255 * alphaScale).round().clamp(0, 255), r, g, b);
      }
      if (hex.length == 6 || hex.length == 8) {
        final r = int.tryParse(hex.substring(0, 2), radix: 16) ?? 0;
        final g = int.tryParse(hex.substring(2, 4), radix: 16) ?? 0;
        final b = int.tryParse(hex.substring(4, 6), radix: 16) ?? 0;
        final a = hex.length == 8 ? (int.tryParse(hex.substring(6, 8), radix: 16) ?? 255) : 255;
        return ui.Color.fromARGB((a * alphaScale).round().clamp(0, 255), r, g, b);
      }
    }
    final rgb = RegExp(r'rgba?\(([^)]+)\)').firstMatch(s);
    if (rgb != null) {
      final parts = rgb.group(1)!.split(',').map((e) => double.tryParse(e.trim()) ?? 0.0).toList();
      if (parts.length >= 3) {
        final a = parts.length >= 4 ? parts[3] : 1.0;
        return ui.Color.fromARGB(
          (a * alphaScale * 255).round().clamp(0, 255),
          parts[0].round().clamp(0, 255),
          parts[1].round().clamp(0, 255),
          parts[2].round().clamp(0, 255),
        );
      }
    }
    return null;
  }
}
