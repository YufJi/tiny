import 'dart:convert';
import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import 'core/ffi_bindings.dart';
import 'core/node_registry.dart';
import 'core/render_op.dart';
import 'gestures/gesture_arena_bridge.dart';
import 'input/skyline_input.dart';
import 'inspector/dom_highlighter.dart';
import 'rendering/render_skyline_box.dart';
import 'rendering/render_skyline_image.dart';
import 'routing/skyline_page_stack.dart';
import 'slivers/skyline_scroll_physics.dart';
import 'slivers/skyline_slivers.dart';

typedef SkylinePointerSink = void Function(
  int eventKind,
  int nodeId,
  Offset pagePosition,
  int pointerId,
);

typedef SkylineScrollSink = void Function(int nodeId, double scrollLeft, double scrollTop);

/// Controller owning the persistent [SkylineNodeRegistry] and [RenderSkylineRootBox]
/// for one active Skyline page.
class SkylinePageController extends ChangeNotifier {
  SkylinePageController({
    required SkylineLayoutCalculator calculateLayout,
    SkylineImageCache? imageCache,
    this.onImageMetrics,
    this.onPointerEvent,
    this.onScrollChanged,
    this.onPageScrollChanged,
    this.onInputChanged,
    this.onInputFocusChanged,
    this.onSliverMount,
    this.onSliverUnmount,
    this.onSwiperChanged,
    this.onSheetSizeChanged,
    this.onRefresherTriggered,
    this.onSnapshotReady,
  }) : imageCache = imageCache ?? SkylineImageCache() {
    virtualizer = SkylineSliverVirtualizer(
      onMountChild: (int containerId, int index) => onSliverMount?.call(containerId, index),
      onUnmountChild: (int containerId, int index) => onSliverUnmount?.call(containerId, index),
    );
    registry = SkylineNodeRegistry(
      imageCache: this.imageCache,
      onImageMetrics: onImageMetrics,
      onRootChanged: (int? rootId, RenderSkylineBox? box) {
        rootRenderBox.setRoot(rootId, box);
      },
      onInspectorHighlightChanged: (_) => notifyListeners(),
      onLayoutDirty: () => rootRenderBox.markNeedsLayout(),
      onListBuilderUpdated: (int containerId, SetListBuilderPropsOp props) {
        final box = registry[containerId];
        final double vpH =
            (box != null && box.hasSize && box.size.height > 0) ? box.size.height : 667.0;
        virtualizer.updateViewport(
          containerId: containerId,
          props: props,
          scrollOffset: box?.scrollTop ?? 0.0,
          viewportExtent: vpH,
        );
      },
      onTakeSnapshot: (int nodeId, int requestId, RenderSkylineBox box) {
        box.captureSnapshotPng().then((Uint8List? png) {
          if (png != null && !_disposed) {
            onSnapshotReady?.call(nodeId, requestId, png);
          }
        });
      },
    );
    rootRenderBox = RenderSkylineRootBox(
      lookupNode: (int id) => registry[id],
      calculateLayout: calculateLayout,
      onLayoutUpdated: _scheduleOverlayRefresh,
    );
  }

  final SkylineImageCache imageCache;
  late final SkylineNodeRegistry registry;
  late final RenderSkylineRootBox rootRenderBox;
  late final SkylineSliverVirtualizer virtualizer;

  final void Function(int nodeId, double natW, double natH)? onImageMetrics;
  final SkylinePointerSink? onPointerEvent;
  final SkylineScrollSink? onScrollChanged;
  final void Function(double scrollTop)? onPageScrollChanged;
  final void Function(int nodeId, String value)? onInputChanged;
  final void Function(int? nodeId)? onInputFocusChanged;
  final void Function(int containerId, int index)? onSliverMount;
  final void Function(int containerId, int index)? onSliverUnmount;
  final void Function(int nodeId, int currentIndex)? onSwiperChanged;
  final void Function(int nodeId, double sizeFraction)? onSheetSizeChanged;
  final void Function(int nodeId)? onRefresherTriggered;
  final void Function(int nodeId, int requestId, Uint8List pngBytes)? onSnapshotReady;

  int? _focusedInputNodeId;
  bool _overlayRefreshScheduled = false;

  int? get focusedInputNodeId => _focusedInputNodeId;

  void applyOps(List<RenderOp> ops) {
    registry.applyOps(ops);
  }

