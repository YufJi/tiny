import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show rootBundle;

/// Dart model of Rust `tiny-skyline-core`'s `DisplayList` JSON.
class SkylineDisplayList {
  const SkylineDisplayList({
    required this.width,
    required this.height,
    required this.commands,
  });

  final double width;
  final double height;
  final List<Map<String, dynamic>> commands;

  factory SkylineDisplayList.fromJson(Map<String, dynamic> json) {
    return SkylineDisplayList(
      width: (json['width'] as num).toDouble(),
      height: (json['height'] as num).toDouble(),
      commands: (json['commands'] as List<dynamic>)
          .map((item) => (item as Map).cast<String, dynamic>())
          .toList(growable: false),
    );
  }
}

Future<SkylineDisplayList> loadSkylineDisplayList([
  String assetPath = 'assets/display-list.json',
]) async {
  final text = await rootBundle.loadString(assetPath);
  return SkylineDisplayList.fromJson(jsonDecode(text) as Map<String, dynamic>);
}

Future<Map<String, ui.Image>> loadSkylineDisplayListImages(
  SkylineDisplayList list,
) async {
  final sources = <String>{};
  for (final command in list.commands) {
    if (command['op'] == 'drawImage' && command['src'] is String) {
      sources.add(command['src'] as String);
    }
  }
  final images = <String, ui.Image>{};
  for (final src in sources) {
    final data = await rootBundle.load(src);
    final bytes = data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
    final codec = await ui.instantiateImageCodec(bytes);
    final frame = await codec.getNextFrame();
    images[src] = frame.image;
  }
  return images;
}

class _PaintState {
  final List<double> opacityStack = <double>[];
  double opacity = 1.0;
}

Color _rgba(dynamic value, [double opacity = 1.0]) {
  final list = value as List<dynamic>;
  final r = (list[0] as num).toInt();
  final g = (list[1] as num).toInt();
  final b = (list[2] as num).toInt();
  final a = list.length > 3 ? (list[3] as num).toInt() : 255;
  return Color.fromARGB(a, r, g, b).withValues(alpha: (a / 255.0) * opacity);
}

double _num(dynamic value, [double fallback = 0]) =>
    value is num ? value.toDouble() : fallback;

List<double> _nums(dynamic value, int count) {
  final list = value as List<dynamic>;
  return List<double>.generate(
    count,
    (index) => index < list.length ? (list[index] as num).toDouble() : 0.0,
  );
}

Path _roundedPath(
  double x,
  double y,
  double w,
  double h,
  List<double> radii,
) {
  final rect = Rect.fromLTWH(x, y, w, h);
  if (radii.every((radius) => radius <= 0)) {
    return Path()..addRect(rect);
  }
  final r = RRect.fromRectAndCorners(
    rect,
    topLeft: Radius.circular(radii[0]),
    topRight: Radius.circular(radii[1]),
    bottomRight: Radius.circular(radii[2]),
    bottomLeft: Radius.circular(radii[3]),
  );
  return Path()..addRRect(r);
}

FontWeight _fontWeight(String? value) {
  final parsed = int.tryParse(value ?? '') ?? 400;
  final index = (parsed ~/ 100).clamp(1, 9) - 1;
  return FontWeight.values[index];
}

String? _fontFamily(String? raw) {
  if (raw == null || raw.isEmpty) return null;
  final parts = raw
      .split(',')
      .map((part) => part.trim().replaceAll('"', '').replaceAll("'", ''))
      .where((part) => part.isNotEmpty)
      .toList();
  // The CSS list starts with the system font stack (-apple-system,
  // BlinkMacSystemFont): let Flutter's default platform font handle it and
  // fall back to PingFang for CJK, exactly like CoreText's systemFont
  // measurement did. Do not force the later "PingFang SC" entry for Latin.
  if (parts.any((part) => part == '-apple-system' || part == '-apple-system-font' || part == 'BlinkMacSystemFont')) {
    return null;
  }
  const skip = <String>{
    'sans-serif',
    'Helvetica Neue',
    'Helvetica',
  };
  for (final part in parts) {
    if (!skip.contains(part)) return part;
  }
  return null;
}

TextAlign _textAlign(String? value) {
  switch (value) {
    case 'center':
      return TextAlign.center;
    case 'right':
      return TextAlign.right;
    default:
      return TextAlign.left;
  }
}

