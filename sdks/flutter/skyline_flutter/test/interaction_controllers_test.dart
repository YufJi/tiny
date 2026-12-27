import 'dart:convert';
import 'dart:typed_data';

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
}
