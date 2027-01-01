import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:skyline_flutter/skyline_flutter.dart';

void main() {
  testWidgets(
    'Horizontal scroll-view supports rubber-band bounce on both edges and inertial fling',
    variant: TargetPlatformVariant.only(TargetPlatform.iOS),
    (WidgetTester tester) async {
    final lifecycleEvents = <int>[];
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        // Horizontal scroll-view: 300px wide, 600px content -> maxX = 300.
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 150),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 600, height: 150),
      ],
      onScrollLifecycleEvent: (int id, int kind, double l, double t, {double deltaX = 0, double deltaY = 0}) {
        if (id == 2) lifecycleEvents.add(kind);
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
        scrollX: true,
        scrollY: false,
        bounces: true,
        showScrollbar: true,
        refresherEnabled: false,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 250,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(width: 300, height: 200, child: SkylinePageSurface(controller: controller)),
      ),
    );
    await tester.pump();

    final sv = controller.registry[2]!;
    // 1. Pull right past leading edge (x=0): must overscroll negatively (rubber-band), then spring back to 0!
    final gesture1 = await tester.startGesture(const Offset(100, 75));
    await gesture1.moveBy(const Offset(100, 0));
    await tester.pump();
    expect(sv.scrollLeft, lessThan(-10.0), reason: 'leading horizontal bounce should overscroll < 0');
    expect(sv.scrollbarOpacity, 1.0);
    await gesture1.up();
    await tester.pumpAndSettle(const Duration(milliseconds: 800));
    expect(sv.scrollLeft, closeTo(0.0, 0.5), reason: 'leading horizontal bounce must spring back to 0');

    // 2. Scroll to trailing edge (maxX=300) and pull left past it: must overscroll > 300, then spring back to 300!
    sv.setScrollOffset(300.0, 0.0);
    final gesture2 = await tester.startGesture(const Offset(200, 75));
    await gesture2.moveBy(const Offset(-100, 0));
    await tester.pump();
    expect(sv.scrollLeft, greaterThan(310.0), reason: 'trailing horizontal bounce should overscroll > 300');
    await gesture2.up();
    await tester.pumpAndSettle(const Duration(milliseconds: 800));
    expect(sv.scrollLeft, closeTo(300.0, 0.5), reason: 'trailing horizontal bounce must spring back to 300');

    // 3. Fast horizontal fling from x=0 should continue scrolling via inertia after release!
    sv.setScrollOffset(0.0, 0.0);
    await tester.flingFrom(const Offset(250, 75), const Offset(-80, 0), 1200.0);
    final leftRightAfterUp = sv.scrollLeft;
    for (var i = 0; i < 10; i++) {
      await tester.pump(const Duration(milliseconds: 16));
    }
    expect(sv.scrollLeft, greaterThan(leftRightAfterUp + 10.0), reason: 'horizontal fling must have inertia');
    await tester.pumpAndSettle(const Duration(seconds: 2));

    expect(lifecycleEvents, containsAll(<int>[
      tinySkylineEvtDragStart,
      tinySkylineEvtDragging,
      tinySkylineEvtDragEnd,
      tinySkylineEvtScrollStart,
      tinySkylineEvtScrollEnd,
    ]));

    controller.dispose();
  });

  testWidgets('Nested horizontal scroll-view inside vertical page isolates axes cleanly', (
    WidgetTester tester,
  ) async {
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        // Outer vertical page scroll-view (300x300, content 900 tall)
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 300),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 300, height: 900),
        // Inner horizontal scroll-view (300x150, content 700 wide)
        const SkylineLayoutRect(nodeId: 4, left: 0, top: 20, width: 300, height: 150),
        const SkylineLayoutRect(nodeId: 5, left: 0, top: 0, width: 700, height: 150),
      ],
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
        showScrollbar: true,
        refresherEnabled: false,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 250,
      ),
      SetScrollPropsOp(
        nodeId: 4,
        scrollX: true,
        scrollY: false,
        bounces: true,
        showScrollbar: true,
        refresherEnabled: false,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 250,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(width: 300, height: 300, child: SkylinePageSurface(controller: controller)),
      ),
    );
    await tester.pump();

    final outerY = controller.registry[2]!;
    final innerX = controller.registry[4]!;

    // Horizontal drag with slight vertical jitter on innerX -> ONLY innerX moves, outerY stays 0!
    await tester.dragFrom(const Offset(220, 80), const Offset(-100, -18));
    await tester.pumpAndSettle(const Duration(milliseconds: 800));
    expect(innerX.scrollLeft, greaterThan(50.0));
    expect(outerY.scrollTop, closeTo(0.0, 0.5), reason: 'horizontal drag must not leak to outer vertical scroll-view');

    // Vertical drag starting on top of innerX -> outerY scrolls cleanly!
    await tester.dragFrom(const Offset(150, 80), const Offset(0, -120));
    await tester.pumpAndSettle(const Duration(milliseconds: 800));
    expect(outerY.scrollTop, greaterThan(60.0), reason: 'vertical drag on scroll-x must scroll outer scroll-y');

    controller.dispose();
  });

  testWidgets('Pull-to-refresh full lifecycle: abort below threshold, refresh above, restore via refresher-triggered=false, custom slot excluded from content height', (
    WidgetTester tester,
  ) async {
    final refresherEvents = <({int kind, double dy})>[];
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 300),
        // Custom refresher slot (nodeId: 10)
        const SkylineLayoutRect(nodeId: 10, left: 0, top: 0, width: 300, height: 80),
        // Normal content child (nodeId: 3)
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 300, height: 600),
      ],
      onRefresherEvent: (int id, int kind, double dy) {
        if (id == 2) refresherEvents.add((kind: kind, dy: dy));
      },
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.scrollView),
      CreateNodeOp(nodeId: 10, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
      AppendChildOp(parent: 1, child: 2),
      AppendChildOp(parent: 2, child: 10),
      AppendChildOp(parent: 2, child: 3),
      SetRootOp(nodeId: 1),
      SetBackgroundColorOp(nodeId: 10, color: RgbaColor(236, 189, 240, 255)),
      SetScrollPropsOp(
        nodeId: 2,
        scrollX: false,
        scrollY: true,
        bounces: true,
        showScrollbar: true,
        refresherEnabled: true,
        refresherTriggered: false,
        refresherDefaultStyle: RefresherDefaultStyle.none,
        refresherBackground: RgbaColor(144, 238, 144, 255),
        refresherThreshold: 80.0,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 250,
        refresherTriggeredSeq: 1,
        refresherSlotNodeId: 10,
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
    expect(sv.computeScrollContentSize().height, closeTo(600.0, 0.5));

    // 1. Short pull (< 80px threshold) -> emits refresherpulling + refresherabort, settles back to 0!
    final gAbort = await tester.startGesture(const Offset(150, 80));
    await gAbort.moveBy(const Offset(0, 60));
    await tester.pump();
    expect(sv.refresherPullDistance, greaterThan(10.0));
    expect(sv.refresherPullDistance, lessThan(80.0));
    expect(sv.refresherState, SkylineRefresherState.pulling);
    await gAbort.up();
    await tester.pumpAndSettle(const Duration(milliseconds: 500));
    expect(sv.refresherState, SkylineRefresherState.idle);
    expect(sv.refresherPullDistance, closeTo(0.0, 0.5));
    expect(refresherEvents.any((e) => e.kind == tinySkylineEvtRefresherPulling), isTrue);
    expect(refresherEvents.any((e) => e.kind == tinySkylineEvtRefresherAbort), isTrue);

    // 2. Deep pull (>= 80px threshold) -> enters refreshing, holds at 80px, emits refresherrefresh!
    refresherEvents.clear();
    final gRefresh = await tester.startGesture(const Offset(150, 40));
    for (var i = 0; i < 6; i++) {
      await gRefresh.moveBy(const Offset(0, 45));
      await tester.pump(const Duration(milliseconds: 16));
    }
    expect(sv.refresherState, SkylineRefresherState.reached);
    expect(sv.refresherPullDistance, greaterThanOrEqualTo(80.0));
    await gRefresh.up();
    // Advance settle animation (250ms) frame-by-frame without infinite pumpAndSettle
    // (the 3-dot blink ticker runs continuously while in refreshing state).
    for (var i = 0; i < 20; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(sv.refresherState, SkylineRefresherState.refreshing);
    expect(sv.refresherPullDistance, closeTo(80.0, 1.0));
    expect(refresherEvents.any((e) => e.kind == tinySkylineEvtRefresherRefresh), isTrue);

    // 3. Page calls setData({ triggered: false }) -> refresherTriggeredSeq increments -> restores to 0!
    controller.applyOps(const <RenderOp>[
      SetScrollPropsOp(
        nodeId: 2,
        scrollX: false,
        scrollY: true,
        bounces: true,
        showScrollbar: true,
        refresherEnabled: true,
        refresherTriggered: false,
        refresherDefaultStyle: RefresherDefaultStyle.none,
        refresherBackground: RgbaColor(144, 238, 144, 255),
        refresherThreshold: 80.0,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 250,
        refresherTriggeredSeq: 2,
        refresherSlotNodeId: 10,
      ),
    ]);
    await tester.pumpAndSettle(const Duration(milliseconds: 500));
    expect(sv.refresherState, SkylineRefresherState.idle);
    expect(sv.refresherPullDistance, closeTo(0.0, 0.5));
    expect(refresherEvents.any((e) => e.kind == tinySkylineEvtRefresherRestore), isTrue);

    controller.dispose();
  });

  testWidgets('paging-enabled snaps horizontal scroll-view to page boundaries', (
    WidgetTester tester,
  ) async {
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 150),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 900, height: 150),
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
        scrollX: true,
        scrollY: false,
        bounces: true,
        showScrollbar: false,
        refresherEnabled: false,
        pagingEnabled: true,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 0,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(width: 300, height: 150, child: SkylinePageSurface(controller: controller)),
      ),
    );
    await tester.pump();

    // Drag 180px left (> half of 300px viewport) -> snaps cleanly to page 1 (scrollLeft == 300)!
    await tester.dragFrom(const Offset(250, 75), const Offset(-180, 0));
    await tester.pumpAndSettle(const Duration(seconds: 1));
    expect(controller.registry[2]!.scrollLeft, closeTo(300.0, 1.0));

    controller.dispose();
  });

  testWidgets('Default white refresher caps threshold and resting height to WeChat 55px even when refresher-threshold is 100', (
    WidgetTester tester,
  ) async {
    final refresherEvents = <int>[];
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 400),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 300, height: 450),
      ],
      onRefresherEvent: (int id, int kind, double dy) {
        if (id == 2) refresherEvents.add(kind);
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
        refresherEnabled: true,
        refresherTriggered: false,
        refresherDefaultStyle: RefresherDefaultStyle.white,
        refresherBackground: RgbaColor(144, 238, 144, 255),
        refresherThreshold: 100.0,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 250,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(width: 300, height: 400, child: SkylinePageSurface(controller: controller)),
      ),
    );
    await tester.pump();

    final sv = controller.registry[2]!;
    final g = await tester.startGesture(const Offset(150, 60));
    for (var i = 0; i < 4; i++) {
      await g.moveBy(const Offset(0, 45));
      await tester.pump(const Duration(milliseconds: 16));
    }
    expect(sv.refresherState, SkylineRefresherState.reached);
    expect(sv.refresherPullDistance, lessThanOrEqualTo(105.0));
    await g.up();
    for (var i = 0; i < 20; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(sv.refresherState, SkylineRefresherState.refreshing);
    expect(sv.refresherPullDistance, closeTo(55.0, 1.0), reason: 'default refresher must settle at WeChat 55px');
    expect(refresherEvents, contains(tinySkylineEvtRefresherRefresh));

    controller.dispose();
  });

  testWidgets('Concurrent programmatic scrollWithAnimation animates all sibling picker-view columns without spurious scroll events', (
    WidgetTester tester,
  ) async {
    final scrollEvents = <String>[];
    final lifecycleEvents = <int>[];

    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 80, height: 220),
        const SkylineLayoutRect(nodeId: 12, left: 0, top: 0, width: 80, height: 396),
        const SkylineLayoutRect(nodeId: 3, left: 80, top: 0, width: 80, height: 220),
        const SkylineLayoutRect(nodeId: 13, left: 0, top: 0, width: 80, height: 704),
        const SkylineLayoutRect(nodeId: 4, left: 160, top: 0, width: 80, height: 220),
        const SkylineLayoutRect(nodeId: 14, left: 0, top: 0, width: 80, height: 484),
        const SkylineLayoutRect(nodeId: 5, left: 240, top: 0, width: 80, height: 220),
        const SkylineLayoutRect(nodeId: 15, left: 0, top: 0, width: 80, height: 264),
      ],
      onScrollChanged: (int nodeId, double l, double t) {
        scrollEvents.add('$nodeId:$t');
      },
      onScrollLifecycleEvent: (int id, int kind, double l, double t, {double deltaX = 0, double deltaY = 0}) {
        lifecycleEvents.add(kind);
      },
    );

    SetScrollPropsOp colScrollOp(int nodeId, double top, int seq, {bool anim = false}) => SetScrollPropsOp(
      nodeId: nodeId,
      scrollX: false,
      scrollY: true,
      bounces: true,
      showScrollbar: false,
      refresherEnabled: false,
      scrollWithAnimation: anim,
      scrollLeft: 0,
      scrollTop: top,
      cacheExtent: 0,
      programmaticScrollSeq: seq,
      snapInterval: 44.0,
    );

    controller.applyOps(<RenderOp>[
      const CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      for (final id in <int>[2, 3, 4, 5]) ...<RenderOp>[
        CreateNodeOp(nodeId: id, kind: RenderNodeKind.scrollView),
        CreateNodeOp(nodeId: id + 10, kind: RenderNodeKind.view),
        AppendChildOp(parent: 1, child: id),
        AppendChildOp(parent: id, child: id + 10),
      ],
      const SetRootOp(nodeId: 1),
      colScrollOp(2, 88.0, 0),
      colScrollOp(3, 0.0, 0),
      colScrollOp(4, 0.0, 0),
      colScrollOp(5, 0.0, 0),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(width: 320, height: 220, child: SkylinePageSurface(controller: controller)),
      ),
    );
    await tester.pump();

    // Jump all 4 columns in a single RenderOp batch (like tapping "跳至 2027-06-15 夜晚").
    controller.applyOps(<RenderOp>[
      colScrollOp(2, 132.0, 1, anim: true),
      colScrollOp(3, 220.0, 1, anim: true),
      colScrollOp(4, 132.0, 1, anim: true),
      colScrollOp(5, 44.0, 1, anim: true),
    ]);

    for (var i = 0; i < 20; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }

    expect(controller.registry[2]!.scrollTop, closeTo(132.0, 0.5));
    expect(controller.registry[3]!.scrollTop, closeTo(220.0, 0.5));
    expect(controller.registry[4]!.scrollTop, closeTo(132.0, 0.5));
    expect(controller.registry[5]!.scrollTop, closeTo(44.0, 0.5));
    expect(scrollEvents, isEmpty, reason: 'programmatic jump must not echo intermediate scroll events');
    expect(lifecycleEvents, isEmpty, reason: 'programmatic jump must not emit scrollstart/scrollend');

    // Reset all 4 columns back to default [2, 0, 0, 0] in one batch.
    controller.applyOps(<RenderOp>[
      colScrollOp(2, 88.0, 2, anim: true),
      colScrollOp(3, 0.0, 2, anim: true),
      colScrollOp(4, 0.0, 2, anim: true),
      colScrollOp(5, 0.0, 2, anim: true),
    ]);
    for (var i = 0; i < 20; i++) {
      await tester.pump(const Duration(milliseconds: 20));
    }
    expect(controller.registry[2]!.scrollTop, closeTo(88.0, 0.5));
    expect(controller.registry[3]!.scrollTop, closeTo(0.0, 0.5));
    expect(controller.registry[4]!.scrollTop, closeTo(0.0, 0.5));
    expect(controller.registry[5]!.scrollTop, closeTo(0.0, 0.5));
    expect(scrollEvents, isEmpty);

    controller.dispose();
  });

  testWidgets(
    'Nested scroll-view unwraps tall flow wrappers for offscreen culling, per-card RepaintBoundary isolation, and same-height text layout skip',
    (WidgetTester tester) async {
      int layoutCalls = 0;
      late SkylinePageController controller;
      // Tree mirrors pages/skyline/page-features:
      // 1(page) -> 2(scroll-view 320x300) -> 3(shell-body 320x2400) -> 4(case-frame 320x2400)
      //   -> cards 10..29 (20 cards x 120px = 2400px), with dynamic text node 100 inside card 10.
      controller = SkylinePageController(
        calculateLayout: (int rootId, double availW, double availH) {
          layoutCalls += 1;
          controller.measureText(100, 160.0, null);
          return <SkylineLayoutRect>[
            SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
            const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 320, height: 300),
            const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 320, height: 2400),
            const SkylineLayoutRect(nodeId: 4, left: 0, top: 0, width: 320, height: 2400),
            for (int i = 0; i < 20; i++)
              SkylineLayoutRect(nodeId: 10 + i, left: 0, top: i * 120.0, width: 320, height: 110),
            const SkylineLayoutRect(nodeId: 100, left: 12, top: 12, width: 160, height: 20),
          ];
        },
      );

      SetTextContentOp textOp(String text) => SetTextContentOp(
            nodeId: 100,
            text: text,
            color: const RgbaColor(17, 24, 39, 255),
            fontSize: 14.0,
            fontWeight: 600,
            fontStyle: TextFontStyle.normal,
            lineHeight: 20.0,
            textAlign: TextAlignKind.left,
            nowrap: false,
            ellipsis: false,
            maxLines: 0,
            fontFamily: '',
          );

      controller.applyOps(<RenderOp>[
        const CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
        const CreateNodeOp(nodeId: 2, kind: RenderNodeKind.scrollView),
        const CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
        const CreateNodeOp(nodeId: 4, kind: RenderNodeKind.view),
        for (int i = 0; i < 20; i++) CreateNodeOp(nodeId: 10 + i, kind: RenderNodeKind.view),
        const CreateNodeOp(nodeId: 100, kind: RenderNodeKind.text),
        const AppendChildOp(parent: 1, child: 2),
        const AppendChildOp(parent: 2, child: 3),
        const AppendChildOp(parent: 3, child: 4),
        for (int i = 0; i < 20; i++) AppendChildOp(parent: 4, child: 10 + i),
        const AppendChildOp(parent: 10, child: 100),
        const SetRootOp(nodeId: 1),
        const SetScrollPropsOp(
          nodeId: 2,
          scrollX: false,
          scrollY: true,
          bounces: true,
          showScrollbar: true,
          refresherEnabled: false,
          scrollLeft: 0,
          scrollTop: 0,
          cacheExtent: 250,
        ),
        textOp('0 px'),
      ]);

      await tester.pumpWidget(
        Directionality(
          textDirection: TextDirection.ltr,
          child: SizedBox(width: 320, height: 300, child: SkylinePageSurface(controller: controller)),
        ),
      );
      await tester.pump();

      final sv = controller.registry[2]!;
      final shellBody = controller.registry[3]!;
      final caseFrame = controller.registry[4]!;
      final card0 = controller.registry[10]!;
      final card1 = controller.registry[11]!;
      final offscreenCard15 = controller.registry[25]!;

      // Tall wrappers transparently propagate viewport culling instead of becoming one giant layer.
      expect(shellBody.scrollLayerRole, SkylineScrollLayerRole.flowWrapper);
      expect(caseFrame.scrollLayerRole, SkylineScrollLayerRole.flowWrapper);
      expect(shellBody.isRepaintBoundary, isFalse);
      // Each individual card is its own GPU RepaintBoundary!
      expect(card0.scrollLayerRole, SkylineScrollLayerRole.itemBoundary);
      expect(card0.isRepaintBoundary, isTrue);
      expect(card1.isRepaintBoundary, isTrue);
      // Offscreen card #15 (top=1800px) must be culled and NEVER painted at scrollTop=0!
      expect(card0.debugPaintCount, 1);
      expect(card1.debugPaintCount, 1);
      expect(offscreenCard15.debugPaintCount, 0,
          reason: 'offscreen cards inside nested scroll wrappers must be viewport-culled');

      // 1. Pure scrolling must reuse cached GPU OffsetLayers (ZERO repaints on visible cards!).
      for (int step = 1; step <= 5; step++) {
        sv.setScrollOffset(0.0, step * 10.0);
        await tester.pump();
      }
      expect(card0.debugPaintCount, 1,
          reason: 'pure GPU scroll translation must not repaint cached visible card0');
      expect(card1.debugPaintCount, 1,
          reason: 'pure GPU scroll translation must not repaint cached visible card1');

      // 2. Mutating card1 background color must ONLY repaint card1, NEVER sibling card0!
      controller.applyOps(const <RenderOp>[
        SetBackgroundColorOp(nodeId: 11, color: RgbaColor(219, 234, 254, 255)),
      ]);
      await tester.pump();
      expect(card1.debugPaintCount, 2, reason: 'mutated card1 must repaint');
      expect(card0.debugPaintCount, 1, reason: 'untouched sibling card0 must NOT repaint');

      // 3. Same-height dynamic text update inside card0 skips full Rust relayout and isolates paint to card0!
      final int initialLayouts = layoutCalls;
      controller.applyOps(<RenderOp>[textOp('128 px')]);
      await tester.pump();
      expect(layoutCalls, equals(initialLayouts),
          reason: 'same-height constrained dynamic text update must skip full Rust relayout');
      expect(card0.debugPaintCount, 2);
      expect(card1.debugPaintCount, 2, reason: 'card0 text mutation must NOT repaint sibling card1');

      // 4. Multi-line overflow update MUST still trigger full layout!
      controller.applyOps(<RenderOp>[
        textOp('A much longer multi-line string that exceeds 160px width and wraps to line 2'),
      ]);
      await tester.pump();
      expect(layoutCalls, greaterThan(initialLayouts),
          reason: 'height-changing text update must trigger layout');

      // 5. Scrolling down to y=1750 brings card15 into view and paints it on demand!
      sv.setScrollOffset(0.0, 1750.0);
      await tester.pump();
      expect(offscreenCard15.debugPaintCount, 1,
          reason: 'card15 must paint once scrolled into viewport');

      controller.dispose();
    },
  );
}
