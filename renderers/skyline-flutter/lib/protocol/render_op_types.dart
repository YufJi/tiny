/// Magic header prefixing every binary `RenderOp` v1 batch (`"TSRO"`).
const List<int> renderOpMagic = <int>[0x54, 0x53, 0x52, 0x4F];
const int renderOpVersion = 1;
const int renderOpHeaderBytes = 12;
const int invalidNodeId = 0;

/// Strongly typed Skyline render node categories aligned with `native/skyline-core/src/render_op/types.rs`.
enum RenderNodeKind {
  view(1),
  text(2),
  textSpan(3),
  widgetSpan(4),
  image(5),
  input(6),
  scrollView(7),
  listView(8),
  listBuilder(9),
  listBuilderItem(10),
  gridView(11),
  gridBuilder(12),
  gridBuilderItem(13),
  stickySection(14),
  stickyHeader(15),
  nestedScrollHeader(16),
  nestedScrollBody(17),
  draggableSheet(18),
  swiper(19),
  pickerViewColumn(20),
  hero(21),
  openContainer(22),
  snapshot(23),
  backdropFilter(24),
  texture(25),
  selection(26);

  const RenderNodeKind(this.code);
  final int code;

  static RenderNodeKind? fromCode(int raw) {
    for (final v in values) {
      if (v.code == raw) return v;
    }
    return null;
  }
}

enum PointerEventsMode {
  auto(0),
  none(1);

  const PointerEventsMode(this.code);
  final int code;

  static PointerEventsMode? fromCode(int raw) => switch (raw) {
    0 => PointerEventsMode.auto,
    1 => PointerEventsMode.none,
    _ => null,
  };
}

enum BorderLineStyle {
  none(0),
  solid(1),
  dashed(2),
  dotted(3),
  doubleLine(4);

  const BorderLineStyle(this.code);
  final int code;

  static BorderLineStyle? fromCode(int raw) => switch (raw) {
    0 => BorderLineStyle.none,
    1 => BorderLineStyle.solid,
    2 => BorderLineStyle.dashed,
    3 => BorderLineStyle.dotted,
    4 => BorderLineStyle.doubleLine,
    _ => null,
  };
}

enum TextFontStyle {
  normal(0),
  italic(1);

  const TextFontStyle(this.code);
  final int code;

  static TextFontStyle? fromCode(int raw) => switch (raw) {
    0 => TextFontStyle.normal,
    1 => TextFontStyle.italic,
    _ => null,
  };
}

enum TextAlignKind {
  left(0),
  center(1),
  right(2),
  justify(3);

  const TextAlignKind(this.code);
  final int code;

  static TextAlignKind? fromCode(int raw) => switch (raw) {
    0 => TextAlignKind.left,
    1 => TextAlignKind.center,
    2 => TextAlignKind.right,
    3 => TextAlignKind.justify,
    _ => null,
  };
}

enum ImageResizeMode {
  scaleToFill(0),
  aspectFit(1),
  aspectFill(2),
  widthFix(3),
  heightFix(4),
  top(5),
  bottom(6),
  center(7),
  left(8),
  right(9),
  topLeft(10),
  topRight(11),
  bottomLeft(12),
  bottomRight(13);

  const ImageResizeMode(this.code);
  final int code;

  static ImageResizeMode? fromCode(int raw) {
    if (raw < 0 || raw >= values.length) return null;
    return values[raw];
  }
}

enum GridLayoutKind {
  aligned(0),
  masonry(1);

  const GridLayoutKind(this.code);
  final int code;

  static GridLayoutKind? fromCode(int raw) => switch (raw) {
    0 => GridLayoutKind.aligned,
    1 => GridLayoutKind.masonry,
    _ => null,
  };
}

enum RefresherDefaultStyle {
  none(0),
  black(1),
  white(2);

  const RefresherDefaultStyle(this.code);
  final int code;

  static RefresherDefaultStyle? fromCode(int code) {
    for (final v in values) {
      if (v.code == code) return v;
    }
    return null;
  }
}

/// Wire opcodes frozen by ADR-0036.
abstract final class RenderOpCode {
  static const int createNode = 0x01;
  static const int disposeNode = 0x02;
  static const int setRoot = 0x03;

  static const int appendChild = 0x10;
  static const int insertBefore = 0x11;
  static const int removeChild = 0x12;
  static const int moveChild = 0x13;

  static const int markLayoutDirty = 0x20;
  static const int setVisibility = 0x21;
  static const int setOpacity = 0x22;
  static const int setTransform = 0x23;
  static const int setBackgroundColor = 0x24;
  static const int setBorderRadius = 0x25;
  static const int setBorders = 0x26;
  static const int setClip = 0x27;
  static const int setZIndex = 0x28;
  static const int setLinearGradient = 0x29;
  static const int setBoxShadows = 0x2A;
  static const int setBackgroundImage = 0x2B;
  static const int setBackdropFilter = 0x2C;

  static const int setTextContent = 0x30;
  static const int setImageProps = 0x31;
  static const int setInputProps = 0x32;
  static const int setRichTextContent = 0x33;

  static const int setScrollProps = 0x40;
  static const int setListBuilderProps = 0x41;
  static const int setGridProps = 0x42;
  static const int setStickyHeaderProps = 0x43;
  static const int setSwiperProps = 0x44;
  static const int setDraggableSheetProps = 0x45;
  static const int setHeroProps = 0x46;

  static const int setInspectorHighlight = 0x50;
  static const int takeSnapshot = 0x51;
  static const int setTextureId = 0x52;
  static const int setPageProps = 0x53;
}

class RgbaColor {
  const RgbaColor(this.r, this.g, this.b, this.a);
  final int r;
  final int g;
  final int b;
  final int a;

  @override
  bool operator ==(Object other) =>
      other is RgbaColor && r == other.r && g == other.g && b == other.b && a == other.a;

  @override
  int get hashCode => Object.hash(r, g, b, a);
}

class BorderEdgeOp {
  const BorderEdgeOp({required this.width, required this.style, required this.color});
  final double width;
  final BorderLineStyle style;
  final RgbaColor color;
}

class GradientStopOp {
  const GradientStopOp({required this.color, this.position});
  final RgbaColor color;
  final double? position;
}

class BoxShadowOp {
  const BoxShadowOp({
    required this.inset,
    required this.offsetX,
    required this.offsetY,
    required this.blur,
    required this.spread,
    required this.color,
  });
  final bool inset;
  final double offsetX;
  final double offsetY;
  final double blur;
  final double spread;
  final RgbaColor color;
}

class RichTextRunOp {
  const RichTextRunOp({
    required this.text,
    required this.color,
    required this.fontSize,
    required this.fontWeight,
    required this.fontStyle,
    required this.fontFamily,
    this.textDecoration = 0,
  });
  final String text;
  final RgbaColor color;
  final double fontSize;
  final int fontWeight;
  final TextFontStyle fontStyle;
  final String fontFamily;
  final int textDecoration;
}

class RenderOpFormatException implements Exception {
  const RenderOpFormatException(this.message);
  final String message;

  @override
  String toString() => 'RenderOpFormatException: $message';
}
