import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/widgets.dart';

import '../skyline_live.dart';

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

/// Interactive edge-swipe back wrapper (対标 WeChat `DismissiblePage`).
class SkylineDismissiblePage extends StatefulWidget {
  const SkylineDismissiblePage({
    super.key,
    required this.enabled,
    required this.onDismissed,
    required this.child,
  });

  final bool enabled;
  final VoidCallback onDismissed;
  final Widget child;

  @override
  State<SkylineDismissiblePage> createState() => _SkylineDismissiblePageState();
}

class _SkylineDismissiblePageState extends State<SkylineDismissiblePage> {
  double _dragX = 0.0;
  bool _trackingEdge = false;

  @override
  Widget build(BuildContext context) {
    if (!widget.enabled) return widget.child;
    return GestureDetector(
      behavior: HitTestBehavior.translucent,
      onHorizontalDragDown: (DragDownDetails d) {
        _trackingEdge = d.localPosition.dx <= 28.0;
        _dragX = 0.0;
      },
      onHorizontalDragUpdate: (DragUpdateDetails d) {
        if (!_trackingEdge) return;
        setState(() {
          _dragX = (_dragX + d.delta.dx).clamp(0.0, 600.0);
        });
      },
      onHorizontalDragEnd: (DragEndDetails d) {
        if (!_trackingEdge) return;
        _trackingEdge = false;
        final width = context.size?.width ?? 375.0;
        final velocity = d.primaryVelocity ?? 0.0;
        if (_dragX > width * 0.35 || velocity > 450.0) {
          setState(() => _dragX = 0.0);
          widget.onDismissed();
        } else {
          setState(() => _dragX = 0.0);
        }
      },
      onHorizontalDragCancel: () {
        if (_trackingEdge) {
          _trackingEdge = false;
          setState(() => _dragX = 0.0);
        }
      },
      child: Transform.translate(
        offset: Offset(_dragX, 0),
        child: widget.child,
      ),
    );
  }
}

/// Custom Skyline `PageRoute` supporting Cupertino slide, Modal sheet, Fade, Scale,
/// interactive `DismissiblePage` swipe-back, and cross-page `Hero` (`<share-element>`).
class SkylineCustomPageRoute extends PageRoute<void> {
  SkylineCustomPageRoute({
    required this.pageId,
    required this.pageController,
    required this.config,
    required this.canSwipeBack,
    required this.onUserNavigateBack,
  });

  final int pageId;
  final SkylinePageController pageController;
  final SkylineRouteConfig config;
  final bool canSwipeBack;
  final void Function(int pageId) onUserNavigateBack;

  @override
  bool get opaque => config.opaque;

  @override
  bool get barrierDismissible => config.barrierDismissible;

  @override
  Color? get barrierColor => config.opaque ? null : const Color(0x66000000);

  @override
  String? get barrierLabel => null;

  @override
  bool get maintainState => true;

  @override
  Duration get transitionDuration => Duration(
    milliseconds: config.transition == SkylineRouteTransitionStyle.none
        ? 0
        : config.transitionDurationMs.clamp(0, 2000),
  );

  @override
  Widget buildPage(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
  ) {
    return SkylineDismissiblePage(
      enabled: canSwipeBack && config.allowSwipeBack,
      onDismissed: () => onUserNavigateBack(pageId),
      child: ColoredBox(
        color: config.opaque ? const Color(0xFFFFFFFF) : const Color(0x00000000),
        child: SkylinePageSurface(
          controller: pageController,
          canEdgeSwipeBack: canSwipeBack && config.allowSwipeBack,
        ),
      ),
    );
  }

  @override
  Widget buildTransitions(
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) {
    final curved = CurvedAnimation(parent: animation, curve: Curves.easeOutCubic);
    final secondaryCurved = CurvedAnimation(
      parent: secondaryAnimation,
      curve: Curves.easeOutCubic,
    );

    switch (config.transition) {
      case SkylineRouteTransitionStyle.none:
        return child;
      case SkylineRouteTransitionStyle.fade:
        return FadeTransition(opacity: curved, child: child);
      case SkylineRouteTransitionStyle.scale:
        return ScaleTransition(
          scale: Tween<double>(begin: 0.92, end: 1.0).animate(curved),
          child: FadeTransition(opacity: curved, child: child),
        );
      case SkylineRouteTransitionStyle.modal:
        return SlideTransition(
          position: Tween<Offset>(begin: const Offset(0, 1), end: Offset.zero).animate(curved),
          child: child,
        );
      case SkylineRouteTransitionStyle.cupertino:
        return SlideTransition(
          position: Tween<Offset>(
            begin: Offset.zero,
            end: const Offset(-0.28, 0),
          ).animate(secondaryCurved),
          child: SlideTransition(
            position: Tween<Offset>(begin: const Offset(1, 0), end: Offset.zero).animate(curved),
            child: child,
          ),
        );
    }
  }
}