TextStyle _textStyle(Map<String, dynamic> cmd, double opacity) {
  final fontSize = math.max(1.0, _num(cmd['fontSize'], 16.0));
  final lineHeight = math.max(fontSize, _num(cmd['lineHeight'], fontSize * 1.35));
  return TextStyle(
    fontSize: fontSize,
    height: lineHeight / fontSize,
    color: _rgba(cmd['color'], opacity),
    fontWeight: _fontWeight(cmd['fontWeight'] as String?),
    fontStyle: cmd['fontStyle'] == 'italic' || cmd['fontStyle'] == 'oblique'
        ? FontStyle.italic
        : FontStyle.normal,
    fontFamily: _fontFamily(cmd['fontFamily'] as String?),
  );
}

class SkylineDisplayListPainter extends CustomPainter {
  SkylineDisplayListPainter({
    required this.list,
    required this.images,
    this.origin = Offset.zero,
    this.paintBackground = true,
    this.clipToBounds = true,
    this.scale,
  });

  final SkylineDisplayList list;
  final Map<String, ui.Image> images;

  /// Page-space origin of these commands (used by Sliver child painters, whose
  /// commands still carry absolute page coordinates).
  final Offset origin;
  final bool paintBackground;
  final bool clipToBounds;

  /// Overrides the width-fit scale; child subtree painters use 1.0 because the
  /// Sliver item box is not a page-width viewport (horizontal slivers etc.).
  final double? scale;

  @override
  void paint(Canvas canvas, Size size) {
    final scale = this.scale ?? size.width / list.width;
    canvas.save();
    canvas.scale(scale);
    if (clipToBounds) {
      canvas.clipRect(Rect.fromLTWH(0, 0, list.width, list.height));
    }
    if (paintBackground) {
      canvas.drawRect(
        Rect.fromLTWH(0, 0, list.width, list.height),
        Paint()..color = const Color(0xFFFFFFFF),
      );
    }
    if (origin != Offset.zero) {
      canvas.translate(-origin.dx, -origin.dy);
    }
    final state = _PaintState();
    for (final command in list.commands) {
      _paintCommand(canvas, command, state);
    }
    canvas.restore();
  }

  void _paintCommand(
    Canvas canvas,
    Map<String, dynamic> cmd,
    _PaintState state,
  ) {
    switch (cmd['op']) {
      case 'save':
        state.opacityStack.add(state.opacity);
        canvas.save();
        break;
      case 'restore':
        if (state.opacityStack.isNotEmpty) {
          state.opacity = state.opacityStack.removeLast();
        }
        canvas.restore();
        break;
      case 'setOpacity':
        state.opacity *= _num(cmd['opacity'], 1.0).clamp(0.0, 1.0);
        break;
      case 'transform':
        final m = _nums(cmd['matrix'], 6);
        canvas.transform(
          Float64List.fromList(<double>[
            m[0], m[1], 0, 0,
            m[2], m[3], 0, 0,
            0, 0, 1, 0,
            m[4], m[5], 0, 1,
          ]),
        );
        break;
      case 'clipRect':
        canvas.clipPath(
          _roundedPath(
            _num(cmd['x']),
            _num(cmd['y']),
            _num(cmd['width']),
            _num(cmd['height']),
            _nums(cmd['radii'], 4),
          ),
        );
        break;
      case 'drawBoxShadow':
        _drawBoxShadow(canvas, cmd, state);
        break;
      case 'drawRect':
        _drawRect(canvas, cmd, state);
        break;
      case 'drawText':
        _drawText(canvas, cmd, state);
        break;
      case 'drawRichText':
        _drawRichText(canvas, cmd, state);
        break;
      case 'drawImage':
        _drawImage(canvas, cmd, state);
        break;
      case 'drawInput':
        _drawInput(canvas, cmd, state);
        break;
      case 'drawNativeSlot':
        _drawNativeSlot(canvas, cmd, state);
        break;
      default:
        break;
    }
  }

