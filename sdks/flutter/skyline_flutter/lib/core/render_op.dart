import 'dart:convert';
import 'dart:typed_data';

/// Magic header prefixing every binary `RenderOp` v1 batch (`"TSRO"`).
const List<int> renderOpMagic = <int>[0x54, 0x53, 0x52, 0x4F];
const int renderOpVersion = 1;
const int renderOpHeaderBytes = 12;
const int invalidNodeId = 0;

/// Strongly typed Skyline render node categories aligned with `native/skyline-core/src/render_op.rs`.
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
  });
  final String text;
  final RgbaColor color;
  final double fontSize;
  final int fontWeight;
  final TextFontStyle fontStyle;
  final String fontFamily;
}

sealed class RenderOp {
  const RenderOp();
}

final class CreateNodeOp extends RenderOp {
  const CreateNodeOp({required this.nodeId, required this.kind});
  final int nodeId;
  final RenderNodeKind kind;
}

final class DisposeNodeOp extends RenderOp {
  const DisposeNodeOp({required this.nodeId});
  final int nodeId;
}

final class SetRootOp extends RenderOp {
  const SetRootOp({required this.nodeId});
  final int nodeId;
}

final class AppendChildOp extends RenderOp {
  const AppendChildOp({required this.parent, required this.child});
  final int parent;
  final int child;
}

final class InsertBeforeOp extends RenderOp {
  const InsertBeforeOp({required this.parent, required this.child, required this.before});
  final int parent;
  final int child;
  final int before;
}

final class RemoveChildOp extends RenderOp {
  const RemoveChildOp({required this.parent, required this.child});
  final int parent;
  final int child;
}

final class MoveChildOp extends RenderOp {
  const MoveChildOp({required this.parent, required this.child, required this.before});
  final int parent;
  final int child;
  final int before;
}

final class MarkLayoutDirtyOp extends RenderOp {
  const MarkLayoutDirtyOp({required this.nodeId});
  final int nodeId;
}

final class SetVisibilityOp extends RenderOp {
  const SetVisibilityOp({
    required this.nodeId,
    required this.visible,
    required this.pointerEvents,
  });
  final int nodeId;
  final bool visible;
  final PointerEventsMode pointerEvents;
}

final class SetOpacityOp extends RenderOp {
  const SetOpacityOp({required this.nodeId, required this.opacity});
  final int nodeId;
  final double opacity;
}

final class SetTransformOp extends RenderOp {
  const SetTransformOp({required this.nodeId, required this.matrix});
  final int nodeId;
  final List<double> matrix;
}

final class SetBackgroundColorOp extends RenderOp {
  const SetBackgroundColorOp({required this.nodeId, required this.color});
  final int nodeId;
  final RgbaColor color;
}

final class SetBorderRadiusOp extends RenderOp {
  const SetBorderRadiusOp({required this.nodeId, required this.radii});
  final int nodeId;
  final List<double> radii;
}

final class SetBordersOp extends RenderOp {
  const SetBordersOp({
    required this.nodeId,
    required this.top,
    required this.right,
    required this.bottom,
    required this.left,
  });
  final int nodeId;
  final BorderEdgeOp top;
  final BorderEdgeOp right;
  final BorderEdgeOp bottom;
  final BorderEdgeOp left;
}

final class SetClipOp extends RenderOp {
  const SetClipOp({required this.nodeId, required this.clipOverflow});
  final int nodeId;
  final bool clipOverflow;
}

final class SetZIndexOp extends RenderOp {
  const SetZIndexOp({
    required this.nodeId,
    required this.zIndex,
    required this.hasZIndex,
  });
  final int nodeId;
  final int zIndex;
  final bool hasZIndex;
}

final class SetLinearGradientOp extends RenderOp {
  const SetLinearGradientOp({
    required this.nodeId,
    required this.angleDeg,
    required this.stops,
  });
  final int nodeId;
  final double angleDeg;
  final List<GradientStopOp> stops;
}

final class SetBoxShadowsOp extends RenderOp {
  const SetBoxShadowsOp({required this.nodeId, required this.shadows});
  final int nodeId;
  final List<BoxShadowOp> shadows;
}

final class SetBackgroundImageOp extends RenderOp {
  const SetBackgroundImageOp({required this.nodeId, required this.url});
  final int nodeId;
  final String url;
}

final class SetBackdropFilterOp extends RenderOp {
  const SetBackdropFilterOp({required this.nodeId, required this.blurSigma});
  final int nodeId;
  final double blurSigma;
}