  SkylineTextMeasureMetrics measureText(int nodeId, double? maxWidth, double? maxHeight) =>
      registry.measureText(nodeId, maxWidth, maxHeight);

  void focusInput(int? nodeId) {
    if (_focusedInputNodeId == nodeId) return;
    _focusedInputNodeId = nodeId;
    onInputFocusChanged?.call(nodeId);
    notifyListeners();
  }

  Rect? rectOfNodeInRoot(int nodeId) {
    final box = registry[nodeId];
    if (box == null || !box.attached || !box.hasSize) return null;
    try {
      final topLeft = box.getTransformTo(rootRenderBox).getTranslation();
      return Rect.fromLTWH(topLeft.x, topLeft.y, box.size.width, box.size.height);
    } catch (_) {
      return null;
    }
  }

  void _scheduleOverlayRefresh() {
    if (_overlayRefreshScheduled) return;
    if (_focusedInputNodeId == null && registry.highlightedNodeId == null) return;
    _overlayRefreshScheduled = true;
    SchedulerBinding.instance.addPostFrameCallback((_) {
      _overlayRefreshScheduled = false;
      if (!_disposed) notifyListeners();
    });
  }

  bool _disposed = false;

  @override
  void dispose() {
    _disposed = true;
    virtualizer.dispose();
    registry.dispose();
    imageCache.dispose();
    super.dispose();
  }
}

/// Hosts one [SkylinePageController]'s persistent [RenderSkylineRootBox], native
/// pointer/scroll physics, [SkylineInputOverlay], and [DomHighLighterOverlay].
class SkylinePageSurface extends StatefulWidget {
  const SkylinePageSurface({super.key, required this.controller});

  final SkylinePageController controller;

  @override
  State<SkylinePageSurface> createState() => _SkylinePageSurfaceState();
}