  Paint _fillPaint(
    Map<String, dynamic> fill,
    _PaintState state,
    double x,
    double y,
    double w,
    double h,
  ) {
    if (fill['type'] == 'solid' || fill['type'] == null) {
      return Paint()..color = _rgba(fill['color'], state.opacity);
    }
    final angle = _num(fill['angleDeg'], 180.0);
    final rad = (angle - 90.0) * math.pi / 180.0;
    final dx = math.cos(rad);
    final dy = math.sin(rad);
    final half = (w.abs() * dx.abs() + h.abs() * dy.abs()) * 0.5;
    final cx = x + w * 0.5;
    final cy = y + h * 0.5;
    final stops = (fill['stops'] as List<dynamic>?) ?? const <dynamic>[];
    final colors = <Color>[];
    final positions = <double>[];
    for (var i = 0; i < stops.length; i++) {
      final stop = (stops[i] as Map).cast<String, dynamic>();
      colors.add(_rgba(stop['color'], state.opacity));
      positions.add(
        stop['position'] is num
            ? (stop['position'] as num).toDouble().clamp(0.0, 1.0)
            : (stops.length <= 1 ? 0.0 : i / (stops.length - 1)),
      );
    }
    if (colors.isEmpty) return Paint()..color = const Color(0x00000000);
    return Paint()
      ..shader = ui.Gradient.linear(
        Offset(cx - dx * half, cy - dy * half),
        Offset(cx + dx * half, cy + dy * half),
        colors,
        positions,
      );
  }

  void _drawRect(
    Canvas canvas,
    Map<String, dynamic> cmd,
    _PaintState state,
  ) {
    final x = _num(cmd['x']);
    final y = _num(cmd['y']);
    final w = _num(cmd['width']);
    final h = _num(cmd['height']);
    final radii = _nums(cmd['radii'], 4);
    final fill = cmd['fill'];
    if (fill is Map && w > 0 && h > 0) {
      canvas.drawPath(
        _roundedPath(x, y, w, h, radii),
        _fillPaint(fill.cast<String, dynamic>(), state, x, y, w, h),
      );
    }
    final borders = cmd['borders'];
    if (borders is Map) _drawBorders(canvas, cmd, borders.cast<String, dynamic>(), state);
  }

  void _drawBorders(
    Canvas canvas,
    Map<String, dynamic> cmd,
    Map<String, dynamic> borders,
    _PaintState state,
  ) {
    final x = _num(cmd['x']);
    final y = _num(cmd['y']);
    final w = _num(cmd['width']);
    final h = _num(cmd['height']);
    final radii = _nums(cmd['radii'], 4);
    final top = (borders['top'] as Map).cast<String, dynamic>();
    final right = (borders['right'] as Map).cast<String, dynamic>();
    final bottom = (borders['bottom'] as Map).cast<String, dynamic>();
    final left = (borders['left'] as Map).cast<String, dynamic>();
    bool sameColor(Map<String, dynamic> a, Map<String, dynamic> b) =>
        a['color'].toString() == b['color'].toString();
    final uniform = _num(top['width']) == _num(right['width']) &&
        _num(right['width']) == _num(bottom['width']) &&
        _num(bottom['width']) == _num(left['width']) &&
        top['style'] == right['style'] &&
        right['style'] == bottom['style'] &&
        bottom['style'] == left['style'] &&
        sameColor(top, right) &&
        sameColor(right, bottom) &&
        sameColor(bottom, left);
    if (uniform && _num(top['width']) > 0) {
      final bw = _num(top['width']);
      final inset = bw * 0.5;
      final innerRadii = radii.map((r) => math.max(0.0, r - inset)).toList();
      canvas.drawPath(
        _roundedPath(
          x + inset,
          y + inset,
          math.max(0.0, w - bw),
          math.max(0.0, h - bw),
          innerRadii,
        ),
        Paint()
          ..style = PaintingStyle.stroke
          ..strokeWidth = bw
          ..color = _rgba(top['color'], state.opacity),
      );
      return;
    }
    // Equal-width borders with per-side colours (e.g. button loading spinner):
    // stroke the rounded path once per side, clipped to that side's band.
    final widthsEqual = _num(top['width']) > 0 &&
        _num(top['width']) == _num(right['width']) &&
        _num(right['width']) == _num(bottom['width']) &&
        _num(bottom['width']) == _num(left['width']) &&
        (radii[0] > 0 || radii[1] > 0 || radii[2] > 0 || radii[3] > 0);
    if (widthsEqual) {
      final bw = _num(top['width']);
      final inset = bw * 0.5;
      final innerRadii = radii.map((r) => math.max(0.0, r - inset)).toList();
      final path = _roundedPath(
        x + inset,
        y + inset,
        math.max(0.0, w - bw),
        math.max(0.0, h - bw),
        innerRadii,
      );
      final sides = <List<dynamic>>[
        [top, Rect.fromLTWH(x, y, w, math.max(h * 0.5, bw))],
        [right, Rect.fromLTWH(x + w * 0.5, y, w * 0.5, h)],
        [bottom, Rect.fromLTWH(x, y + h * 0.5, w, math.max(h * 0.5, bw))],
        [left, Rect.fromLTWH(x, y, w * 0.5, h)],
      ];
      for (final entry in sides) {
        final side = (entry[0] as Map).cast<String, dynamic>();
        final rect = entry[1] as Rect;
        if (_num(side['width']) <= 0) continue;
        canvas.save();
        canvas.clipRect(rect);
        canvas.drawPath(
          path,
          Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = bw
            ..color = _rgba(side['color'], state.opacity),
        );
        canvas.restore();
      }
      return;
    }
    void strokeSide(
      Map<String, dynamic> side,
      double x1,
      double y1,
      double x2,
      double y2,
    ) {
      final width = _num(side['width']);
      if (width <= 0) return;
      canvas.drawLine(
        Offset(x1, y1),
        Offset(x2, y2),
        Paint()
          ..strokeWidth = width
          ..color = _rgba(side['color'], state.opacity),
      );
    }

    strokeSide(top, x, y + _num(top['width']) * 0.5, x + w, y + _num(top['width']) * 0.5);
    strokeSide(right, x + w - _num(right['width']) * 0.5, y, x + w - _num(right['width']) * 0.5, y + h);
    strokeSide(bottom, x, y + h - _num(bottom['width']) * 0.5, x + w, y + h - _num(bottom['width']) * 0.5);
    strokeSide(left, x + _num(left['width']) * 0.5, y, x + _num(left['width']) * 0.5, y + h);
  }

