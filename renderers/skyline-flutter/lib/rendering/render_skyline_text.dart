import 'dart:ui' as ui;

import '../protocol/engine_types.dart';
import '../protocol/render_op_types.dart';
import '../protocol/render_ops.dart';

/// Unified Skia/Impeller text measurer & painter backed by `ui.ParagraphBuilder`.
///
/// Both `SkylineDartFfiTable.measure_text` (invoked synchronously by Rust
/// `float-pigment-forest` during layout) and `RenderSkylineBox.paint` share the
/// exact same cached `ui.Paragraph` instance, eliminating cross-engine wrap drift.
class SkylineParagraphHolder {
  SetTextContentOp? _plain;
  SetRichTextContentOp? _rich;

  ui.Paragraph? _cachedParagraph;
  double? _cachedMaxWidth;
  double _cachedNaturalWidth = 0;
  double _cachedWidth = 0;
  double _cachedHeight = 0;
  double _cachedBaseline = 0;

  bool get hasContent => _plain != null || (_rich != null && _rich!.runs.isNotEmpty);
  bool get hasMeasured => _cachedParagraph != null;
  double get cachedWidth => _cachedWidth;
  double get cachedHeight => _cachedHeight;
  double? get cachedMaxWidth => _cachedMaxWidth;
  double get paddingLeft => _plain?.paddingLeft ?? _rich?.paddingLeft ?? 0.0;
  double get paddingTop => _plain?.paddingTop ?? _rich?.paddingTop ?? 0.0;
  double get paddingRight => _plain?.paddingRight ?? _rich?.paddingRight ?? 0.0;
  double get paddingBottom => _plain?.paddingBottom ?? _rich?.paddingBottom ?? 0.0;

  void setPlain(SetTextContentOp op) {
    _plain = op;
    _rich = null;
    invalidate();
  }

  void setRich(SetRichTextContentOp op) {
    _rich = op;
    _plain = null;
    invalidate();
  }

  void invalidate() {
    _cachedParagraph?.dispose();
    _cachedParagraph = null;
    _cachedMaxWidth = null;
  }

  void dispose() => invalidate();

  SkylineTextMeasureMetrics measure(double? maxWidth) {
    if (!hasContent) {
      return const SkylineTextMeasureMetrics(width: 0, height: 0, baseline: 0);
    }
    final bool nowrap = _plain?.nowrap ?? _rich?.nowrap ?? false;
    final bool ellipsis = _plain?.ellipsis ?? _rich?.ellipsis ?? false;
    final int maxLines = _plain?.maxLines ?? _rich?.maxLines ?? 0;
    final bool shouldConstrain = !nowrap || ellipsis || maxLines > 0;
    final double constraintWidth =
        (!shouldConstrain || maxWidth == null || !maxWidth.isFinite || maxWidth <= 0)
            ? double.infinity
            : maxWidth;

    if (_cachedParagraph != null && _cachedMaxWidth == constraintWidth) {
      return SkylineTextMeasureMetrics(
        width: _cachedWidth,
        height: _cachedHeight,
        baseline: _cachedBaseline,
      );
    }

    _cachedParagraph?.dispose();
    final paragraph = _buildParagraph();
    paragraph.layout(ui.ParagraphConstraints(width: constraintWidth));

    final double naturalW = paragraph.maxIntrinsicWidth.ceilToDouble();
    final double width = constraintWidth.isFinite
        ? (naturalW < constraintWidth ? naturalW : constraintWidth)
        : naturalW;
    final double height = paragraph.height.ceilToDouble();
    final double baseline = paragraph.alphabeticBaseline;

    _cachedParagraph = paragraph;
    _cachedMaxWidth = constraintWidth;
    _cachedNaturalWidth = naturalW;
    _cachedWidth = width;
    _cachedHeight = height;
    _cachedBaseline = baseline;

    return SkylineTextMeasureMetrics(
      width: width,
      height: height,
      baseline: baseline,
    );
  }