class _SkylinePageSurfaceState extends State<SkylinePageSurface>
    with SingleTickerProviderStateMixin {
  final SkylineGestureArbitrator _arena = SkylineGestureArbitrator();
  late final SkylineScrollFlingController _flingController;
  RenderSkylineBox? _activeScrollBox;
  RenderSkylineBox? _flingTargetBox;
  bool _activePageScroll = false;
  bool _flingPageRoot = false;
  RenderSkylineBox? _activeSwiperBox;
  RenderSkylineBox? _activeSheetBox;

  @override
  void initState() {
    super.initState();
    widget.controller.addListener(_onControllerChanged);
    _flingController = SkylineScrollFlingController(
      vsync: this,
      onStep: (double pos) {
        if (_flingPageRoot) {
          final rootBox = widget.controller.rootRenderBox;
          if (rootBox.isDisposed) {
            _flingController.stop();
            return;
          }
          final double nextTop = pos.clamp(0.0, rootBox.maxPageScrollTop);
          if ((nextTop - rootBox.pageScrollTop).abs() > 0.05) {
            rootBox.setPageScrollTop(nextTop);
            widget.controller.onPageScrollChanged?.call(nextTop);
          }
          return;
        }
        final sv = _flingTargetBox;
        if (sv == null || sv.isDisposed) {
          _flingController.stop();
          return;
        }
        final sp = sv.scrollProps;
        if (sp == null) return;
        final double maxY = math.max(0.0, sv.computeScrollContentSize().height - sv.size.height);
        final double nextTop = pos.clamp(0.0, maxY);
        if ((nextTop - sv.scrollTop).abs() > 0.05) {
          sv.setScrollOffset(sv.scrollLeft, nextTop);
          _updateListBuildersForScrollView(sv, nextTop, sp.cacheExtent);
          widget.controller.onScrollChanged?.call(sv.nodeId, sv.scrollLeft, nextTop);
        }
      },
      onDone: () {
        _flingTargetBox = null;
        _flingPageRoot = false;
      },
    );
  }

  @override
  void didUpdateWidget(covariant SkylinePageSurface oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_onControllerChanged);
      widget.controller.addListener(_onControllerChanged);
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerChanged);
    _flingController.dispose();
    super.dispose();
  }

  void _onControllerChanged() {
    if (mounted) setState(() {});
  }

  void _handlePointerDown(PointerDownEvent e) {
    _flingController.stop();
    _flingTargetBox = null;
    _flingPageRoot = false;
    final rootBox = widget.controller.rootRenderBox;
    final rootChild = rootBox.child;
    final Offset contentPos = e.localPosition + Offset(0, rootBox.pageScrollTop);
    final hit = rootChild?.hitTestSkylineNode(contentPos);
    _arena.begin(
      e.pointer,
      e.localPosition,
      e.timeStamp.inMilliseconds,
      canEdgeSwipeBack: false,
    );
    _activeScrollBox = rootChild?.findScrollViewAt(contentPos);
    _activeSwiperBox = rootChild?.findSwiperAt(contentPos);
    _activeSheetBox = rootChild?.findDraggableSheetAt(contentPos);
    _activePageScroll = _activeScrollBox == null && rootBox.maxPageScrollTop > 1.0;
    widget.controller.onPointerEvent?.call(
      tinySkylineEvtPointerDown,
      hit?.nodeId ?? invalidNodeId,
      e.localPosition,
      e.pointer,
    );
  }

  void _handlePointerMove(PointerMoveEvent e) {
    if (_arena.activePointerId != e.pointer) return;
    final Offset step = _arena.update(e.pointer, e.localPosition, e.timeStamp.inMilliseconds);

    final sw = _activeSwiperBox;
    final sh = _activeSheetBox;
    final sv = _activeScrollBox;

    final bool swiperMatchesAxis = sw != null &&
        sw.swiperState != null &&
        ((sw.swiperState!.props.vertical && _arena.axisLock == GestureAxisLock.vertical) ||
            (!sw.swiperState!.props.vertical && _arena.axisLock == GestureAxisLock.horizontal));

    if (swiperMatchesAxis) {
      sw.swiperState!.dragOffset += sw.swiperState!.props.vertical ? step.dy : step.dx;
      sw.markNeedsPaint();
    } else if (sh != null &&
        sh.sheetState != null &&
        _arena.axisLock == GestureAxisLock.vertical) {
      final vpH = widget.controller.rootRenderBox.hasSize
          ? widget.controller.rootRenderBox.size.height
          : 667.0;
      final nextSize = sh.sheetState!.applyDragDelta(step.dy, vpH);
      widget.controller.onSheetSizeChanged?.call(sh.nodeId, nextSize);
      sh.markNeedsPaint();
    } else if (sv != null && sv.scrollProps != null) {
      _applyScrollDelta(sv, -step.dx, -step.dy);
    } else if (_activePageScroll && _arena.axisLock == GestureAxisLock.vertical) {
      final rootBox = widget.controller.rootRenderBox;
      final double nextTop = (rootBox.pageScrollTop - step.dy).clamp(0.0, rootBox.maxPageScrollTop);
      if ((nextTop - rootBox.pageScrollTop).abs() > 0.01) {
        rootBox.setPageScrollTop(nextTop);
        widget.controller.onPageScrollChanged?.call(nextTop);
      }
    }

    final rootBox = widget.controller.rootRenderBox;
    final hit = rootBox.child?.hitTestSkylineNode(e.localPosition + Offset(0, rootBox.pageScrollTop));
    widget.controller.onPointerEvent?.call(
      tinySkylineEvtPointerMove,
      hit?.nodeId ?? invalidNodeId,
      e.localPosition,
      e.pointer,
    );
  }

  void _handlePointerUp(PointerUpEvent e) {
    if (_arena.activePointerId != e.pointer) return;
    final bool wasDragged = _arena.movedBeyondSlop;
    final velocity = _arena.velocityPxPerSec;
    final sv = _activeScrollBox;
    final bool wasPageScroll = _activePageScroll;
    final sw = _activeSwiperBox;
    final sh = _activeSheetBox;
    _arena.reset();
    _activeScrollBox = null;
    _activePageScroll = false;
    _activeSwiperBox = null;
    _activeSheetBox = null;

    if (sv != null && sv.scrollProps != null) {
      if (sv.refresherPullDistance > 0) {
        final bool triggered = sv.refresherPullDistance >= 56.0;
        sv.refresherPullDistance = 0.0;
        sv.markNeedsPaint();
        if (triggered) {
          widget.controller.onRefresherTriggered?.call(sv.nodeId);
        }
      } else if (wasDragged && sv.scrollProps!.scrollY && velocity.dy.abs() > 60.0) {
        final double maxY = math.max(0.0, sv.computeScrollContentSize().height - sv.size.height);
        _flingTargetBox = sv;
        _flingController.start(
          position: sv.scrollTop,
          velocity: -velocity.dy,
          minExtent: 0.0,
          maxExtent: maxY,
          bounces: sv.scrollProps!.bounces,
        );
      }
    } else if (wasPageScroll && wasDragged && velocity.dy.abs() > 60.0) {
      final rootBox = widget.controller.rootRenderBox;
      _flingPageRoot = true;
      _flingController.start(
        position: rootBox.pageScrollTop,
        velocity: -velocity.dy,
        minExtent: 0.0,
        maxExtent: rootBox.maxPageScrollTop,
        bounces: true,
      );
    }

    if (sw != null && sw.swiperState != null && sw.swiperState!.dragOffset.abs() > 0.5) {
      final double extent = sw.swiperState!.props.vertical ? sw.size.height : sw.size.width;
      final double vel = sw.swiperState!.props.vertical ? velocity.dy : velocity.dx;
      final prev = sw.swiperState!.currentIndex;
      final next = sw.swiperState!.snapPage(sw.childCount, extent > 0 ? extent : 375.0, vel);
      sw.markNeedsPaint();
      if (next != prev) {
        widget.controller.onSwiperChanged?.call(sw.nodeId, next);
      }
    }
    if (sh != null && sh.sheetState != null && wasDragged) {
      final snapped = sh.sheetState!.snapIfEnabled();
      widget.controller.onSheetSizeChanged?.call(sh.nodeId, snapped);
      sh.markNeedsPaint();
    }

    final rootBox = widget.controller.rootRenderBox;
    final hit = rootBox.child?.hitTestSkylineNode(e.localPosition + Offset(0, rootBox.pageScrollTop));
    final int nodeId = hit?.nodeId ?? invalidNodeId;
    widget.controller.onPointerEvent?.call(
      tinySkylineEvtPointerUp,
      nodeId,
      e.localPosition,
      e.pointer,
    );
    if (!wasDragged) {
      if (hit != null && hit.kind == RenderNodeKind.input && hit.inputProps?.disabled != true) {
        widget.controller.focusInput(hit.nodeId);
      } else if (widget.controller.focusedInputNodeId != null) {
        widget.controller.focusInput(null);
      }
      widget.controller.onPointerEvent?.call(
        tinySkylineEvtTap,
        nodeId,
        e.localPosition,
        e.pointer,
      );
    }
  }

  void _handlePointerCancel(PointerCancelEvent e) {
    if (_arena.activePointerId != e.pointer) return;
    _arena.reset();
    _activeScrollBox = null;
    _activePageScroll = false;
    _activeSwiperBox = null;
    _activeSheetBox = null;
    widget.controller.onPointerEvent?.call(
      tinySkylineEvtPointerCancel,
      invalidNodeId,
      e.localPosition,
      e.pointer,
    );
  }

  void _handlePointerSignal(PointerSignalEvent e) {
    if (e is PointerScrollEvent) {
      final rootBox = widget.controller.rootRenderBox;
      final Offset contentPos = e.localPosition + Offset(0, rootBox.pageScrollTop);
      final sv = rootBox.child?.findScrollViewAt(contentPos);
      if (sv != null && sv.scrollProps != null) {
        _applyScrollDelta(sv, e.scrollDelta.dx, e.scrollDelta.dy);
      } else if (rootBox.maxPageScrollTop > 1.0) {
        final double nextTop =
            (rootBox.pageScrollTop + e.scrollDelta.dy).clamp(0.0, rootBox.maxPageScrollTop);
        if ((nextTop - rootBox.pageScrollTop).abs() > 0.01) {
          rootBox.setPageScrollTop(nextTop);
          widget.controller.onPageScrollChanged?.call(nextTop);
        }
      }
    }
  }

  void _applyScrollDelta(RenderSkylineBox sv, double dx, double dy) {
    final sp = sv.scrollProps!;
    final contentSize = sv.computeScrollContentSize();
    final double maxX = math.max(0.0, contentSize.width - sv.size.width);
    final double maxY = math.max(0.0, contentSize.height - sv.size.height);
    if (sp.refresherEnabled && sp.scrollY && sv.scrollTop <= 0.01 && dy < 0) {
      sv.refresherPullDistance = (sv.refresherPullDistance - dy * 0.55).clamp(0.0, 96.0);
      sv.markNeedsPaint();
      return;
    }
    final double rawLeft = sp.scrollX ? sv.scrollLeft + dx : sv.scrollLeft;
    final double rawTop = sp.scrollY ? sv.scrollTop + dy : sv.scrollTop;
    final double nextLeft = rawLeft.clamp(0.0, maxX);
    final double nextTop = rawTop.clamp(0.0, maxY);
    final double unconsumedDy = sp.scrollY ? (rawTop - nextTop) : dy;
    final double unconsumedDx = sp.scrollX ? (rawLeft - nextLeft) : dx;

    if ((nextLeft - sv.scrollLeft).abs() > 0.01 || (nextTop - sv.scrollTop).abs() > 0.01) {
      sv.setScrollOffset(nextLeft, nextTop);
      _updateListBuildersForScrollView(sv, nextTop, sp.cacheExtent);
      widget.controller.onScrollChanged?.call(sv.nodeId, nextLeft, nextTop);
    }
    if (unconsumedDy.abs() > 0.5 || unconsumedDx.abs() > 0.5) {
      var ancestor = sv.parent;
      while (ancestor is RenderSkylineBox) {
        if (ancestor.kind == RenderNodeKind.scrollView && ancestor.scrollProps != null) {
          _applyScrollDelta(ancestor, unconsumedDx, unconsumedDy);
          break;
        }
        ancestor = ancestor.parent;
      }
    }
  }

  void _updateListBuildersForScrollView(RenderSkylineBox sv, double scrollTop, double cacheExtent) {
    var child = sv.firstChild;
    while (child != null) {
      if (child.listBuilderProps != null) {
        widget.controller.virtualizer.updateViewport(
          containerId: child.nodeId,
          props: child.listBuilderProps!,
          scrollOffset: scrollTop,
          viewportExtent: sv.size.height,
          cacheExtent: cacheExtent,
        );
      }
      child = sv.childAfter(child);
    }
  }

  @override
  Widget build(BuildContext context) {
    final focusedId = widget.controller.focusedInputNodeId;
    final focusedBox = focusedId != null ? widget.controller.registry[focusedId] : null;
    final focusedRect = focusedId != null ? widget.controller.rectOfNodeInRoot(focusedId) : null;

    final highlightId = widget.controller.registry.highlightedNodeId;
    final highlightRect =
        highlightId != null ? widget.controller.rectOfNodeInRoot(highlightId) : null;

    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerDown: _handlePointerDown,
      onPointerMove: _handlePointerMove,
      onPointerUp: _handlePointerUp,
      onPointerCancel: _handlePointerCancel,
      onPointerSignal: _handlePointerSignal,
      child: Stack(
        fit: StackFit.expand,
        children: <Widget>[
          _SkylineRootRenderWidget(rootBox: widget.controller.rootRenderBox),
          if (focusedId != null &&
              focusedBox != null &&
              focusedBox.inputProps != null &&
              focusedRect != null)
            SkylineInputOverlay(
              nodeId: focusedId,
              rect: focusedRect,
              props: focusedBox.inputProps!,
              onChanged: (int id, String value) {
                widget.controller.onInputChanged?.call(id, value);
              },
              onSubmitted: (int id, String value) {
                widget.controller.onInputChanged?.call(id, value);
                widget.controller.focusInput(null);
              },
              onBlur: (int id, String value) {
                widget.controller.onInputChanged?.call(id, value);
                widget.controller.focusInput(null);
              },
            ),
          if (highlightId != null && highlightRect != null)
            DomHighLighterOverlay(nodeId: highlightId, rect: highlightRect),
          for (final entry in widget.controller.registry.heroNodes.entries)
            if (widget.controller.rectOfNodeInRoot(entry.key) case final Rect heroRect)
              Positioned(
                left: heroRect.left,
                top: heroRect.top,
                width: heroRect.width,
                height: heroRect.height,
                child: IgnorePointer(
                  child: Hero(tag: entry.value, child: const SizedBox.expand()),
                ),
              ),
        ],
      ),
    );
  }
}