  void _drawBoxShadow(
    Canvas canvas,
    Map<String, dynamic> cmd,
    _PaintState state,
  ) {
    if (cmd['inset'] == true) return;
    final spread = _num(cmd['spread']);
    final x = _num(cmd['x']) - spread;
    final y = _num(cmd['y']) - spread;
    final w = math.max(0.0, _num(cmd['width']) + spread * 2);
    final h = math.max(0.0, _num(cmd['height']) + spread * 2);
    final radii = _nums(cmd['radii'], 4).map((r) => math.max(0.0, r + spread)).toList();
    final blur = _num(cmd['blur']);
    canvas.save();
    canvas.translate(_num(cmd['offsetX']), _num(cmd['offsetY']));
    canvas.drawPath(
      _roundedPath(x, y, w, h, radii),
      Paint()
        ..color = _rgba(cmd['color'], state.opacity)
        ..maskFilter = blur > 0 ? MaskFilter.blur(BlurStyle.normal, blur * 0.5) : null,
    );
    canvas.restore();
  }

  void _drawText(Canvas canvas, Map<String, dynamic> cmd, _PaintState state) {
    final text = cmd['text'] as String?;
    if (text == null || text.isEmpty) return;
    final x = _num(cmd['x']);
    final y = _num(cmd['y']);
    final width = _num(cmd['width']);
    final nowrap = cmd['nowrap'] == true;
    final lineHeight = _num(cmd['lineHeight'], _num(cmd['fontSize'], 16.0) * 1.35);
    final singleLine = nowrap || _num(cmd['height']) <= lineHeight + 0.5;
    final align = cmd['textAlign'] as String? ?? 'left';
    final tp = TextPainter(
      text: TextSpan(text: text, style: _textStyle(cmd, state.opacity)),
      textDirection: TextDirection.ltr,
      textAlign: _textAlign(align),
      maxLines: cmd['maxLines'] is num ? (cmd['maxLines'] as num).toInt() : null,
      ellipsis: cmd['ellipsis'] == true ? '…' : null,
    );
    if (singleLine) {
      tp.layout(maxWidth: double.infinity);
      var dx = x;
      if (align == 'center') dx = x + (width - tp.width) * 0.5;
      if (align == 'right') dx = x + width - tp.width;
      tp.paint(canvas, Offset(dx, y));
    } else {
      // Rust layout measured this text with CoreText; Flutter/Skia text
      // metrics differ by a hair, which would wrap a line that layout expects
      // to be a single line. Allow a small tolerance until text measurement is
      // unified on SkParagraph.
      tp.layout(maxWidth: width > 0 ? width + 1.0 : double.infinity);
      tp.paint(canvas, Offset(x, y));
    }
  }