final class SetTextContentOp extends RenderOp {
  const SetTextContentOp({
    required this.nodeId,
    required this.text,
    required this.fontSize,
    required this.lineHeight,
    required this.fontWeight,
    required this.fontStyle,
    required this.textAlign,
    required this.ellipsis,
    required this.nowrap,
    required this.maxLines,
    required this.color,
    required this.fontFamily,
  });
  final int nodeId;
  final String text;
  final double fontSize;
  final double lineHeight;
  final int fontWeight;
  final TextFontStyle fontStyle;
  final TextAlignKind textAlign;
  final bool ellipsis;
  final bool nowrap;
  final int maxLines;
  final RgbaColor color;
  final String fontFamily;
}

final class SetRichTextContentOp extends RenderOp {
  const SetRichTextContentOp({
    required this.nodeId,
    required this.runs,
    required this.lineHeight,
    required this.textAlign,
    required this.ellipsis,
    required this.nowrap,
    required this.maxLines,
  });
  final int nodeId;
  final List<RichTextRunOp> runs;
  final double lineHeight;
  final TextAlignKind textAlign;
  final bool ellipsis;
  final bool nowrap;
  final int maxLines;
}

final class SetImagePropsOp extends RenderOp {
  const SetImagePropsOp({required this.nodeId, required this.src, required this.mode});
  final int nodeId;
  final String src;
  final ImageResizeMode mode;
}

final class SetInputPropsOp extends RenderOp {
  const SetInputPropsOp({
    required this.nodeId,
    required this.value,
    required this.placeholder,
    required this.multiline,
    required this.password,
    required this.disabled,
    required this.focused,
    required this.maxLength,
    required this.fontSize,
    required this.color,
    this.placeholderColor = const RgbaColor(153, 153, 153, 255),
    this.paddingLeft = 0.0,
    this.paddingTop = 0.0,
    this.paddingRight = 0.0,
    this.paddingBottom = 0.0,
  });
  final int nodeId;
  final String value;
  final String placeholder;
  final bool multiline;
  final bool password;
  final bool disabled;
  final bool focused;
  final int maxLength;
  final double fontSize;
  final RgbaColor color;
  final RgbaColor placeholderColor;
  final double paddingLeft;
  final double paddingTop;
  final double paddingRight;
  final double paddingBottom;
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

final class SetScrollPropsOp extends RenderOp {
  const SetScrollPropsOp({
    required this.nodeId,
    required this.scrollX,
    required this.scrollY,
    required this.bounces,
    required this.showScrollbar,
    required this.refresherEnabled,
    this.refresherTriggered = false,
    this.scrollEnabled = true,
    this.pagingEnabled = false,
    this.fastDeceleration = false,
    this.scrollWithAnimation = false,
    this.refresherDefaultStyle = RefresherDefaultStyle.black,
    this.refresherBackground = const RgbaColor(0, 0, 0, 0),
    this.refresherThreshold = 45.0,
    required this.scrollLeft,
    required this.scrollTop,
    required this.cacheExtent,
    this.programmaticScrollSeq = 0,
    this.refresherTriggeredSeq = 0,
    this.refresherSlotNodeId = 0,
    this.snapInterval = 0.0,
  });
  final int nodeId;
  final bool scrollX;
  final bool scrollY;
  final bool bounces;
  final bool showScrollbar;
  final bool refresherEnabled;
  final bool refresherTriggered;
  final bool scrollEnabled;
  final bool pagingEnabled;
  final bool fastDeceleration;
  final bool scrollWithAnimation;
  final RefresherDefaultStyle refresherDefaultStyle;
  final RgbaColor refresherBackground;
  final double refresherThreshold;
  final double scrollLeft;
  final double scrollTop;
  final double cacheExtent;
  final int programmaticScrollSeq;
  final int refresherTriggeredSeq;
  final int refresherSlotNodeId;
  final double snapInterval;
}

final class SetListBuilderPropsOp extends RenderOp {
  const SetListBuilderPropsOp({
    required this.nodeId,
    required this.childCount,
    required this.defaultItemExtent,
  });
  final int nodeId;
  final int childCount;
  final double defaultItemExtent;
}

final class SetGridPropsOp extends RenderOp {
  const SetGridPropsOp({
    required this.nodeId,
    required this.gridType,
    required this.crossAxisCount,
    required this.mainAxisGap,
    required this.crossAxisGap,
  });
  final int nodeId;
  final GridLayoutKind gridType;
  final int crossAxisCount;
  final double mainAxisGap;
  final double crossAxisGap;
}

final class SetStickyHeaderPropsOp extends RenderOp {
  const SetStickyHeaderPropsOp({
    required this.nodeId,
    required this.offsetTop,
    required this.allowOverlapping,
  });
  final int nodeId;
  final double offsetTop;
  final bool allowOverlapping;
}

final class SetSwiperPropsOp extends RenderOp {
  const SetSwiperPropsOp({
    required this.nodeId,
    required this.current,
    required this.vertical,
    required this.circular,
    required this.autoplay,
    required this.intervalMs,
    required this.indicatorDots,
    this.durationMs = 500,
    this.indicatorColor = const RgbaColor(0, 0, 0, 77),
    this.indicatorActiveColor = const RgbaColor(0, 0, 0, 255),
    this.previousMargin = 0.0,
    this.nextMargin = 0.0,
    this.displayMultipleItems = 1,
    this.currentSeq = 0,
  });
  final int nodeId;
  final int current;
  final bool vertical;
  final bool circular;
  final bool autoplay;
  final int intervalMs;
  final bool indicatorDots;
  final int durationMs;
  final RgbaColor indicatorColor;
  final RgbaColor indicatorActiveColor;
  final double previousMargin;
  final double nextMargin;
  final int displayMultipleItems;
  final int currentSeq;
}

final class SetDraggableSheetPropsOp extends RenderOp {
  const SetDraggableSheetPropsOp({
    required this.nodeId,
    required this.initialChildSize,
    required this.minChildSize,
    required this.maxChildSize,
    required this.snap,
  });
  final int nodeId;
  final double initialChildSize;
  final double minChildSize;
  final double maxChildSize;
  final bool snap;
}

final class SetHeroPropsOp extends RenderOp {
  const SetHeroPropsOp({required this.nodeId, required this.tag});
  final int nodeId;
  final String tag;
}

final class SetInspectorHighlightOp extends RenderOp {
  const SetInspectorHighlightOp({required this.nodeId, required this.visible});
  final int nodeId;
  final bool visible;
}

final class TakeSnapshotOp extends RenderOp {
  const TakeSnapshotOp({required this.nodeId, required this.requestId});
  final int nodeId;
  final int requestId;
}

final class SetTextureIdOp extends RenderOp {
  const SetTextureIdOp({required this.nodeId, required this.textureId});
  final int nodeId;
  final int textureId;
}

class RenderOpFormatException implements Exception {
  const RenderOpFormatException(this.message);
  final String message;