class _SkylineRootRenderWidget extends LeafRenderObjectWidget {
  const _SkylineRootRenderWidget({required this.rootBox});

  final RenderSkylineRootBox rootBox;

  @override
  RenderObject createRenderObject(BuildContext context) => rootBox;

  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) {}
}

/// Top-level Flutter application booted by `skylineLiveMain` on iOS, Android,
/// and Desktop Flutter Embedder (ADR-0036).
///
/// Connects directly to `native/skyline-ffi` via `dart:ffi` (`DynamicLibrary.process()`
/// by default), registers [SkylineDartFfiTable], and drives VSync `begin_frame`.
class SkylineEngineApp extends StatefulWidget {
  const SkylineEngineApp({
    super.key,
    this.ffiHost,
    this.windowId,
    this.initialPageId = 1,
  });

  final TinySkylineFfi? ffiHost;
  final int? windowId;
  final int initialPageId;

  @override
  State<SkylineEngineApp> createState() => _SkylineEngineAppState();
}

class _SkylineEngineAppState extends State<SkylineEngineApp> {
  TinySkylineFfi? _ffi;
  RegisteredDartTable? _registeredTable;
  int _windowId = 0;
  String? _appRootPath;
  String? _appId;
  late final SkylinePageStackController _stackController;
  final Map<int, SkylinePageController> _pages = <int, SkylinePageController>{};
  bool _framePending = false;

