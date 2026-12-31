import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:skyline_flutter/skyline_flutter.dart';

// 1x1 transparent PNG
const String _tinyPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

void main() {
  testWidgets('SkylinePageStackController honors animated: false and invokes onPageDisposed', (
    WidgetTester tester,
  ) async {
    final pages = <int, SkylinePageController>{};
    final disposedIds = <int>[];

    SkylinePageController getPage(int id) {
      return pages.putIfAbsent(
        id,
        () => SkylinePageController(
          calculateLayout: (_, double w, double h) => <SkylineLayoutRect>[
            SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: w, height: h),
          ],
        )..applyOps(const <RenderOp>[
            CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
            SetRootOp(nodeId: 1),
          ]),
      );
    }

    final stack = SkylinePageStackController(
      initialPageId: 1,
      resolvePageController: getPage,
      onUserNavigateBack: (_) {},
      onPageDisposed: (int pageId) {
        disposedIds.add(pageId);
        pages.remove(pageId)?.dispose();
      },
    );

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(
          width: 320,
          height: 480,
          child: SkylinePageStackView(stackController: stack),
        ),
      ),
    );
    await tester.pump();

    stack.pushPage(2, const SkylineRouteConfig(transition: SkylineRouteTransitionStyle.cupertino));
    await tester.pumpAndSettle();
    expect(stack.stack, <int>[1, 2]);

    // Unanimated pop should complete in a single frame and dispose page 2 cleanly.
    stack.popPages(1, animated: false);
    await tester.pump();
    await tester.pump();
    expect(stack.stack, <int>[1]);
    expect(disposedIds, <int>[2]);
    expect(pages.containsKey(2), isFalse);

    stack.dispose();
    for (final ctrl in pages.values) {
      ctrl.dispose();
    }
  });

  test('SkylineSwiperState.visibleSlides matches circular and clamped placements', () {
    final circular = SkylineSwiperState(
      props: const SetSwiperPropsOp(
        nodeId: 1,
        current: 0,
        vertical: false,
        circular: true,
        autoplay: false,
        intervalMs: 3000,
        indicatorDots: false,
      ),
    );
    final slides = circular.visibleSlides(3, 300.0);
    expect(slides.any((s) => s.slideIndex == 0 && s.offset == Offset.zero), isTrue);

    circular.dragOffset = 40.0;
    final draggedSlides = circular.visibleSlides(3, 300.0);
    expect(draggedSlides.any((s) => s.slideIndex == 2), isTrue);
  });

  test('SkylineImageCache evicts oldest decoded images beyond maxEntries', () async {
    final cache = SkylineImageCache(maxEntries: 2);
    final loaded = <String>[];
    final uri1 = 'data:image/png;base64,$_tinyPngBase64#1';
    final uri2 = 'data:image/png;base64,$_tinyPngBase64#2';
    final uri3 = 'data:image/png;base64,$_tinyPngBase64#3';

    // Use distinct valid data URIs by padding trailing whitespace in base64 or separate keys.
    final b1 = base64Encode(base64Decode(_tinyPngBase64));
    final data1 = 'data:image/png;k=1;base64,$b1';
    final data2 = 'data:image/png;k=2;base64,$b1';
    final data3 = 'data:image/png;k=3;base64,$b1';
    expect(uri1.isNotEmpty && uri2.isNotEmpty && uri3.isNotEmpty, isTrue);

    cache.resolve(data1, onLoaded: (src, _) => loaded.add(src));
    cache.resolve(data2, onLoaded: (src, _) => loaded.add(src));
    await Future<void>.delayed(const Duration(milliseconds: 50));
    expect(cache.cachedCount, 2);

    // Touch data1 so data2 becomes LRU, then insert data3 -> data2 evicted!
    expect(cache.get(data1), isNotNull);
    cache.resolve(data3, onLoaded: (src, _) => loaded.add(src));
    await Future<void>.delayed(const Duration(milliseconds: 50));

    expect(cache.cachedCount, 2);
    expect(cache.get(data1), isNotNull);
    expect(cache.get(data3), isNotNull);
    expect(cache.get(data2), isNull);

    cache.dispose();
  });

  test('computeNextRefresherPullDistance respects WeChat 55px default cap and damping', () {
    const sp = SetScrollPropsOp(
      nodeId: 1,
      scrollX: false,
      scrollY: true,
      bounces: true,
      showScrollbar: true,
      refresherEnabled: true,
      refresherDefaultStyle: RefresherDefaultStyle.black,
      refresherThreshold: 120.0,
      scrollLeft: 0,
      scrollTop: 0,
      cacheExtent: 0,
    );
    expect(effectiveRefresherThreshold(sp), 55.0);
    final pulled = computeNextRefresherPullDistance(
      sp: sp,
      currentOffset: 0.0,
      fingerDy: 500.0,
      viewportHeight: 400.0,
    );
    expect(pulled, 105.0);

    // Verify Uint8List import isn't unused: test SkylineRouteConfig JSON parser.
    final cfg = SkylineRouteConfig.fromJsonBytes(
      Uint8List.fromList(utf8.encode('{"transition":"modal","opaque":false}')),
    );
    expect(cfg.transition, SkylineRouteTransitionStyle.modal);
    expect(cfg.opaque, isFalse);
  });

  testWidgets('Native scroll cancels host pointer once and suppresses spurious release tap', (
    WidgetTester tester,
  ) async {
    final pointerKinds = <int>[];
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 300),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 300, height: 1200),
      ],
      onPointerEvent: (int kind, int nodeId, Offset pos, int pointerId,
          {double scale = 1.0, int pointerCount = 1, bool doubleTap = false}) {
        pointerKinds.add(kind);
      },
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.scrollView),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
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
        cacheExtent: 100,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(width: 300, height: 300, child: SkylinePageSurface(controller: controller)),
      ),
    );
    await tester.pump();

    final sv = controller.registry[2]!;
    expect(sv.isRepaintBoundary, isTrue);

    final gesture = await tester.startGesture(const Offset(150, 220));
    await gesture.moveBy(const Offset(0, -30));
    await tester.pump(const Duration(milliseconds: 16));
    await gesture.moveBy(const Offset(0, -40));
    await tester.pump(const Duration(milliseconds: 16));
    await gesture.up();
    await tester.pumpAndSettle();

    expect(pointerKinds.where((k) => k == tinySkylineEvtPointerDown).length, 1);
    expect(pointerKinds.where((k) => k == tinySkylineEvtPointerCancel).length, 1);
    expect(pointerKinds.contains(tinySkylineEvtPointerUp), isFalse);
    expect(pointerKinds.contains(tinySkylineEvtTap), isFalse);

    controller.dispose();
  });

  testWidgets('Android clamps scroll-view at edges (no white overscroll) while keeping refresher', (
    WidgetTester tester,
  ) async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    try {
      final controller = SkylinePageController(
        calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
          SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
          const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 600),
          const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 300, height: 1400),
        ],
      );

      controller.applyOps(const <RenderOp>[
        CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
        CreateNodeOp(nodeId: 2, kind: RenderNodeKind.scrollView),
        CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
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
          cacheExtent: 100,
        ),
      ]);

      await tester.pumpWidget(
        Directionality(
          textDirection: TextDirection.ltr,
          child: SizedBox(width: 300, height: 600, child: SkylinePageSurface(controller: controller)),
        ),
      );
      await tester.pump();

      final sv = controller.registry[2]!;
      final gesture = await tester.startGesture(const Offset(150, 120));
      await gesture.moveBy(const Offset(0, 300));
      await tester.pump(const Duration(milliseconds: 16));
      expect(sv.scrollTop, 0.0);
      await gesture.up();
      await tester.pumpAndSettle();
      expect(sv.scrollTop, 0.0);

      controller.dispose();
    } finally {
      debugDefaultTargetPlatformOverride = null;
    }
  });

  test('SkylineGestureArbitrator caps velocity and clears samples on multi-touch handoff', () {
    final arena = SkylineGestureArbitrator();
    arena.begin(1, const Offset(100, 100), 0, canEdgeSwipeBack: false);
    arena.update(1, const Offset(100, 180), 8);
    arena.begin(2, const Offset(100, 700), 16, canEdgeSwipeBack: false);
    expect(arena.velocityPxPerSec, Offset.zero);

    // Lifting pointer 1 hands off to pointer 2 without producing a giant jump velocity.
    arena.endPointer(1, const Offset(100, 180), 24);
    expect(arena.velocityPxPerSec, Offset.zero);
    arena.update(2, const Offset(100, 704), 40);
    expect(arena.velocityPxPerSec.dy.abs(), lessThan(500.0));

    // Bounding rubber-band overscroll on tall iOS viewports stays <= 160 dp.
    double pos = 0.0;
    for (var i = 0; i < 40; i++) {
      pos = applyBouncingOverscrollDelta(
        current: pos,
        delta: -40.0,
        minExtent: 0.0,
        maxExtent: 1000.0,
        viewportExtent: 824.0,
      );
    }
    expect(pos.abs(), lessThanOrEqualTo(160.0));
  });

  testWidgets('SetPagePropsOp drives page scroll, reachBottom, disableScroll, and pullDownRefresh', (
    WidgetTester tester,
  ) async {
    final scrollEvents = <double>[];
    final reachBottomEvents = <double>[];
    final pullDownEvents = <double>[];
    final scrollDoneEvents = <double>[];

    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: 1400),
      ],
      onPageScrollChanged: scrollEvents.add,
      onPageReachBottom: (double top, double _) => reachBottomEvents.add(top),
      onPagePullDownRefresh: pullDownEvents.add,
      onPageScrollDone: scrollDoneEvents.add,
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      SetRootOp(nodeId: 1),
      SetPagePropsOp(
        backgroundColor: RgbaColor(232, 238, 245, 255),
        backgroundColorTop: RgbaColor(217, 231, 255, 255),
        backgroundColorBottom: RgbaColor(245, 233, 220, 255),
        backgroundTextStyle: 0,
        disableScroll: false,
        enablePullDownRefresh: true,
        pullDownRefreshing: false,
        onReachBottomDistance: 80,
        scrollToTop: 0,
        scrollToDurationMs: 0,
        scrollToSeq: 0,
        refreshSeq: 0,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(width: 300, height: 600, child: SkylinePageSurface(controller: controller)),
      ),
    );
    await tester.pump();

    // Pull down past threshold triggers onPagePullDownRefresh
    final pull = await tester.startGesture(const Offset(150, 100));
    await pull.moveBy(const Offset(0, 140));
    await tester.pump(const Duration(milliseconds: 16));
    await pull.up();
    await tester.pump(const Duration(milliseconds: 260));
    expect(pullDownEvents.length, 1);
    expect(controller.rootRenderBox.pageRefresherRefreshing, isTrue);

    // Stop refreshing + programmatic scrollTo near bottom triggers onReachBottom & onPageScrollDone
    controller.applyOps(const <RenderOp>[
      SetPagePropsOp(
        backgroundColor: RgbaColor(232, 238, 245, 255),
        backgroundColorTop: RgbaColor(217, 231, 255, 255),
        backgroundColorBottom: RgbaColor(245, 233, 220, 255),
        backgroundTextStyle: 0,
        disableScroll: false,
        enablePullDownRefresh: true,
        pullDownRefreshing: false,
        onReachBottomDistance: 80,
        scrollToTop: 760,
        scrollToDurationMs: 0,
        scrollToSeq: 1,
        refreshSeq: 1,
      ),
    ]);
    await tester.pumpAndSettle();
    expect(controller.rootRenderBox.pageScrollTop, closeTo(760.0, 1.0));
    expect(reachBottomEvents.length, 1);
    expect(scrollDoneEvents.length, 1);

    // Enabling disableScroll blocks further drag movement
    controller.applyOps(const <RenderOp>[
      SetPagePropsOp(
        backgroundColor: RgbaColor(232, 238, 245, 255),
        backgroundColorTop: RgbaColor(217, 231, 255, 255),
        backgroundColorBottom: RgbaColor(245, 233, 220, 255),
        backgroundTextStyle: 0,
        disableScroll: true,
        enablePullDownRefresh: false,
        pullDownRefreshing: false,
        onReachBottomDistance: 80,
        scrollToTop: 760,
        scrollToDurationMs: 0,
        scrollToSeq: 1,
        refreshSeq: 1,
      ),
    ]);
    await tester.pump();
    final drag = await tester.startGesture(const Offset(150, 300));
    await drag.moveBy(const Offset(0, 120));
    await tester.pump(const Duration(milliseconds: 16));
    await drag.up();
    await tester.pumpAndSettle();
    expect(controller.rootRenderBox.pageScrollTop, closeTo(760.0, 1.0));

    controller.dispose();
  });

  testWidgets(
      'Tap inside refreshing scroll-view subtracts refresherPullDistance and SetPagePropsOp(false) closes it',
      (WidgetTester tester) async {
    final tapPoints = <Offset>[];
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: availW, height: availH),
        SkylineLayoutRect(nodeId: 3, left: 20, top: 200, width: 120, height: 40),
      ],
      onPointerEvent: (
        int kind,
        int nodeId,
        Offset pos,
        int pointerId, {
        double scale = 1.0,
        int pointerCount = 1,
        bool doubleTap = false,
      }) {
        if (kind == tinySkylineEvtTap) {
          tapPoints.add(pos);
        }
      },
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.scrollView),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
      AppendChildOp(parent: 1, child: 2),
      AppendChildOp(parent: 2, child: 3),
      SetRootOp(nodeId: 1),
      SetScrollPropsOp(
        nodeId: 2,
        scrollX: false,
        scrollY: true,
        scrollWithAnimation: false,
        bounces: true,
        showScrollbar: false,
        pagingEnabled: false,
        scrollEnabled: true,
        refresherEnabled: true,
        refresherTriggered: false,
        refresherDefaultStyle: RefresherDefaultStyle.black,
        refresherThreshold: 55,
        refresherBackground: RgbaColor(255, 255, 255, 255),
        refresherSlotNodeId: 0,
        scrollLeft: 0,
        scrollTop: 0,
        programmaticScrollSeq: 0,
        refresherTriggeredSeq: 0,
        snapInterval: 0,
        cacheExtent: 0,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(width: 300, height: 600, child: SkylinePageSurface(controller: controller)),
      ),
    );
    await tester.pump();

    controller.applyOps(const <RenderOp>[
      SetScrollPropsOp(
        nodeId: 2,
        scrollX: false,
        scrollY: true,
        scrollWithAnimation: false,
        bounces: true,
        showScrollbar: false,
        pagingEnabled: false,
        scrollEnabled: true,
        refresherEnabled: true,
        refresherTriggered: true,
        refresherDefaultStyle: RefresherDefaultStyle.black,
        refresherThreshold: 55,
        refresherBackground: RgbaColor(255, 255, 255, 255),
        refresherSlotNodeId: 0,
        scrollLeft: 0,
        scrollTop: 0,
        programmaticScrollSeq: 0,
        refresherTriggeredSeq: 1,
        snapInterval: 0,
        cacheExtent: 0,
      ),
    ]);
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 350));
    await tester.pump(const Duration(milliseconds: 50));

    final sv = controller.rootRenderBox.lookupNode(2)!;
    expect(sv.refresherPullDistance, closeTo(55.0, 1.0));

    // Visually, node 3 (layout top=200..240) is shifted down by 55dp to 255..295.
    // Tapping visual y=275 must report layout-space y=220 to the engine.
    await tester.tapAt(const Offset(80, 275));
    await tester.pump(const Duration(milliseconds: 20));
    expect(tapPoints, isNotEmpty);
    expect(tapPoints.last.dy, closeTo(220.0, 1.5));

    // wx.stopPullDownRefresh() (SetPagePropsOp pullDownRefreshing=false) closes active scroll-view refresher.
    controller.applyOps(const <RenderOp>[
      SetPagePropsOp(
        backgroundColor: RgbaColor(255, 255, 255, 255),
        backgroundColorTop: RgbaColor(255, 255, 255, 255),
        backgroundColorBottom: RgbaColor(255, 255, 255, 255),
        backgroundTextStyle: 0,
        disableScroll: false,
        enablePullDownRefresh: true,
        pullDownRefreshing: false,
        onReachBottomDistance: 50,
        scrollToTop: 0,
        scrollToDurationMs: 0,
        scrollToSeq: 0,
        refreshSeq: 1,
      ),
    ]);
    await tester.pumpAndSettle();
    expect(sv.refresherPullDistance, closeTo(0.0, 0.5));

    controller.dispose();
  });
}
