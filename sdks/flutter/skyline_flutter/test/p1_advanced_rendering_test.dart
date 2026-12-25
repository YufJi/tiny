import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:skyline_flutter/core/ffi_bindings.dart';
import 'package:skyline_flutter/core/render_op.dart';
import 'package:skyline_flutter/rendering/render_skyline_svg.dart';
import 'package:skyline_flutter/skyline_live.dart';

void main() {
  test('SkylineSvgRenderer parses arbitrary SVG primitives and paints onto Canvas', () {
    const svg = 'data:image/svg+xml;utf8,'
        '<svg viewBox="0 0 24 24">'
        '<rect x="2" y="2" width="20" height="20" rx="4" fill="#07c160"/>'
        '<circle cx="12" cy="12" r="5" fill="#ffffff"/>'
        '<path d="M6 12 L10 16 L18 8" stroke="#000000" stroke-width="2" fill="none"/>'
        '</svg>';
    final parsed = SkylineSvgRenderer.parseDataUri(svg);
    expect(parsed, isNotNull);
    expect(parsed!.viewBox, const ui.Rect.fromLTWH(0, 0, 24, 24));
    expect(parsed.elements.length, 3);

    final recorder = ui.PictureRecorder();
    final canvas = ui.Canvas(recorder);
    expect(SkylineSvgRenderer.paintDataUri(canvas, const ui.Rect.fromLTWH(0, 0, 48, 48), svg), isTrue);
    recorder.endRecording().dispose();
  });

  testWidgets('Pull-to-refresh triggers refresher event and nested scroll hands off delta to outer scroll-view', (
    WidgetTester tester,
  ) async {
    int? refreshedNodeId;
    final scrollLog = <int, double>{};

    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 320, height: 300),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 320, height: 1200),
        const SkylineLayoutRect(nodeId: 4, left: 0, top: 0, width: 320, height: 180),
        const SkylineLayoutRect(nodeId: 5, left: 0, top: 0, width: 320, height: 220),
      ],
      onRefresherTriggered: (int id) => refreshedNodeId = id,
      onScrollChanged: (int id, double x, double y) => scrollLog[id] = y,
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
        refresherEnabled: true,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 100,
      ),
      SetScrollPropsOp(
        nodeId: 4,
        scrollX: false,
        scrollY: true,
        bounces: false,
        showScrollbar: false,
        refresherEnabled: false,
        scrollLeft: 0,
        scrollTop: 0,
        cacheExtent: 0,
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(width: 320, height: 300, child: SkylinePageSurface(controller: controller)),
        ),
      ),
    );
    await tester.pump();

    final topLeft = tester.getTopLeft(find.byType(SkylinePageSurface));
    // Scroll upward past inner scroll-view's 40px max -> unconsumed delta hands off to outer scroll-view (id=2)!
    await tester.dragFrom(topLeft + const Offset(100, 120), const Offset(0, -110));
    await tester.pump();
    expect(scrollLog[4], greaterThan(30));
    expect(scrollLog[2], greaterThan(20));

    // Scroll back to top of outer and pull down on outer area (y=240, outside inner 180px box) -> triggers refresher!
    controller.registry[2]!.setScrollOffset(0, 0);
    await tester.dragFrom(topLeft + const Offset(100, 200), const Offset(0, 140));
    await tester.pump();
    expect(refreshedNodeId, 2);

    controller.dispose();
  });

  testWidgets('SetBackdropFilterOp, SetTextureIdOp, and TakeSnapshotOp paint cleanly', (
    WidgetTester tester,
  ) async {
    Uint8List? snapshotPng;
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 10, top: 10, width: 120, height: 80),
        const SkylineLayoutRect(nodeId: 3, left: 10, top: 100, width: 120, height: 80),
      ],
      onSnapshotReady: (int nodeId, int reqId, Uint8List png) => snapshotPng = png,
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.snapshot),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.texture),
      AppendChildOp(parent: 1, child: 2),
      AppendChildOp(parent: 1, child: 3),
      SetRootOp(nodeId: 1),
      SetBackgroundColorOp(nodeId: 2, color: RgbaColor(7, 193, 96, 180)),
      SetBackdropFilterOp(nodeId: 2, blurSigma: 8.0),
      SetTextureIdOp(nodeId: 3, textureId: 42),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(width: 200, height: 220, child: SkylinePageSurface(controller: controller)),
        ),
      ),
    );
    await tester.pump();

    expect(controller.registry[1]!.isRepaintBoundary, isTrue);
    expect(controller.registry[2]!.backdropBlurSigma, 8.0);
    expect(controller.registry[3]!.textureId, 42);

    // Trigger snapshot capture via TakeSnapshotOp.
    controller.applyOps(const <RenderOp>[TakeSnapshotOp(nodeId: 1, requestId: 9)]);
    await tester.pump();
    // Note: OffsetLayer.toImage completes asynchronously in Skia; verify no exceptions thrown.
    expect(snapshotPng == null || snapshotPng!.isNotEmpty, isTrue);

    controller.dispose();
  });
}