  void _drawRichText(
    Canvas canvas,
    Map<String, dynamic> cmd,
    _PaintState state,
  ) {
    final runs = (cmd['runs'] as List<dynamic>?); 
    if (runs == null || runs.isEmpty) return;
    final spans = <InlineSpan>[];
    for (final item in runs) {
      final run = (item as Map).cast<String, dynamic>();
      spans.add(
        TextSpan(text: run['text'] as String? ?? '', style: _textStyle(run, state.opacity)),
      );
    }
    final tp = TextPainter(
      text: TextSpan(children: spans),
      textDirection: TextDirection.ltr,
      textAlign: _textAlign(cmd['textAlign'] as String?),
      maxLines: cmd['maxLines'] is num ? (cmd['maxLines'] as num).toInt() : null,
      ellipsis: cmd['ellipsis'] == true ? '…' : null,
    );
    final width = _num(cmd['width']);
    final lineHeight = _num(cmd['lineHeight'], 20.0);
    final singleLine =
        cmd['nowrap'] == true || _num(cmd['height']) <= lineHeight + 0.5;
    if (singleLine) {
      // Rust layout measured this text with CoreText; Flutter/Skia's paragraph
      // can be a hair wider and wrap a line that layout expects on one line.
      tp.layout(maxWidth: double.infinity);
      var dx = _num(cmd['x']);
      final align = cmd['textAlign'] as String?;
      if (align == 'center') dx += (width - tp.width) * 0.5;
      if (align == 'right') dx += width - tp.width;
      tp.paint(canvas, Offset(dx, _num(cmd['y'])));
    } else {
      tp.layout(maxWidth: width > 0 ? width : double.infinity);
      tp.paint(canvas, Offset(_num(cmd['x']), _num(cmd['y'])));
    }
  }

  void _drawImage(Canvas canvas, Map<String, dynamic> cmd, _PaintState state) {
    final src = cmd['src'] as String?;
    final image = src == null ? null : images[src];
    if (image == null) return;
    final x = _num(cmd['x']);
    final y = _num(cmd['y']);
    final w = _num(cmd['width']);
    final h = _num(cmd['height']);
    if (w <= 0 || h <= 0) return;
    canvas.save();
    canvas.clipPath(_roundedPath(x, y, w, h, _nums(cmd['radii'], 4)));
    final srcRect = _nums(cmd['srcRect'], 4);
    final dstRect = _nums(cmd['dstRect'], 4);
    final dst = dstRect[2] > 0 && dstRect[3] > 0
        ? Rect.fromLTWH(x + dstRect[0], y + dstRect[1], dstRect[2], dstRect[3])
        : Rect.fromLTWH(x, y, w, h);
    if (srcRect[2] > 0 && srcRect[3] > 0) {
      canvas.drawImageRect(
        image,
        Rect.fromLTWH(srcRect[0], srcRect[1], srcRect[2], srcRect[3]),
        dst,
        Paint()..filterQuality = FilterQuality.medium,
      );
    } else {
      canvas.drawImageRect(
        image,
        Rect.fromLTWH(0, 0, image.width.toDouble(), image.height.toDouble()),
        dst,
        Paint()..filterQuality = FilterQuality.medium,
      );
    }
    canvas.restore();
  }

