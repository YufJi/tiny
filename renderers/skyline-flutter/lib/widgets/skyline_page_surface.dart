import 'package:flutter/widgets.dart';

import '../controller/pointer_dispatcher.dart';
import '../controller/refresher_controller.dart';
import '../controller/scroll_interaction_controller.dart';
import '../controller/skyline_page_controller.dart';
import '../controller/swiper_interaction_controller.dart';
import '../rendering/render_skyline_box.dart';
import '../rendering/render_skyline_root_box.dart';
import 'dom_highlighter_overlay.dart';
import 'skyline_input_overlay.dart';

/// Hosts one [SkylinePageController]'s persistent [RenderSkylineRootBox],
/// pointer/scroll/refresher/swiper interaction controllers, [SkylineInputOverlay],
/// [DomHighLighterOverlay], and `<share-element>` Hero flight proxies.
class SkylinePageSurface extends StatefulWidget {
  const SkylinePageSurface({
    super.key,
    required this.controller,
    this.canEdgeSwipeBack = false,
  });

  final SkylinePageController controller;
  final bool canEdgeSwipeBack;

  @override
  State<SkylinePageSurface> createState() => _SkylinePageSurfaceState();
}

class _SkylinePageSurfaceState extends State<SkylinePageSurface>
    with TickerProviderStateMixin {
  late final SkylineRefresherController _refresherController;
  late final SkylineScrollInteractionController _scrollController;
  late final SkylineSwiperInteractionController _swiperController;
  late final SkylinePointerDispatcher _pointerDispatcher;

  @override
  void initState() {
    super.initState();
    _refresherController = SkylineRefresherController(
      vsync: this,
      pageController: widget.controller,
    );
    _scrollController = SkylineScrollInteractionController(
      vsync: this,
      pageController: widget.controller,
      refresherController: _refresherController,
      isMounted: () => mounted,
    );
    _swiperController = SkylineSwiperInteractionController(
      vsync: this,
      pageController: widget.controller,
      isMounted: () => mounted,
    );
    _pointerDispatcher = SkylinePointerDispatcher(
      pageController: widget.controller,
      scrollController: _scrollController,
      refresherController: _refresherController,
      swiperController: _swiperController,
      canEdgeSwipeBack: widget.canEdgeSwipeBack,
    );
    widget.controller.addListener(_onControllerChanged);
    widget.controller.attachSurfaceDelegate(_pointerDispatcher);
  }

  @override
  void didUpdateWidget(covariant SkylinePageSurface oldWidget) {
    super.didUpdateWidget(oldWidget);
    _pointerDispatcher.canEdgeSwipeBack = widget.canEdgeSwipeBack;
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_onControllerChanged);
      oldWidget.controller.detachSurfaceDelegate(_pointerDispatcher);
      _pointerDispatcher.updatePageController(widget.controller);
      widget.controller.addListener(_onControllerChanged);
      widget.controller.attachSurfaceDelegate(_pointerDispatcher);
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_onControllerChanged);
    widget.controller.detachSurfaceDelegate(_pointerDispatcher);
    _swiperController.dispose();
    _refresherController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  void _onControllerChanged() {
    if (mounted) setState(() {});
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
      onPointerDown: _pointerDispatcher.handlePointerDown,
      onPointerMove: _pointerDispatcher.handlePointerMove,
      onPointerUp: _pointerDispatcher.handlePointerUp,
      onPointerCancel: _pointerDispatcher.handlePointerCancel,
      onPointerSignal: _pointerDispatcher.handlePointerSignal,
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
                widget.controller.onInputConfirmed?.call(id, value);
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
                  child: Hero(
                    tag: entry.value,
                    flightShuttleBuilder: (
                      BuildContext flightContext,
                      Animation<double> animation,
                      HeroFlightDirection direction,
                      BuildContext fromHeroContext,
                      BuildContext toHeroContext,
                    ) {
                      final box = widget.controller.registry[entry.key];
                      if (box == null || box.isDisposed) return const SizedBox.expand();
                      return CustomPaint(painter: _SkylineHeroVisualProxy(box));
                    },
                    child: const SizedBox.expand(),
                  ),
                ),
              ),
        ],
      ),
    );
  }
}

class _SkylineHeroVisualProxy extends CustomPainter {
  const _SkylineHeroVisualProxy(this.box);

  final RenderSkylineBox box;

  @override
  void paint(Canvas canvas, Size size) {
    box.paintHeroProxy(canvas, size);
  }

  @override
  bool shouldRepaint(covariant _SkylineHeroVisualProxy oldDelegate) =>
      oldDelegate.box != box;
}

class _SkylineRootRenderWidget extends LeafRenderObjectWidget {
  const _SkylineRootRenderWidget({required this.rootBox});

  final RenderSkylineRootBox rootBox;

  @override
  RenderObject createRenderObject(BuildContext context) => rootBox;

  @override
  void updateRenderObject(BuildContext context, RenderObject renderObject) {}
}