  @override
  void initState() {
    super.initState();
    _stackController = SkylinePageStackController(
      initialPageId: widget.initialPageId,
      resolvePageController: _ensurePageController,
      onUserNavigateBack: (int poppedPageId) {
        _ffi?.dispatchEvent(
          windowId: _windowId,
          pageId: poppedPageId,
          nodeId: invalidNodeId,
          eventKind: tinySkylineEvtNavigateBack,
        );
      },
    );
    _attachNativeHost();
  }

  int _resolveWindowId(TinySkylineFfi ffi) {
    final route = ui.PlatformDispatcher.instance.defaultRouteName;
    final uri = Uri.tryParse(route);
    if (uri != null) {
      _appRootPath = uri.queryParameters['appRoot'];
      _appId = uri.queryParameters['appId'];
    }
    if (widget.windowId != null && widget.windowId! > 0) {
      return widget.windowId!;
    }
    final match = RegExp(r'/window/(\d+)').firstMatch(route);
    if (match != null) {
      final parsed = int.tryParse(match.group(1)!);
      if (parsed != null && parsed > 0) return parsed;
    }
    return ffi.latestWindowId();
  }

  void _attachNativeHost() {
    TinySkylineFfi? ffi;
    try {
      ffi = widget.ffiHost ?? TinySkylineFfi.process();
    } catch (_) {
      return;
    }
    final int winId = _resolveWindowId(ffi);
    if (winId <= 0) return;

    _ffi = ffi;
    _windowId = winId;
    _ensurePageController(_stackController.activePageId);

    _registeredTable = ffi.registerDartTable(
      winId,
      SkylineDartCallbacks(
        onApplyRenderOps: (int wId, int pageId, List<RenderOp> ops) {
          if (wId != _windowId) return;
          final ctrl = _ensurePageController(pageId);
          ctrl.applyOps(ops);
        },
        onMeasureText: (int wId, int pageId, int nodeId, double? maxW, double? maxH) {
          final ctrl = _pages[pageId];
          if (ctrl == null) {
            return const SkylineTextMeasureMetrics(width: 0, height: 0, baseline: 0);
          }
          return ctrl.measureText(nodeId, maxW, maxH);
        },
        onPushPageRoute: (int wId, int pageId, Uint8List configBytes) {
          if (wId != _windowId) return;
          _ensurePageController(pageId);
          _stackController.pushPage(pageId, SkylineRouteConfig.fromJsonBytes(configBytes));
        },
        onPopPageRoute: (int wId, int delta, bool animated) {
          if (wId != _windowId) return;
          _stackController.popPages(delta, animated: animated);
        },
        onScheduleFrame: (int wId) {
          if (wId != _windowId) return;
          _scheduleBeginFrame();
        },
        onSetInspectorHighlight: (int wId, int pageId, int nodeId, bool visible) {
          _pages[pageId]?.applyOps(<RenderOp>[
            SetInspectorHighlightOp(nodeId: nodeId, visible: visible),
          ]);
        },
      ),
    );

    SchedulerBinding.instance.addPostFrameCallback((_) {
      _ffi?.dispatchEvent(
        windowId: _windowId,
        pageId: _stackController.activePageId,
        nodeId: invalidNodeId,
        eventKind: tinySkylineEvtEngineReady,
      );
      _runBeginFrame(DateTime.now().microsecondsSinceEpoch);
    });
  }

