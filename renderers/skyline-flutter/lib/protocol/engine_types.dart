import 'dart:convert';
import 'dart:typed_data';

/// FFI ABI version shared with `native/skyline-ffi/include/tiny_skyline_ffi.h`.
const int tinySkylineFfiAbiVersion = 1;

const int tinySkylineOk = 0;
const int tinySkylineErrInvalidArg = -1;
const int tinySkylineErrNotFound = -2;
const int tinySkylineErrAbiMismatch = -3;
const int tinySkylineErrDecode = -4;
const int tinySkylineErrLock = -5;

const int tinySkylineEvtPointerDown = 1;
const int tinySkylineEvtPointerMove = 2;
const int tinySkylineEvtPointerUp = 3;
const int tinySkylineEvtPointerCancel = 4;
const int tinySkylineEvtTap = 5;
const int tinySkylineEvtScroll = 6;
const int tinySkylineEvtInputChange = 7;
const int tinySkylineEvtInputFocus = 8;
const int tinySkylineEvtInputBlur = 9;
const int tinySkylineEvtImageLoad = 10;
const int tinySkylineEvtImageError = 11;
const int tinySkylineEvtEngineReady = 12;
const int tinySkylineEvtSliverMount = 13;
const int tinySkylineEvtSliverUnmount = 14;
const int tinySkylineEvtNavigateBack = 15;
const int tinySkylineEvtSwiperChange = 16;
const int tinySkylineEvtSheetSizeChange = 17;
const int tinySkylineEvtRefresherRefresh = 18;
const int tinySkylineEvtSnapshotReady = 19;
const int tinySkylineEvtRefresherPulling = 20;
const int tinySkylineEvtRefresherRestore = 21;
const int tinySkylineEvtRefresherAbort = 22;
const int tinySkylineEvtScrollStart = 23;
const int tinySkylineEvtScrollEnd = 24;
const int tinySkylineEvtDragStart = 25;
const int tinySkylineEvtDragging = 26;
const int tinySkylineEvtDragEnd = 27;
const int tinySkylineEvtInputConfirm = 28;
const int tinySkylineEvtPageScroll = 29;
const int tinySkylineEvtPageReachBottom = 30;
const int tinySkylineEvtPagePullDownRefresh = 31;
const int tinySkylineEvtPageScrollDone = 32;

/// Measured text box returned to Rust `float-pigment-forest` during layout.
class SkylineTextMeasureMetrics {
  const SkylineTextMeasureMetrics({
    required this.width,
    required this.height,
    this.baseline = 0.0,
  });

  final double width;
  final double height;
  final double baseline;
}

/// Computed box geometry produced by Rust `float-pigment-forest` layout.
class SkylineLayoutRect {
  const SkylineLayoutRect({
    required this.nodeId,
    required this.left,
    required this.top,
    required this.width,
    required this.height,
  });

  final int nodeId;
  final double left;
  final double top;
  final double width;
  final double height;
}

/// Callback invoked by `RenderSkylineRootBox.performLayout` to execute layout.
typedef SkylineLayoutCalculator =
    List<SkylineLayoutRect> Function(int rootNodeId, double availWidth, double availHeight);

/// Transition styles supported by Skyline `CustomRoute` (`wx.router.addRouteBuilder`).
enum SkylineRouteTransitionStyle {
  cupertino,
  modal,
  fade,
  scale,
  none;

  static SkylineRouteTransitionStyle parse(String? raw) => switch (raw?.toLowerCase()) {
    'modal' || 'bottomsheet' || 'halfscreen' => SkylineRouteTransitionStyle.modal,
    'fade' => SkylineRouteTransitionStyle.fade,
    'scale' => SkylineRouteTransitionStyle.scale,
    'none' => SkylineRouteTransitionStyle.none,
    _ => SkylineRouteTransitionStyle.cupertino,
  };
}

class SkylineRouteConfig {
  const SkylineRouteConfig({
    this.transition = SkylineRouteTransitionStyle.cupertino,
    this.opaque = true,
    this.barrierDismissible = false,
    this.allowSwipeBack = true,
    this.transitionDurationMs = 300,
  });

  final SkylineRouteTransitionStyle transition;
  final bool opaque;
  final bool barrierDismissible;
  final bool allowSwipeBack;
  final int transitionDurationMs;

  factory SkylineRouteConfig.fromJsonBytes(Uint8List bytes) {
    if (bytes.isEmpty) return const SkylineRouteConfig();
    try {
      final decoded = jsonDecode(utf8.decode(bytes));
      if (decoded is! Map<String, dynamic>) return const SkylineRouteConfig();
      return SkylineRouteConfig(
        transition: SkylineRouteTransitionStyle.parse(decoded['transition'] as String?),
        opaque: decoded['opaque'] as bool? ?? true,
        barrierDismissible: decoded['barrierDismissible'] as bool? ?? false,
        allowSwipeBack: decoded['allowSwipeBack'] as bool? ?? true,
        transitionDurationMs: (decoded['transitionDuration'] as num?)?.toInt() ?? 300,
      );
    } catch (_) {
      return const SkylineRouteConfig();
    }
  }
}
