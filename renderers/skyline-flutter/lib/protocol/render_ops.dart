import 'render_op_types.dart';

/// Incremental render-tree operations streamed from Rust `skyline-core` to Flutter.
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
    this.paddingLeft = 0,
    this.paddingTop = 0,
    this.paddingRight = 0,
    this.paddingBottom = 0,
    this.textDecoration = 0,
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
  final double paddingLeft;
  final double paddingTop;
  final double paddingRight;
  final double paddingBottom;
  final int textDecoration;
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
    this.paddingLeft = 0,
    this.paddingTop = 0,
    this.paddingRight = 0,
    this.paddingBottom = 0,
  });
  final int nodeId;
  final List<RichTextRunOp> runs;
  final double lineHeight;
  final TextAlignKind textAlign;
  final bool ellipsis;
  final bool nowrap;
  final int maxLines;
  final double paddingLeft;
  final double paddingTop;
  final double paddingRight;
  final double paddingBottom;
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
    this.autoHeight = false,
    this.adjustPosition = true,
    this.inputType = 0,
    this.confirmType = 0,
    required this.maxLength,
    required this.fontSize,
    this.lineHeight = 0.0,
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
  final bool autoHeight;
  final bool adjustPosition;
  final int inputType;
  final int confirmType;
  final int maxLength;
  final double fontSize;
  final double lineHeight;
  final RgbaColor color;
  final RgbaColor placeholderColor;
  final double paddingLeft;
  final double paddingTop;
  final double paddingRight;
  final double paddingBottom;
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

final class SetPagePropsOp extends RenderOp {
  const SetPagePropsOp({
    required this.backgroundColor,
    required this.backgroundColorTop,
    required this.backgroundColorBottom,
    required this.backgroundTextStyle,
    required this.disableScroll,
    required this.enablePullDownRefresh,
    required this.pullDownRefreshing,
    required this.onReachBottomDistance,
    required this.scrollToTop,
    required this.scrollToDurationMs,
    required this.scrollToSeq,
    required this.refreshSeq,
  });

  final RgbaColor backgroundColor;
  final RgbaColor backgroundColorTop;
  final RgbaColor backgroundColorBottom;
  /// `0` = dark, `1` = light.
  final int backgroundTextStyle;
  final bool disableScroll;
  final bool enablePullDownRefresh;
  final bool pullDownRefreshing;
  final double onReachBottomDistance;
  final double scrollToTop;
  final int scrollToDurationMs;
  final int scrollToSeq;
  final int refreshSeq;
}