  @override
  String toString() => 'RenderOpFormatException: $message';
}

/// Little-endian binary encoder matching Rust `RenderOpEncoder` byte-for-byte.
class RenderOpEncoder {
  RenderOpEncoder() {
    _builder.add(renderOpMagic);
    _u16(renderOpVersion);
    _u16(0);
    _u32(0);
  }

  final BytesBuilder _builder = BytesBuilder(copy: true);
  final ByteData _scratch = ByteData(8);
  int _opCount = 0;

  int get opCount => _opCount;

  void add(RenderOp op) {
    _opCount += 1;
    switch (op) {
      case CreateNodeOp():
        _u8(RenderOpCode.createNode);
        _u32(op.nodeId);
        _u8(op.kind.code);
      case DisposeNodeOp():
        _u8(RenderOpCode.disposeNode);
        _u32(op.nodeId);
      case SetRootOp():
        _u8(RenderOpCode.setRoot);
        _u32(op.nodeId);
      case AppendChildOp():
        _u8(RenderOpCode.appendChild);
        _u32(op.parent);
        _u32(op.child);
      case InsertBeforeOp():
        _u8(RenderOpCode.insertBefore);
        _u32(op.parent);
        _u32(op.child);
        _u32(op.before);
      case RemoveChildOp():
        _u8(RenderOpCode.removeChild);
        _u32(op.parent);
        _u32(op.child);
      case MoveChildOp():
        _u8(RenderOpCode.moveChild);
        _u32(op.parent);
        _u32(op.child);
        _u32(op.before);
      case MarkLayoutDirtyOp():
        _u8(RenderOpCode.markLayoutDirty);
        _u32(op.nodeId);
      case SetVisibilityOp():
        _u8(RenderOpCode.setVisibility);
        _u32(op.nodeId);
        _bool(op.visible);
        _u8(op.pointerEvents.code);
      case SetOpacityOp():
        _u8(RenderOpCode.setOpacity);
        _u32(op.nodeId);
        _f32(op.opacity);
      case SetTransformOp():
        _u8(RenderOpCode.setTransform);
        _u32(op.nodeId);
        for (var i = 0; i < 6; i++) {
          _f32(op.matrix[i]);
        }
      case SetBackgroundColorOp():
        _u8(RenderOpCode.setBackgroundColor);
        _u32(op.nodeId);
        _rgba(op.color);
      case SetBorderRadiusOp():
        _u8(RenderOpCode.setBorderRadius);
        _u32(op.nodeId);
        for (var i = 0; i < 4; i++) {
          _f32(op.radii[i]);
        }
      case SetBordersOp():
        _u8(RenderOpCode.setBorders);
        _u32(op.nodeId);
        for (final edge in <BorderEdgeOp>[op.top, op.right, op.bottom, op.left]) {
          _f32(edge.width);
          _u8(edge.style.code);
          _rgba(edge.color);
        }
      case SetClipOp():
        _u8(RenderOpCode.setClip);
        _u32(op.nodeId);
        _bool(op.clipOverflow);
      case SetZIndexOp():
        _u8(RenderOpCode.setZIndex);
        _u32(op.nodeId);
        _i32(op.zIndex);
        _bool(op.hasZIndex);
      case SetLinearGradientOp():
        _u8(RenderOpCode.setLinearGradient);
        _u32(op.nodeId);
        _f32(op.angleDeg);
        _u16(op.stops.length);
        for (final stop in op.stops) {
          _rgba(stop.color);
          if (stop.position != null) {
            _u8(1);
            _f32(stop.position!);
          } else {
            _u8(0);
            _f32(0.0);
          }
        }
      case SetBoxShadowsOp():
        _u8(RenderOpCode.setBoxShadows);
        _u32(op.nodeId);
        _u16(op.shadows.length);
        for (final s in op.shadows) {
          _bool(s.inset);
          _f32(s.offsetX);
          _f32(s.offsetY);
          _f32(s.blur);
          _f32(s.spread);
          _rgba(s.color);
        }
      case SetBackgroundImageOp():
        _u8(RenderOpCode.setBackgroundImage);
        _u32(op.nodeId);
        _str(op.url);
      case SetBackdropFilterOp():
        _u8(RenderOpCode.setBackdropFilter);
        _u32(op.nodeId);
        _f32(op.blurSigma);
      case SetTextContentOp():
        _u8(RenderOpCode.setTextContent);
        _u32(op.nodeId);
        _str(op.text);
        _f32(op.fontSize);
        _f32(op.lineHeight);
        _u16(op.fontWeight);
        _u8(op.fontStyle.code);
        _u8(op.textAlign.code);
        final flags = (op.ellipsis ? 1 : 0) | (op.nowrap ? 2 : 0);
        _u8(flags);
        _u32(op.maxLines);
        _rgba(op.color);
        _str(op.fontFamily);
      case SetRichTextContentOp():
        _u8(RenderOpCode.setRichTextContent);
        _u32(op.nodeId);
        _u16(op.runs.length);
        for (final run in op.runs) {
          _str(run.text);
          _rgba(run.color);
          _f32(run.fontSize);
          _u16(run.fontWeight);
          _u8(run.fontStyle.code);
          _str(run.fontFamily);
        }
        _f32(op.lineHeight);
        _u8(op.textAlign.code);
        final flags = (op.ellipsis ? 1 : 0) | (op.nowrap ? 2 : 0);
        _u8(flags);
        _u32(op.maxLines);
      case SetImagePropsOp():
        _u8(RenderOpCode.setImageProps);
        _u32(op.nodeId);
        _str(op.src);
        _u8(op.mode.code);
      case SetInputPropsOp():
        _u8(RenderOpCode.setInputProps);
        _u32(op.nodeId);
        _str(op.value);
        _str(op.placeholder);
        final flags =
            (op.multiline ? 1 : 0) |
            (op.password ? 2 : 0) |
            (op.disabled ? 4 : 0) |
            (op.focused ? 8 : 0);
        _u8(flags);
        _i32(op.maxLength);
        _f32(op.fontSize);
        _rgba(op.color);
        _rgba(op.placeholderColor);
        _f32(op.paddingLeft);
        _f32(op.paddingTop);
        _f32(op.paddingRight);
        _f32(op.paddingBottom);
      case SetScrollPropsOp():
        _u8(RenderOpCode.setScrollProps);
        _u32(op.nodeId);
        final flags =
            (op.scrollX ? 1 : 0) |
            (op.scrollY ? 2 : 0) |
            (op.bounces ? 4 : 0) |
            (op.showScrollbar ? 8 : 0) |
            (op.refresherEnabled ? 16 : 0) |
            (op.refresherTriggered ? 32 : 0) |
            (op.scrollEnabled ? 64 : 0) |
            (op.pagingEnabled ? 128 : 0) |
            (op.fastDeceleration ? 256 : 0) |
            (op.scrollWithAnimation ? 512 : 0);
        _u16(flags);
        _u8(op.refresherDefaultStyle.code);
        _rgba(op.refresherBackground);
        _f32(op.refresherThreshold);
        _f32(op.scrollLeft);
        _f32(op.scrollTop);
        _f32(op.cacheExtent);
        _u32(op.programmaticScrollSeq);
        _u32(op.refresherTriggeredSeq);
        _u32(op.refresherSlotNodeId);
        _f32(op.snapInterval);
      case SetListBuilderPropsOp():
        _u8(RenderOpCode.setListBuilderProps);
        _u32(op.nodeId);
        _u32(op.childCount);
        _f32(op.defaultItemExtent);
      case SetGridPropsOp():
        _u8(RenderOpCode.setGridProps);
        _u32(op.nodeId);
        _u8(op.gridType.code);
        _u32(op.crossAxisCount);
        _f32(op.mainAxisGap);
        _f32(op.crossAxisGap);
      case SetStickyHeaderPropsOp():
        _u8(RenderOpCode.setStickyHeaderProps);
        _u32(op.nodeId);
        _f32(op.offsetTop);
        _bool(op.allowOverlapping);
      case SetSwiperPropsOp():
        _u8(RenderOpCode.setSwiperProps);
        _u32(op.nodeId);
        _u32(op.current);
        final flags =
            (op.vertical ? 1 : 0) |
            (op.circular ? 2 : 0) |
            (op.autoplay ? 4 : 0) |
            (op.indicatorDots ? 8 : 0);
        _u8(flags);
        _u32(op.intervalMs);
        _u32(op.durationMs);
        _rgba(op.indicatorColor);
        _rgba(op.indicatorActiveColor);
        _f32(op.previousMargin);
        _f32(op.nextMargin);
        _u32(op.displayMultipleItems);
        _u32(op.currentSeq);
      case SetDraggableSheetPropsOp():
        _u8(RenderOpCode.setDraggableSheetProps);
        _u32(op.nodeId);
        _f32(op.initialChildSize);
        _f32(op.minChildSize);
        _f32(op.maxChildSize);
        _bool(op.snap);
      case SetHeroPropsOp():
        _u8(RenderOpCode.setHeroProps);
        _u32(op.nodeId);
        _str(op.tag);
      case SetInspectorHighlightOp():
        _u8(RenderOpCode.setInspectorHighlight);
        _u32(op.nodeId);
        _bool(op.visible);
      case TakeSnapshotOp():
        _u8(RenderOpCode.takeSnapshot);
        _u32(op.nodeId);
        _u64(op.requestId);
      case SetTextureIdOp():
        _u8(RenderOpCode.setTextureId);
        _u32(op.nodeId);
        _i64(op.textureId);
    }
  }