  void _drawInput(Canvas canvas, Map<String, dynamic> cmd, _PaintState state) {
    if (cmd['focused'] == true) return;
    final value = cmd['value'] as String? ?? '';
    final placeholder = cmd['placeholder'] as String? ?? '';
    final text = value.isNotEmpty
        ? (cmd['password'] == true ? '•' * value.length : value)
        : placeholder;
    if (text.isEmpty) return;
    final isValue = value.isNotEmpty;
    final x = _num(cmd['x']);
    final y = _num(cmd['y']);
    final height = _num(cmd['height']);
    final fontSize = math.max(10.0, _num(cmd['fontSize'], 15.0));
    final style = TextStyle(
      fontSize: fontSize,
      color: _rgba(isValue ? cmd['color'] : cmd['placeholderColor'], state.opacity),
      fontWeight: _fontWeight(cmd['fontWeight'] as String?),
      fontFamily: _fontFamily(cmd['fontFamily'] as String?),
    );
    final padX = 3.0;
    final padY = cmd['multiline'] == true ? 6.0 : math.max(0.0, (height - fontSize) * 0.5) + 1;
    final tp = TextPainter(
      text: TextSpan(text: text, style: style),
      textDirection: TextDirection.ltr,
      textAlign: _textAlign(cmd['textAlign'] as String?),
    );
    tp.layout(maxWidth: math.max(1.0, _num(cmd['width']) - padX * 2));
    final align = cmd['textAlign'] as String? ?? 'left';
    var dx = x + padX;
    if (align == 'center') dx = x + (_num(cmd['width']) - tp.width) * 0.5;
    if (align == 'right') dx = x + _num(cmd['width']) - padX - tp.width;
    tp.paint(canvas, Offset(dx, y + padY));
  }

  void _drawNativeSlot(Canvas canvas, Map<String, dynamic> cmd, _PaintState state) {
    final x = _num(cmd['x']);
    final y = _num(cmd['y']);
    final w = _num(cmd['width']);
    final h = _num(cmd['height']);
    if (w <= 0 || h <= 0) return;
    final path = _roundedPath(x, y, w, h, _nums(cmd['radii'], 4));
    canvas.drawPath(path, Paint()..color = const Color(0xFFF2F3F5));
    canvas.drawPath(
      path,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1
        ..color = const Color(0xFFD0D7DE),
    );
    final tag = '<${cmd['tag'] as String? ?? 'native'}>';
    final tp = TextPainter(
      text: TextSpan(
        text: tag,
        style: const TextStyle(fontSize: 12, color: Color(0xFF646A73)),
      ),
      textDirection: TextDirection.ltr,
    );
    tp.layout();
    tp.paint(canvas, Offset(x + (w - tp.width) * 0.5, y + (h - tp.height) * 0.5));
  }

  @override
  bool shouldRepaint(covariant SkylineDisplayListPainter oldDelegate) {
    return oldDelegate.list != list ||
        oldDelegate.images != images ||
        oldDelegate.origin != origin ||
        oldDelegate.paintBackground != paintBackground ||
        oldDelegate.clipToBounds != clipToBounds ||
        oldDelegate.scale != scale;
  }
}

/// Loads the bundled DisplayList + image assets and paints them with Flutter's
/// Canvas (Impeller/Skia), proving the platform-independent Skyline display
/// list can be rendered by the Flutter render stack.
class SkylineDisplayListPage extends StatefulWidget {
  const SkylineDisplayListPage({super.key});

  @override
  State<SkylineDisplayListPage> createState() => _SkylineDisplayListPageState();
}

class _SkylineDisplayListPageState extends State<SkylineDisplayListPage> {
  SkylineDisplayList? _list;
  Map<String, ui.Image> _images = const {};
  Object? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final list = await loadSkylineDisplayList();
      final images = await loadSkylineDisplayListImages(list);
      if (!mounted) return;
      setState(() {
        _list = list;
        _images = images;
      });
    } catch (error) {
      if (mounted) setState(() => _error = error);
    }
  }

  @override
  void dispose() {
    for (final image in _images.values) {
      image.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final list = _list;
    return Scaffold(
      appBar: AppBar(
        backgroundColor: const Color(0xFFF7F7F7),
        surfaceTintColor: Colors.transparent,
        title: const Text(
          'Skyline DisplayList → Flutter Canvas',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
      ),
      body: list == null
          ? Center(child: Text(_error?.toString() ?? 'Loading…'))
          : SingleChildScrollView(
              child: Column(
                children: [
                  const Padding(
                    padding: EdgeInsets.all(12),
                    child: Text(
                      'Rust skyline-core DisplayList JSON rendered with Flutter Canvas / Impeller',
                      style: TextStyle(fontSize: 12, color: Color(0xFF888888)),
                    ),
                  ),
                  AspectRatio(
                    aspectRatio: list.width / list.height,
                    child: CustomPaint(
                      painter: SkylineDisplayListPainter(
                        list: list,
                        images: _images,
                      ),
                      child: const SizedBox.expand(),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
