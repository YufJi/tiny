import 'dart:io' show Platform;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../controller/skyline_page_controller.dart';
import '../protocol/engine_types.dart';
import '../protocol/render_op_types.dart';
import '../protocol/render_ops.dart';
import '../widgets/skyline_page_stack.dart';
import 'abi_structs.dart';
import 'engine_event_bridge.dart';
import 'tiny_skyline_ffi.dart';

/// Top-level Flutter application booted by `skylineLiveMain` on iOS, Android,
/// and Desktop Flutter Embedder (ADR-0036).
///
/// Connects directly to `native/skyline-ffi` via `dart:ffi` (`DynamicLibrary.process()`
/// by default), registers [SkylineDartFfiTableStruct], drives VSync `beginFrame`,
/// and disposes popped page controllers cleanly.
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
  late final SkylineEngineEventBridge _eventBridge;
  late final SkylinePageStackController _stackController;
  final Map<int, SkylinePageController> _pages = <int, SkylinePageController>{};
  bool _framePending = false;

  @override
  void initState() {
    super.initState();
    _resolveLaunchRouteParams();
    _eventBridge = SkylineEngineEventBridge(
      ffiProvider: () => _ffi,
      windowIdProvider: () => _windowId,
      appRootPath: _appRootPath,
      appId: _appId,
    );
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
      onPageDisposed: _disposePageController,
    );
    _attachNativeHost();
  }

  void _resolveLaunchRouteParams() {
    final route = ui.PlatformDispatcher.instance.defaultRouteName;
    final uri = Uri.tryParse(route);
    if (uri != null) {
      _appRootPath = uri.queryParameters['appRoot'];
      _appId = uri.queryParameters['appId'];
    }
    if (_appRootPath == null || _appRootPath!.isEmpty) {
      final envRoot = Platform.environment['TINY_SKYLINE_APP_ROOT'];
      if (envRoot != null && envRoot.isNotEmpty) {
        _appRootPath = envRoot;
      }
    }
    if (_appId == null || _appId!.isEmpty) {
      final envId = Platform.environment['TINY_SKYLINE_APP_ID'];
      if (envId != null && envId.isNotEmpty) {
        _appId = envId;
      }
    }
  }

  int _resolveWindowId(TinySkylineFfi ffi) {
    if (widget.windowId != null && widget.windowId! > 0) {
      return widget.windowId!;
    }
    final route = ui.PlatformDispatcher.instance.defaultRouteName;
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
      ffi = widget.ffiHost ?? TinySkylineFfi.hostDefault();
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
          _ensurePageController(pageId).applyOps(ops);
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

    SchedulerBinding.instance.addPostFrameCallback((Duration timestamp) {
      if (!mounted) return;
      _ffi?.dispatchEvent(
        windowId: _windowId,
        pageId: _stackController.activePageId,
        nodeId: invalidNodeId,
        eventKind: tinySkylineEvtEngineReady,
      );
      _runBeginFrame(timestamp.inMicroseconds);
    });
  }

  void _scheduleBeginFrame() {
    if (_framePending || !mounted) return;
    _framePending = true;
    SchedulerBinding.instance.scheduleFrameCallback((Duration timestamp) {
      _framePending = false;
      if (!mounted) return;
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
    return _pages.putIfAbsent(pageId, () => _eventBridge.createPageController(pageId));
  }

  void _disposePageController(int pageId) {
    final removed = _pages.remove(pageId);
    removed?.dispose();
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
