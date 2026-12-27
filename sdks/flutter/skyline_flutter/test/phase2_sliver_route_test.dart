import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:skyline_flutter/core/ffi_bindings.dart';
import 'package:skyline_flutter/core/render_op.dart';
import 'package:skyline_flutter/gestures/gesture_arena_bridge.dart';
import 'package:skyline_flutter/rendering/render_skyline_box.dart';
import 'package:skyline_flutter/rendering/render_skyline_image.dart';
import 'package:skyline_flutter/routing/skyline_page_stack.dart';
import 'package:skyline_flutter/skyline_live.dart';
import 'package:skyline_flutter/slivers/skyline_slivers.dart';

void main() {
  testWidgets('list-builder lazily mounts and recycles items as scroll-view scrolls', (
    WidgetTester tester,
  ) async {
    final mounted = <int>[];
    final unmounted = <int>[];
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 375, height: 200),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 375, height: 64000),
      ],
      onSliverMount: (int cid, int idx) => mounted.add(idx),
      onSliverUnmount: (int cid, int idx) => unmounted.add(idx),
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.scrollView),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.listBuilder),
      AppendChildOp(parent: 1, child: 2),
      AppendChildOp(parent: 2, child: 3),
      SetRootOp(nodeId: 1),
      SetScrollPropsOp(
        nodeId: 2,
        scrollX: false,
        scrollY: true,
        bounces: true,
        showScrollbar: true,
        refresherEnabled: false,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 128,
      ),
      SetListBuilderPropsOp(nodeId: 3, childCount: 1000, defaultItemExtent: 64),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(width: 375, height: 300, child: SkylinePageSurface(controller: controller)),
        ),
      ),
    );
    await tester.pump();

    // Only initial visible + cache items mounted (far less than 1000).
    expect(mounted.isNotEmpty, isTrue);
    expect(mounted.length, lessThan(30));

    // Scroll far down (700px) -> earlier items unmount, later items mount.
    final surfaceTopLeft = tester.getTopLeft(find.byType(SkylinePageSurface));
    await tester.dragFrom(surfaceTopLeft + const Offset(150, 180), const Offset(0, -160));
    await tester.dragFrom(surfaceTopLeft + const Offset(150, 180), const Offset(0, -160));
    await tester.dragFrom(surfaceTopLeft + const Offset(150, 180), const Offset(0, -160));
    await tester.pump();

    expect(unmounted.isNotEmpty, isTrue);
    expect(controller.virtualizer.mountedIndices(3).any((i) => i >= 8), isTrue);

    controller.dispose();
  });

  testWidgets('swiper handles horizontal paging with circular wrap and draggable-sheet snaps', (
    WidgetTester tester,
  ) async {
    int? swiperPage;
    double? sheetSize;
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 140),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 300, height: 140),
        const SkylineLayoutRect(nodeId: 4, left: 0, top: 0, width: 300, height: 140),
        const SkylineLayoutRect(nodeId: 5, left: 0, top: 180, width: 300, height: 200),
      ],
      onSwiperChanged: (int nodeId, int idx, String source) => swiperPage = idx,
      onSheetSizeChanged: (int nodeId, double size) => sheetSize = size,
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.swiper),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 4, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 5, kind: RenderNodeKind.draggableSheet),
      AppendChildOp(parent: 1, child: 2),
      AppendChildOp(parent: 2, child: 3),
      AppendChildOp(parent: 2, child: 4),
      AppendChildOp(parent: 1, child: 5),
      SetRootOp(nodeId: 1),
      SetSwiperPropsOp(
        nodeId: 2,
        current: 0,
        vertical: false,
        circular: true,
        autoplay: false,
        intervalMs: 3000,
        indicatorDots: true,
      ),
      SetDraggableSheetPropsOp(
        nodeId: 5,
        initialChildSize: 0.5,
        minChildSize: 0.25,
        maxChildSize: 0.9,
        snap: true,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(width: 300, height: 400, child: SkylinePageSurface(controller: controller)),
        ),
      ),
    );
    await tester.pump();

    // Swipe left across swiper -> page advances 0 -> 1 and eases smoothly to rest.
    final center = tester.getCenter(find.byType(SkylinePageSurface));
    final topLeft = tester.getTopLeft(find.byType(SkylinePageSurface));
    await tester.dragFrom(topLeft + const Offset(240, 70), const Offset(-140, 0));
    await tester.pumpAndSettle();
    expect(swiperPage, 1);

    // Drag sheet up near top -> snaps to maxChildSize (0.9).
    await tester.dragFrom(Offset(center.dx, topLeft.dy + 250), const Offset(0, -140));
    await tester.pumpAndSettle();
    expect(sheetSize, closeTo(0.9, 0.05));

    controller.dispose();
  });

  testWidgets('Single-engine SkylinePageStack pushes CustomRoute with Hero and supports edge swipe-back', (
    WidgetTester tester,
  ) async {
    final pages = <int, SkylinePageController>{};
    final poppedPages = <int>[];

    SkylinePageController getPage(int id) {
      return pages.putIfAbsent(id, () {
        final c = SkylinePageController(
          calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
            SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
            SkylineLayoutRect(
              nodeId: 2,
              left: id == 1 ? 16 : 60,
              top: id == 1 ? 20 : 80,
              width: id == 1 ? 80 : 180,
              height: id == 1 ? 80 : 180,
            ),
          ],
        );
        c.applyOps(<RenderOp>[
          const CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
          const CreateNodeOp(nodeId: 2, kind: RenderNodeKind.hero),
          const AppendChildOp(parent: 1, child: 2),
          const SetRootOp(nodeId: 1),
          const SetHeroPropsOp(nodeId: 2, tag: 'shared-card'),
          SetBackgroundColorOp(
            nodeId: 2,
            color: id == 1 ? const RgbaColor(7, 193, 96, 255) : const RgbaColor(26, 115, 232, 255),
          ),
        ]);
        return c;
      });
    }

    final stack = SkylinePageStackController(
      initialPageId: 1,
      resolvePageController: getPage,
      onUserNavigateBack: poppedPages.add,
    );

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(
            width: 375,
            height: 667,
            child: SkylinePageStackView(stackController: stack),
          ),
        ),
      ),
    );
    await tester.pump();
    expect(stack.stack, <int>[1]);

    // Push page 2 inside the SAME Navigator / FlutterEngine with Hero tag 'shared-card'.
    stack.pushPage(2, const SkylineRouteConfig(transition: SkylineRouteTransitionStyle.cupertino));
    await tester.pumpAndSettle();
    expect(stack.stack, <int>[1, 2]);
    expect(stack.activePageId, 2);

    // Edge-swipe from left edge (>35% width) dismisses page 2 and notifies native host!
    final topLeft = tester.getTopLeft(find.byType(SkylinePageStackView));
    await tester.dragFrom(topLeft + const Offset(10, 300), const Offset(220, 0));
    await tester.pumpAndSettle();

    expect(stack.stack, <int>[1]);
    expect(poppedPages, <int>[2]);

    stack.dispose();
    for (final p in pages.values) {
      p.dispose();
    }
  });

  test('SkylineGestureArbitrator tracks multi-pointer pinch scale and double-tap', () {
    final arena = SkylineGestureArbitrator();
    arena.begin(1, const Offset(100, 100), 1000, canEdgeSwipeBack: false);
    expect(arena.endPointer(1, const Offset(102, 100), 1080), isFalse);

    arena.begin(2, const Offset(104, 102), 1200, canEdgeSwipeBack: false);
    expect(arena.endPointer(2, const Offset(104, 102), 1250), isTrue);

    // Two-finger pinch zoom
    arena.begin(10, const Offset(100, 200), 2000, canEdgeSwipeBack: false);
    arena.begin(11, const Offset(200, 200), 2010, canEdgeSwipeBack: false);
    expect(arena.pointerCount, 2);
    arena.update(11, const Offset(300, 200), 2040);
    expect(arena.currentScale, closeTo(2.0, 0.01));
    expect(arena.focalPoint, const Offset(200, 200));
  });

  test('draggable-sheet shifts visual offset and hit-testing with live detent', () {
    final cache = SkylineImageCache();
    final sheet = RenderSkylineBox(
      nodeId: 10,
      kind: RenderNodeKind.draggableSheet,
      imageCache: cache,
    )
      ..computedSize = const Size(375, 300)
      ..sheetState = SkylineDraggableSheetState(
        props: const SetDraggableSheetPropsOp(
          nodeId: 10,
          initialChildSize: 0.5,
          minChildSize: 0.25,
          maxChildSize: 0.9,
          snap: true,
        ),
      );
    sheet.layout(const BoxConstraints.tightFor(width: 375, height: 300), parentUsesSize: true);
    expect(sheet.sheetTranslateY, closeTo(0.0, 0.01));

    // Drag sheet upward from 0.5 -> 0.75: translateY becomes negative (slides up)
    sheet.sheetState!.currentSize = 0.75;
    expect(sheet.sheetTranslateY, lessThan(-100.0));
    expect(sheet.hitTestSkylineNode(Offset(100, sheet.sheetTranslateY + 20)), equals(sheet));
    expect(sheet.hitTestSkylineNode(const Offset(100, 280)), isNull);

    sheet.dispose();
    cache.dispose();
  });

  testWidgets('scroll-view with snapInterval snaps to exact row multiples and isolates from outer scroll-view', (
    WidgetTester tester,
  ) async {
    double? outerTop;
    double? wheelTop;
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 300),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 300, height: 900),
        const SkylineLayoutRect(nodeId: 4, left: 0, top: 20, width: 300, height: 220),
        const SkylineLayoutRect(nodeId: 5, left: 0, top: 0, width: 300, height: 660),
      ],
      onScrollChanged: (int nodeId, double left, double top) {
        if (nodeId == 2) outerTop = top;
        if (nodeId == 4) wheelTop = top;
      },
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.scrollView),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 4, kind: RenderNodeKind.scrollView),
      CreateNodeOp(nodeId: 5, kind: RenderNodeKind.view),
      AppendChildOp(parent: 1, child: 2),
      AppendChildOp(parent: 2, child: 3),
      AppendChildOp(parent: 3, child: 4),
      AppendChildOp(parent: 4, child: 5),
      SetRootOp(nodeId: 1),
      SetScrollPropsOp(
        nodeId: 2,
        scrollX: false,
        scrollY: true,
        bounces: true,
        showScrollbar: false,
        refresherEnabled: false,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 0,
      ),
      SetScrollPropsOp(
        nodeId: 4,
        scrollX: false,
        scrollY: true,
        bounces: true,
        showScrollbar: false,
        refresherEnabled: false,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 0,
        snapInterval: 44,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(width: 300, height: 300, child: SkylinePageSurface(controller: controller)),
        ),
      ),
    );
    await tester.pump();

    final topLeft = tester.getTopLeft(find.byType(SkylinePageSurface));
    // Drag wheel up by ~70px (between row 1=44 and row 2=88) -> snaps to exact multiple of 44!
    await tester.dragFrom(topLeft + const Offset(150, 150), const Offset(0, -70));
    await tester.pumpAndSettle();
    expect(wheelTop, isNotNull);
    expect(wheelTop! % 44.0, closeTo(0.0, 0.05));
    expect(wheelTop!, greaterThanOrEqualTo(44.0));
    // Outer scroll-view must NOT have been scrolled by dragging inside the wheel.
    expect(outerTop, isNull);

    controller.dispose();
  });

  testWidgets('swiper supports indicator dot tap and circular backward wrap', (
    WidgetTester tester,
  ) async {
    final changes = <(int, String)>[];
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 150),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 300, height: 150),
        const SkylineLayoutRect(nodeId: 4, left: 0, top: 0, width: 300, height: 150),
        const SkylineLayoutRect(nodeId: 5, left: 0, top: 0, width: 300, height: 150),
      ],
      onSwiperChanged: (int nodeId, int idx, String src) => changes.add((idx, src)),
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.swiper),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 4, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 5, kind: RenderNodeKind.view),
      AppendChildOp(parent: 1, child: 2),
      AppendChildOp(parent: 2, child: 3),
      AppendChildOp(parent: 2, child: 4),
      AppendChildOp(parent: 2, child: 5),
      SetRootOp(nodeId: 1),
      SetSwiperPropsOp(
        nodeId: 2,
        current: 0,
        vertical: false,
        circular: true,
        autoplay: false,
        intervalMs: 3000,
        indicatorDots: true,
        durationMs: 200,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(width: 300, height: 150, child: SkylinePageSurface(controller: controller)),
        ),
      ),
    );
    await tester.pump();

    // Drag right from index 0 with circular=true -> wraps backward to index 2!
    final topLeft = tester.getTopLeft(find.byType(SkylinePageSurface));
    await tester.dragFrom(topLeft + const Offset(60, 75), const Offset(140, 0));
    await tester.pumpAndSettle();
    expect(changes.last, (2, 'touch'));

    // Tap center dot (index 1, at x=150, y=138) -> jumps smoothly to index 1!
    await tester.tapAt(topLeft + const Offset(150, 138));
    await tester.pumpAndSettle();
    expect(changes.last, (1, 'touch'));

    controller.dispose();
  });
}