  Uint8List toBytes() {
    final bytes = _builder.toBytes();
    final view = ByteData.sublistView(bytes);
    view.setUint32(8, _opCount, Endian.little);
    return bytes;
  }

  void _u8(int v) => _builder.addByte(v & 0xFF);
  void _bool(bool v) => _builder.addByte(v ? 1 : 0);

  void _u16(int v) {
    _scratch.setUint16(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 2));
  }

  void _u32(int v) {
    _scratch.setUint32(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 4));
  }

  void _i32(int v) {
    _scratch.setInt32(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 4));
  }

  void _u64(int v) {
    _scratch.setUint64(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 8));
  }

  void _i64(int v) {
    _scratch.setInt64(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 8));
  }

  void _f32(double v) {
    _scratch.setFloat32(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 4));
  }

  void _rgba(RgbaColor c) {
    _u8(c.r);
    _u8(c.g);
    _u8(c.b);
    _u8(c.a);
  }

  void _str(String s) {
    final encoded = utf8.encode(s);
    _u32(encoded.length);
    _builder.add(encoded);
  }
}

/// Zero-copy `ByteData` decoder for a `RenderOp` v1 byte batch.
class RenderOpDecoder {
  RenderOpDecoder(this._bytes) : _data = ByteData.sublistView(_bytes) {
    if (_bytes.length < renderOpHeaderBytes) {
      throw const RenderOpFormatException('truncated RenderOp header');
    }
    for (var i = 0; i < 4; i++) {
      if (_bytes[i] != renderOpMagic[i]) {
        throw const RenderOpFormatException('invalid RenderOp magic');
      }
    }
    final version = _data.getUint16(4, Endian.little);
    if (version != renderOpVersion) {
      throw RenderOpFormatException('unsupported RenderOp version: $version');
    }
    _remainingOps = _data.getUint32(8, Endian.little);
    _offset = renderOpHeaderBytes;
  }