  void _scheduleBeginFrame() {
    if (_framePending) return;
    _framePending = true;
    SchedulerBinding.instance.scheduleFrameCallback((Duration timestamp) {
      _framePending = false;
      _runBeginFrame(timestamp.inMicroseconds);
    });
    SchedulerBinding.instance.scheduleFrame();
  }

  void _runBeginFrame(int timestampUs) {
    final ffi = _ffi;
    if (ffi == null || _windowId <= 0) return;
    ffi.beginFrame(_windowId, timestampUs);
  }

  SkylinePageController _ensurePageController(int pageId) {
    return _pages.putIfAbsent(pageId, () {
      return SkylinePageController(
        imageCache: SkylineImageCache(appRootPath: _appRootPath, appId: _appId),
        calculateLayout: (int rootId, double availW, double availH) {
          final ffi = _ffi;
          if (ffi == null || _windowId <= 0) return const <SkylineLayoutRect>[];
          return ffi.calculateLayout(
            windowId: _windowId,
            pageId: pageId,
            rootNodeId: rootId,
            availWidth: availW,
            availHeight: availH,
          );
        },
        onImageMetrics: (int nodeId, double natW, double natH) {
          _ffi?.setImageMetrics(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            naturalWidth: natW,
            naturalHeight: natH,
          );
          final payload = Uint8List.fromList(
            utf8.encode(jsonEncode(<String, num>{'width': natW, 'height': natH})),
          );
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtImageLoad,
            payload: payload,
          );
        },
        onPointerEvent: (int kind, int nodeId, Offset pos, int pointerId) {
          final payload = Uint8List.fromList(
            utf8.encode(
              jsonEncode(<String, num>{'x': pos.dx, 'y': pos.dy, 'id': pointerId}),
            ),
          );
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: kind,
            payload: payload,
          );
        },
        onPageScrollChanged: (double scrollTop) {
          _ffi?.setPageScrollTop(_windowId, pageId, scrollTop);
        },
        onScrollChanged: (int nodeId, double left, double top) {
          final raw = _ffi?.scrollNodeTo(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            scrollLeft: left,
            scrollTop: top,
          );
          if (raw != null && raw != 'null') {
            _ffi?.dispatchEvent(
              windowId: _windowId,
              pageId: pageId,
              nodeId: nodeId,
              eventKind: tinySkylineEvtScroll,
              payload: Uint8List.fromList(utf8.encode(raw)),
            );
          }
        },
        onInputChanged: (int nodeId, String value) {
          _ffi?.setInputValue(_windowId, pageId, nodeId, value);
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtInputChange,
            payload: Uint8List.fromList(utf8.encode(jsonEncode(<String, String>{'value': value}))),
          );
        },
        onInputFocusChanged: (int? nodeId) {
          _ffi?.setInputFocused(_windowId, pageId, nodeId ?? invalidNodeId);
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId ?? invalidNodeId,
            eventKind: nodeId != null ? tinySkylineEvtInputFocus : tinySkylineEvtInputBlur,
          );
        },
        onSliverMount: (int containerId, int index) {
          _ffi?.mountSliverChild(_windowId, pageId, containerId, index);
        },
        onSliverUnmount: (int containerId, int index) {
          _ffi?.unmountSliverChild(_windowId, pageId, containerId, index);
        },
        onSwiperChanged: (int nodeId, int current) {
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtSwiperChange,
            payload: Uint8List.fromList(utf8.encode(jsonEncode(<String, int>{'current': current}))),
          );
        },
        onSheetSizeChanged: (int nodeId, double size) {
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtSheetSizeChange,
            payload: Uint8List.fromList(utf8.encode(jsonEncode(<String, double>{'size': size}))),
          );
        },
        onRefresherTriggered: (int nodeId) {
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtRefresherRefresh,
          );
        },
        onSnapshotReady: (int nodeId, int requestId, Uint8List pngBytes) {
          _ffi?.dispatchEvent(
            windowId: _windowId,
            pageId: pageId,
            nodeId: nodeId,
            eventKind: tinySkylineEvtSnapshotReady,
            payload: Uint8List.fromList(
              utf8.encode(
                jsonEncode(<String, Object>{
                  'requestId': requestId,
                  'pngBase64': base64Encode(pngBytes),
                }),
              ),
            ),
          );
        },
      );
    });
  }

  @override
  void dispose() {
    _registeredTable?.dispose();
    _stackController.dispose();
    for (final ctrl in _pages.values) {
      ctrl.dispose();
    }
    _pages.clear();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.ltr,
      child: ColoredBox(
        color: const Color(0xFFFFFFFF),
        child: SkylinePageStackView(stackController: _stackController),
      ),
    );
  }
}
