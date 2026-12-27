import 'package:flutter/widgets.dart';

import '../controller/skyline_page_controller.dart';
import '../interaction/gesture_arbitrator.dart';
import '../protocol/engine_types.dart';
import 'skyline_page_surface.dart';

/// Interactive edge-swipe back wrapper (aligned with WeChat `DismissiblePage`).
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
        _trackingEdge = d.localPosition.dx <= SkylineGestureArbitrator.edgeSwipeZonePx;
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
/// interactive `DismissiblePage` swipe-back, instant un-animated pop, and cross-page `Hero`.
class SkylineCustomPageRoute extends PageRoute<void> {
  SkylineCustomPageRoute({
    required this.pageId,
    required this.pageController,
    required this.config,
    required this.canSwipeBack,
    required this.onUserNavigateBack,
    this.onRouteDisposed,
  });

  final int pageId;
  final SkylinePageController pageController;
  final SkylineRouteConfig config;
  final bool canSwipeBack;
  final void Function(int pageId) onUserNavigateBack;
  final VoidCallback? onRouteDisposed;

  bool _skipPopTransition = false;

  void disablePopAnimation() {
    _skipPopTransition = true;
    controller?.reverseDuration = Duration.zero;
  }

  @override
  void dispose() {
    super.dispose();
    onRouteDisposed?.call();
  }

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
  Duration get reverseTransitionDuration =>
      _skipPopTransition ? Duration.zero : transitionDuration;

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
/// safe controller disposal after route exit, and cross-page `<share-element>` flights.
class SkylinePageStackController extends ChangeNotifier {
  SkylinePageStackController({
    required this.initialPageId,
    required this.resolvePageController,
    required this.onUserNavigateBack,
    this.onPageDisposed,
  }) {
    _stack.add(initialPageId);
  }

  final int initialPageId;
  final SkylinePageController Function(int pageId) resolvePageController;
  final void Function(int pageId) onUserNavigateBack;
  final void Function(int pageId)? onPageDisposed;

  final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();
  final List<int> _stack = <int>[];
  final Map<int, SkylineCustomPageRoute> _routesByPageId = <int, SkylineCustomPageRoute>{};
  final List<(int, SkylineRouteConfig)> _pendingPushes = <(int, SkylineRouteConfig)>[];

  List<int> get stack => List<int>.unmodifiable(_stack);
  int get activePageId => _stack.isNotEmpty ? _stack.last : initialPageId;

  SkylineCustomPageRoute _createRoute(int pageId, SkylineRouteConfig config, bool canSwipeBack) {
    late final SkylineCustomPageRoute route;
    route = SkylineCustomPageRoute(
      pageId: pageId,
      pageController: resolvePageController(pageId),
      config: config,
      canSwipeBack: canSwipeBack,
      onUserNavigateBack: _handleSwipePop,
      onRouteDisposed: () {
        if (_routesByPageId[pageId] == route) {
          _routesByPageId.remove(pageId);
        }
        if (!_stack.contains(pageId)) {
          onPageDisposed?.call(pageId);
        }
      },
    );
    _routesByPageId[pageId] = route;
    return route;
  }

  void pushPage(int pageId, SkylineRouteConfig config) {
    if (_stack.isNotEmpty && _stack.last == pageId) return;
    _stack.add(pageId);
    final nav = navigatorKey.currentState;
    if (nav != null) {
      nav.push<void>(_createRoute(pageId, config, _stack.length > 1));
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
      nav.push<void>(_createRoute(pageId, config, _stack.length > 1));
    }
  }

  void popPages(int delta, {bool animated = true}) {
    final nav = navigatorKey.currentState;
    final int steps = delta.clamp(1, (_stack.length - 1).clamp(0, _stack.length));
    for (var i = 0; i < steps; i++) {
      if (_stack.length <= 1) break;
      final poppedId = _stack.removeLast();
      final route = _routesByPageId[poppedId];
      if (route != null && !animated) {
        route.disablePopAnimation();
      }
      if (nav != null && nav.canPop()) {
        nav.pop();
      } else {
        _routesByPageId.remove(poppedId);
        onPageDisposed?.call(poppedId);
      }
    }
    notifyListeners();
  }

  void _handleSwipePop(int pageId) {
    if (_stack.length <= 1) return;
    final poppedId = _stack.removeLast();
    final nav = navigatorKey.currentState;
    if (nav != null && nav.canPop()) {
      nav.pop();
    } else {
      _routesByPageId.remove(poppedId);
      onPageDisposed?.call(poppedId);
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