  final Uint8List _bytes;
  final ByteData _data;
  int _offset = 0;
  int _remainingOps = 0;

  static List<RenderOp> decodeAll(Uint8List bytes) {
    final decoder = RenderOpDecoder(bytes);
    final ops = <RenderOp>[];
    while (true) {
      final op = decoder.nextOp();
      if (op == null) break;
      ops.add(op);
    }
    if (decoder._offset != bytes.length) {
      throw RenderOpFormatException(
        '${bytes.length - decoder._offset} trailing bytes after op_count',
      );
    }
    return ops;
  }

  RenderOp? nextOp() {
    if (_remainingOps == 0) return null;
    _remainingOps -= 1;
    final code = _u8();
    switch (code) {
      case RenderOpCode.createNode:
        final nodeId = _u32();
        final rawKind = _u8();
        final kind = RenderNodeKind.fromCode(rawKind);
        if (kind == null) {
          throw RenderOpFormatException('invalid RenderNodeKind: $rawKind');
        }
        return CreateNodeOp(nodeId: nodeId, kind: kind);
      case RenderOpCode.disposeNode:
        return DisposeNodeOp(nodeId: _u32());
      case RenderOpCode.setRoot:
        return SetRootOp(nodeId: _u32());
      case RenderOpCode.appendChild:
        return AppendChildOp(parent: _u32(), child: _u32());
      case RenderOpCode.insertBefore:
        return InsertBeforeOp(parent: _u32(), child: _u32(), before: _u32());
      case RenderOpCode.removeChild:
        return RemoveChildOp(parent: _u32(), child: _u32());
      case RenderOpCode.moveChild:
        return MoveChildOp(parent: _u32(), child: _u32(), before: _u32());
      case RenderOpCode.markLayoutDirty:
        return MarkLayoutDirtyOp(nodeId: _u32());
      case RenderOpCode.setVisibility:
        final nodeId = _u32();
        final visible = _bool();
        final rawPe = _u8();
        final pe = PointerEventsMode.fromCode(rawPe);
        if (pe == null) {
          throw RenderOpFormatException('invalid pointer_events: $rawPe');
        }
        return SetVisibilityOp(nodeId: nodeId, visible: visible, pointerEvents: pe);
      case RenderOpCode.setOpacity:
        return SetOpacityOp(nodeId: _u32(), opacity: _f32());
      case RenderOpCode.setTransform:
        final nodeId = _u32();
        final matrix = <double>[_f32(), _f32(), _f32(), _f32(), _f32(), _f32()];
        return SetTransformOp(nodeId: nodeId, matrix: matrix);
      case RenderOpCode.setBackgroundColor:
        return SetBackgroundColorOp(nodeId: _u32(), color: _rgba());
      case RenderOpCode.setBorderRadius:
        return SetBorderRadiusOp(
          nodeId: _u32(),
          radii: <double>[_f32(), _f32(), _f32(), _f32()],
        );
      case RenderOpCode.setBorders:
        return SetBordersOp(
          nodeId: _u32(),
          top: _borderEdge(),
          right: _borderEdge(),
          bottom: _borderEdge(),
          left: _borderEdge(),
        );
      case RenderOpCode.setClip:
        return SetClipOp(nodeId: _u32(), clipOverflow: _bool());
      case RenderOpCode.setZIndex:
        return SetZIndexOp(nodeId: _u32(), zIndex: _i32(), hasZIndex: _bool());
      case RenderOpCode.setLinearGradient:
        final nodeId = _u32();
        final angleDeg = _f32();
        final count = _u16();
        final stops = <GradientStopOp>[];
        for (var i = 0; i < count; i++) {
          final color = _rgba();
          final hasPos = _bool();
          final pos = _f32();
          stops.add(GradientStopOp(color: color, position: hasPos ? pos : null));
        }
        return SetLinearGradientOp(nodeId: nodeId, angleDeg: angleDeg, stops: stops);
      case RenderOpCode.setBoxShadows:
        final nodeId = _u32();
        final count = _u16();
        final shadows = <BoxShadowOp>[];
        for (var i = 0; i < count; i++) {
          shadows.add(
            BoxShadowOp(
              inset: _bool(),
              offsetX: _f32(),
              offsetY: _f32(),
              blur: _f32(),
              spread: _f32(),
              color: _rgba(),
            ),
          );
        }
        return SetBoxShadowsOp(nodeId: nodeId, shadows: shadows);
      case RenderOpCode.setBackgroundImage:
        return SetBackgroundImageOp(nodeId: _u32(), url: _str());
      case RenderOpCode.setBackdropFilter:
        return SetBackdropFilterOp(nodeId: _u32(), blurSigma: _f32());
      case RenderOpCode.setTextContent:
        final nodeId = _u32();
        final text = _str();
        final fontSize = _f32();
        final lineHeight = _f32();
        final fontWeight = _u16();
        final rawStyle = _u8();
        final fontStyle = TextFontStyle.fromCode(rawStyle);
        if (fontStyle == null) {
          throw RenderOpFormatException('invalid font_style: $rawStyle');
        }
        final rawAlign = _u8();
        final textAlign = TextAlignKind.fromCode(rawAlign);
        if (textAlign == null) {
          throw RenderOpFormatException('invalid text_align: $rawAlign');
        }
        final flags = _u8();
        final maxLines = _u32();
        final color = _rgba();
        final fontFamily = _str();
        return SetTextContentOp(
          nodeId: nodeId,
          text: text,
          fontSize: fontSize,
          lineHeight: lineHeight,
          fontWeight: fontWeight,
          fontStyle: fontStyle,
          textAlign: textAlign,
          ellipsis: (flags & 1) != 0,
          nowrap: (flags & 2) != 0,
          maxLines: maxLines,
          color: color,
          fontFamily: fontFamily,
        );
      case RenderOpCode.setRichTextContent:
        final nodeId = _u32();
        final count = _u16();
        final runs = <RichTextRunOp>[];
        for (var i = 0; i < count; i++) {
          final text = _str();
          final color = _rgba();
          final fontSize = _f32();
          final fontWeight = _u16();
          final rawStyle = _u8();
          final fontStyle = TextFontStyle.fromCode(rawStyle);
          if (fontStyle == null) {
            throw RenderOpFormatException('invalid font_style: $rawStyle');
          }
          final fontFamily = _str();
          runs.add(
            RichTextRunOp(
              text: text,
              color: color,
              fontSize: fontSize,
              fontWeight: fontWeight,
              fontStyle: fontStyle,
              fontFamily: fontFamily,
            ),
          );
        }
        final lineHeight = _f32();
        final rawAlign = _u8();
        final textAlign = TextAlignKind.fromCode(rawAlign);
        if (textAlign == null) {
          throw RenderOpFormatException('invalid text_align: $rawAlign');
        }
        final flags = _u8();
        final maxLines = _u32();
        return SetRichTextContentOp(
          nodeId: nodeId,
          runs: runs,
          lineHeight: lineHeight,
          textAlign: textAlign,
          ellipsis: (flags & 1) != 0,
          nowrap: (flags & 2) != 0,
          maxLines: maxLines,
        );
      case RenderOpCode.setImageProps:
        final nodeId = _u32();
        final src = _str();
        final rawMode = _u8();
        final mode = ImageResizeMode.fromCode(rawMode);
        if (mode == null) {
          throw RenderOpFormatException('invalid image mode: $rawMode');
        }
        return SetImagePropsOp(nodeId: nodeId, src: src, mode: mode);
      case RenderOpCode.setInputProps:
        final nodeId = _u32();
        final value = _str();
        final placeholder = _str();
        final flags = _u8();
        final maxLength = _i32();
        final fontSize = _f32();
        final color = _rgba();
        final placeholderColor = _rgba();
        final paddingLeft = _f32();
        final paddingTop = _f32();
        final paddingRight = _f32();
        final paddingBottom = _f32();
        return SetInputPropsOp(
          nodeId: nodeId,
          value: value,
          placeholder: placeholder,
          multiline: (flags & 1) != 0,
          password: (flags & 2) != 0,
          disabled: (flags & 4) != 0,
          focused: (flags & 8) != 0,
          maxLength: maxLength,
          fontSize: fontSize,
          color: color,
          placeholderColor: placeholderColor,
          paddingLeft: paddingLeft,
          paddingTop: paddingTop,
          paddingRight: paddingRight,
          paddingBottom: paddingBottom,
        );
      case RenderOpCode.setScrollProps:
        final nodeId = _u32();
        final flags = _u16();
        final rawRefStyle = _u8();
        final refresherDefaultStyle = RefresherDefaultStyle.fromCode(rawRefStyle);
        if (refresherDefaultStyle == null) {
          throw RenderOpFormatException('invalid refresher_default_style: $rawRefStyle');
        }
        final refresherBackground = _rgba();
        final refresherThreshold = _f32();
        final scrollLeft = _f32();
        final scrollTop = _f32();
        final cacheExtent = _f32();
        final programmaticScrollSeq = _u32();
        final refresherTriggeredSeq = _u32();
        final refresherSlotNodeId = _u32();
        final snapInterval = _f32();
        return SetScrollPropsOp(
          nodeId: nodeId,
          scrollX: (flags & 1) != 0,
          scrollY: (flags & 2) != 0,
          bounces: (flags & 4) != 0,
          showScrollbar: (flags & 8) != 0,
          refresherEnabled: (flags & 16) != 0,
          refresherTriggered: (flags & 32) != 0,
          scrollEnabled: (flags & 64) != 0,
          pagingEnabled: (flags & 128) != 0,
          fastDeceleration: (flags & 256) != 0,
          scrollWithAnimation: (flags & 512) != 0,
          refresherDefaultStyle: refresherDefaultStyle,
          refresherBackground: refresherBackground,
          refresherThreshold: refresherThreshold,
          scrollLeft: scrollLeft,
          scrollTop: scrollTop,
          cacheExtent: cacheExtent,
          programmaticScrollSeq: programmaticScrollSeq,
          refresherTriggeredSeq: refresherTriggeredSeq,
          refresherSlotNodeId: refresherSlotNodeId,
          snapInterval: snapInterval,
        );
      case RenderOpCode.setListBuilderProps:
        return SetListBuilderPropsOp(
          nodeId: _u32(),
          childCount: _u32(),
          defaultItemExtent: _f32(),
        );
      case RenderOpCode.setGridProps:
        final nodeId = _u32();
        final rawType = _u8();
        final gridType = GridLayoutKind.fromCode(rawType);
        if (gridType == null) {
          throw RenderOpFormatException('invalid grid_type: $rawType');
        }
        return SetGridPropsOp(
          nodeId: nodeId,
          gridType: gridType,
          crossAxisCount: _u32(),
          mainAxisGap: _f32(),
          crossAxisGap: _f32(),
        );
      case RenderOpCode.setStickyHeaderProps:
        return SetStickyHeaderPropsOp(
          nodeId: _u32(),
          offsetTop: _f32(),
          allowOverlapping: _bool(),
        );
      case RenderOpCode.setSwiperProps:
        final nodeId = _u32();
        final current = _u32();
        final flags = _u8();
        final intervalMs = _u32();
        final durationMs = _u32();
        final indicatorColor = _rgba();
        final indicatorActiveColor = _rgba();
        final previousMargin = _f32();
        final nextMargin = _f32();
        final displayMultipleItems = _u32();
        final currentSeq = _u32();
        return SetSwiperPropsOp(
          nodeId: nodeId,
          current: current,
          vertical: (flags & 1) != 0,
          circular: (flags & 2) != 0,
          autoplay: (flags & 4) != 0,
          indicatorDots: (flags & 8) != 0,
          intervalMs: intervalMs,
          durationMs: durationMs,
          indicatorColor: indicatorColor,
          indicatorActiveColor: indicatorActiveColor,
          previousMargin: previousMargin,
          nextMargin: nextMargin,
          displayMultipleItems: displayMultipleItems,
          currentSeq: currentSeq,
        );
      case RenderOpCode.setDraggableSheetProps:
        return SetDraggableSheetPropsOp(
          nodeId: _u32(),
          initialChildSize: _f32(),
          minChildSize: _f32(),
          maxChildSize: _f32(),
          snap: _bool(),
        );
      case RenderOpCode.setHeroProps:
        return SetHeroPropsOp(nodeId: _u32(), tag: _str());
      case RenderOpCode.setInspectorHighlight:
        return SetInspectorHighlightOp(nodeId: _u32(), visible: _bool());
      case RenderOpCode.takeSnapshot:
        return TakeSnapshotOp(nodeId: _u32(), requestId: _u64());
      case RenderOpCode.setTextureId:
        return SetTextureIdOp(nodeId: _u32(), textureId: _i64());
      default:
        throw RenderOpFormatException('unknown RenderOp opcode: 0x${code.toRadixString(16)}');
    }
  }