/// Manages a multi-page Skyline navigation stack inside ONE shared `FlutterEngine`,
/// enabling zero-overhead page pushes, custom route transitions, edge-swipe back,
/// and cross-page `<share-element>` (`Hero`) flight animations.
class SkylinePageStackController extends ChangeNotifier {
  SkylinePageStackController({
    required this.initialPageId,
    required this.resolvePageController,
    required this.onUserNavigateBack,
  }) {
    _stack.add(initialPageId);
  }

  final int initialPageId;
  final SkylinePageController Function(int pageId) resolvePageController;
  final void Function(int pageId) onUserNavigateBack;

  final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();
  final List<int> _stack = <int>[];
  final List<(int, SkylineRouteConfig)> _pendingPushes = <(int, SkylineRouteConfig)>[];

  List<int> get stack => List<int>.unmodifiable(_stack);
  int get activePageId => _stack.isNotEmpty ? _stack.last : initialPageId;

  void pushPage(int pageId, SkylineRouteConfig config) {
    if (_stack.isNotEmpty && _stack.last == pageId) return;
    _stack.add(pageId);
    final nav = navigatorKey.currentState;
    if (nav != null) {
      nav.push<void>(
        SkylineCustomPageRoute(
          pageId: pageId,
          pageController: resolvePageController(pageId),
          config: config,
          canSwipeBack: _stack.length > 1,
          onUserNavigateBack: _handleSwipePop,
        ),
      );
    } else {
      _pendingPushes.add((pageId, config));
      WidgetsBinding.instance.addPostFrameCallback((_) => _flushPendingPushes());
    }
    notifyListeners();
  }

  void _flushPendingPushes() {
    final nav = navigatorKey.currentState;
    if (nav == null || _pendingPushes.isEmpty) return;
    final pending = List<(int, SkylineRouteConfig)>.from(_pendingPushes);
    _pendingPushes.clear();
    for (final (pageId, config) in pending) {
      nav.push<void>(
        SkylineCustomPageRoute(
          pageId: pageId,
          pageController: resolvePageController(pageId),
          config: config,
          canSwipeBack: _stack.length > 1,
          onUserNavigateBack: _handleSwipePop,
        ),
      );
    }
  }

  void popPages(int delta, {bool animated = true}) {
    final nav = navigatorKey.currentState;
    final int steps = delta.clamp(1, (_stack.length - 1).clamp(0, _stack.length));
    for (var i = 0; i < steps; i++) {
      if (_stack.length <= 1) break;
      _stack.removeLast();
      if (nav != null && nav.canPop()) {
        nav.pop();
      }
    }
    notifyListeners();
  }

  void _handleSwipePop(int pageId) {
    if (_stack.length <= 1) return;
    _stack.removeLast();
    final nav = navigatorKey.currentState;
    if (nav != null && nav.canPop()) {
      nav.pop();
    }
    onUserNavigateBack(pageId);
    notifyListeners();
  }
}

class SkylinePageStackView extends StatelessWidget {
  const SkylinePageStackView({super.key, required this.stackController});

  final SkylinePageStackController stackController;

  @override
  Widget build(BuildContext context) {
    return Navigator(
      key: stackController.navigatorKey,
      observers: <NavigatorObserver>[HeroController()],
      onGenerateRoute: (_) => SkylineCustomPageRoute(
        pageId: stackController.initialPageId,
        pageController: stackController.resolvePageController(stackController.initialPageId),
        config: const SkylineRouteConfig(transition: SkylineRouteTransitionStyle.none),
        canSwipeBack: false,
        onUserNavigateBack: (_) {},
      ),
    );
  }
}