  void paint(ui.Canvas canvas, ui.Offset offset, ui.Size boxSize) {
    if (!hasContent) return;
    // Guard against f64 -> f32 -> f64 layout rounding where `boxSize.width` can be
    // a fraction of a pixel narrower than `paragraph.maxIntrinsicWidth`, causing
    // single-line labels with spaces (e.g. "Tap +1") to spuriously wrap on paint.
    final bool nowrap = _plain?.nowrap ?? _rich?.nowrap ?? false;
    final bool ellipsis = _plain?.ellipsis ?? _rich?.ellipsis ?? false;
    final int maxLines = _plain?.maxLines ?? _rich?.maxLines ?? 0;
    final bool shouldConstrain = !nowrap || ellipsis || maxLines > 0;
    final double layoutWidth = boxSize.width > 0
        ? ((ellipsis || maxLines > 0) ? boxSize.width : boxSize.width + 0.5)
        : double.infinity;
    final double targetWidth = shouldConstrain ? layoutWidth : double.infinity;

    // Reuse the paragraph already laid out by measure() whenever the paint width
    // cannot change wrapping or horizontal alignment (avoids +0.5px cache thrashing).
    final align = _plain?.textAlign ?? _rich?.textAlign ?? TextAlignKind.left;
    final bool canReuseCached = _cachedParagraph != null &&
        (_cachedMaxWidth == targetWidth ||
            (_cachedMaxWidth == double.infinity && targetWidth == double.infinity) ||
            (_cachedMaxWidth != null &&
                _cachedMaxWidth!.isFinite &&
                targetWidth.isFinite &&
                (((targetWidth - _cachedMaxWidth!).abs() <= 1.0 &&
                        _cachedNaturalWidth <= targetWidth) ||
                    (align == TextAlignKind.left &&
                        _cachedNaturalWidth <= _cachedMaxWidth! &&
                        _cachedNaturalWidth <= targetWidth))));
    if (!canReuseCached) {
      measure(targetWidth.isFinite ? targetWidth : null);
    }
    final paragraph = _cachedParagraph;
    if (paragraph == null) return;

    double dx = offset.dx;
    if (nowrap && boxSize.width > 0 && paragraph.maxIntrinsicWidth < boxSize.width) {
      final align = _plain?.textAlign ?? _rich?.textAlign ?? TextAlignKind.left;
      if (align == TextAlignKind.center) {
        dx += (boxSize.width - paragraph.maxIntrinsicWidth) * 0.5;
      } else if (align == TextAlignKind.right) {
        dx += boxSize.width - paragraph.maxIntrinsicWidth;
      }
    }
    canvas.drawParagraph(paragraph, ui.Offset(dx, offset.dy));
  }

  static const ui.TextHeightBehavior _cssTextHeightBehavior = ui.TextHeightBehavior(
    leadingDistribution: ui.TextLeadingDistribution.even,
  );