  void _ensure(int n) {
    if (_offset + n > _bytes.length) {
      throw RenderOpFormatException('truncated RenderOp stream at $_offset (needed $n bytes)');
    }
  }

  int _u8() {
    _ensure(1);
    final v = _bytes[_offset];
    _offset += 1;
    return v;
  }

  bool _bool() => _u8() != 0;

  int _u16() {
    _ensure(2);
    final v = _data.getUint16(_offset, Endian.little);
    _offset += 2;
    return v;
  }

  int _u32() {
    _ensure(4);
    final v = _data.getUint32(_offset, Endian.little);
    _offset += 4;
    return v;
  }

  int _i32() {
    _ensure(4);
    final v = _data.getInt32(_offset, Endian.little);
    _offset += 4;
    return v;
  }

  int _u64() {
    _ensure(8);
    final v = _data.getUint64(_offset, Endian.little);
    _offset += 8;
    return v;
  }

  int _i64() {
    _ensure(8);
    final v = _data.getInt64(_offset, Endian.little);
    _offset += 8;
    return v;
  }

  double _f32() {
    _ensure(4);
    final v = _data.getFloat32(_offset, Endian.little);
    _offset += 4;
    return v;
  }

  RgbaColor _rgba() {
    _ensure(4);
    final c = RgbaColor(
      _bytes[_offset],
      _bytes[_offset + 1],
      _bytes[_offset + 2],
      _bytes[_offset + 3],
    );
    _offset += 4;
    return c;
  }

  String _str() {
    final len = _u32();
    _ensure(len);
    final slice = Uint8List.sublistView(_bytes, _offset, _offset + len);
    _offset += len;
    try {
      return utf8.decode(slice);
    } on FormatException catch (e) {
      throw RenderOpFormatException('invalid UTF-8 string: ${e.message}');
    }
  }

  BorderEdgeOp _borderEdge() {
    final width = _f32();
    final rawStyle = _u8();
    final style = BorderLineStyle.fromCode(rawStyle);
    if (style == null) {
      throw RenderOpFormatException('invalid border_style: $rawStyle');
    }
    final color = _rgba();
    return BorderEdgeOp(width: width, style: style, color: color);
  }
}