  ui.Paragraph _buildParagraph() {
    if (_plain != null) {
      final p = _plain!;
      final double fontSize = p.fontSize > 0 ? p.fontSize : 16.0;
      final double heightFactor = p.lineHeight > 0 ? (p.lineHeight / fontSize) : 1.35;
      final int? effectiveMaxLines = p.maxLines > 0 ? p.maxLines : (p.nowrap ? 1 : null);
      final String? effectiveEllipsis = (p.ellipsis && effectiveMaxLines != null) ? '…' : null;
      final builder = ui.ParagraphBuilder(
        ui.ParagraphStyle(
          textDirection: ui.TextDirection.ltr,
          textAlign: _mapTextAlign(p.textAlign),
          maxLines: effectiveMaxLines,
          ellipsis: effectiveEllipsis,
          fontSize: fontSize,
          height: heightFactor,
          textHeightBehavior: _cssTextHeightBehavior,
        ),
      );
      builder.pushStyle(
        ui.TextStyle(
          color: ui.Color.fromARGB(p.color.a, p.color.r, p.color.g, p.color.b),
          fontSize: fontSize,
          fontWeight: _mapFontWeight(p.fontWeight),
          fontStyle: p.fontStyle == TextFontStyle.italic
              ? ui.FontStyle.italic
              : ui.FontStyle.normal,
          fontFamily: _resolveFontFamily(p.fontFamily),
          fontFamilyFallback: _resolveFontFamilyFallback(p.fontFamily),
          decoration: _mapTextDecoration(p.textDecoration),
          decorationColor: ui.Color.fromARGB(p.color.a, p.color.r, p.color.g, p.color.b),
          height: heightFactor,
          leadingDistribution: ui.TextLeadingDistribution.even,
        ),
      );
      builder.addText(p.text);
      builder.pop();
      return builder.build();
    }

    final r = _rich!;
    final double firstFontSize =
        r.runs.isNotEmpty && r.runs.first.fontSize > 0 ? r.runs.first.fontSize : 16.0;
    final double paraHeightFactor =
        r.lineHeight > 0 ? (r.lineHeight / firstFontSize) : 1.35;
    final int? effectiveMaxLines = r.maxLines > 0 ? r.maxLines : (r.nowrap ? 1 : null);
    final String? effectiveEllipsis = (r.ellipsis && effectiveMaxLines != null) ? '…' : null;
    final builder = ui.ParagraphBuilder(
      ui.ParagraphStyle(
        textDirection: ui.TextDirection.ltr,
        textAlign: _mapTextAlign(r.textAlign),
        maxLines: effectiveMaxLines,
        ellipsis: effectiveEllipsis,
        fontSize: firstFontSize,
        height: paraHeightFactor,
        textHeightBehavior: _cssTextHeightBehavior,
      ),
    );
    for (final run in r.runs) {
      final double fs = run.fontSize > 0 ? run.fontSize : 16.0;
      builder.pushStyle(
        ui.TextStyle(
          color: ui.Color.fromARGB(run.color.a, run.color.r, run.color.g, run.color.b),
          fontSize: fs,
          fontWeight: _mapFontWeight(run.fontWeight),
          fontStyle: run.fontStyle == TextFontStyle.italic
              ? ui.FontStyle.italic
              : ui.FontStyle.normal,
          fontFamily: _resolveFontFamily(run.fontFamily),
          fontFamilyFallback: _resolveFontFamilyFallback(run.fontFamily),
          decoration: _mapTextDecoration(run.textDecoration),
          decorationColor: ui.Color.fromARGB(run.color.a, run.color.r, run.color.g, run.color.b),
          height: r.lineHeight > 0 ? (r.lineHeight / fs) : 1.35,
          leadingDistribution: ui.TextLeadingDistribution.even,
        ),
      );
      builder.addText(run.text);
      builder.pop();
    }
    return builder.build();
  }

  static ui.TextAlign _mapTextAlign(TextAlignKind align) => switch (align) {
    TextAlignKind.left => ui.TextAlign.left,
    TextAlignKind.center => ui.TextAlign.center,
    TextAlignKind.right => ui.TextAlign.right,
    TextAlignKind.justify => ui.TextAlign.justify,
  };

  static ui.FontWeight _mapFontWeight(int weight) {
    if (weight <= 150) return ui.FontWeight.w100;
    if (weight <= 250) return ui.FontWeight.w200;
    if (weight <= 350) return ui.FontWeight.w300;
    if (weight <= 450) return ui.FontWeight.w400;
    if (weight <= 550) return ui.FontWeight.w500;
    if (weight <= 650) return ui.FontWeight.w600;
    if (weight <= 750) return ui.FontWeight.w700;
    if (weight <= 850) return ui.FontWeight.w800;
    return ui.FontWeight.w900;
  }

  static ui.TextDecoration _mapTextDecoration(int mask) {
    if (mask == 0) return ui.TextDecoration.none;
    final list = <ui.TextDecoration>[];
    if ((mask & 1) != 0) list.add(ui.TextDecoration.underline);
    if ((mask & 2) != 0) list.add(ui.TextDecoration.lineThrough);
    if ((mask & 4) != 0) list.add(ui.TextDecoration.overline);
    return list.isEmpty ? ui.TextDecoration.none : ui.TextDecoration.combine(list);
  }

  static const List<String> _systemFontFamilyFallback = <String>[
    'PingFang SC',
    'Hiragino Sans GB',
    'Noto Sans CJK SC',
    'sans-serif',
  ];

  static String? _resolveFontFamily(String raw) {
    if (raw.toLowerCase().contains('weui')) return 'weui';
    return 'Helvetica Neue';
  }

  static List<String>? _resolveFontFamilyFallback(String raw) {
    if (raw.toLowerCase().contains('weui')) return null;
    return _systemFontFamilyFallback;
  }
}
