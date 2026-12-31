import 'package:flutter/rendering.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:skyline_flutter/skyline_flutter.dart';

void main() {
  testWidgets('Persistent RenderSkylineBox paints CSS box, unified ui.Paragraph text, and SVG ::before', (
    WidgetTester tester,
  ) async {
    late SkylinePageController controller;
    var measuredWidth = 0.0;
    var measuredHeight = 0.0;

    controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) {
        final m = controller.measureText(3, availW - 40, null);
        measuredWidth = m.width;
        measuredHeight = m.height;
        return <SkylineLayoutRect>[
          SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
          SkylineLayoutRect(nodeId: 2, left: 16, top: 20, width: availW - 32, height: 48),
          const SkylineLayoutRect(nodeId: 4, left: 14, top: 15, width: 18, height: 18),
          SkylineLayoutRect(nodeId: 3, left: 38, top: 12, width: m.width, height: m.height),
        ];
      },
    );

    controller.applyOps(<RenderOp>[
      const CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      const CreateNodeOp(nodeId: 2, kind: RenderNodeKind.view),
      const CreateNodeOp(nodeId: 3, kind: RenderNodeKind.text),
      const CreateNodeOp(nodeId: 4, kind: RenderNodeKind.view),
      const AppendChildOp(parent: 1, child: 2),
      const AppendChildOp(parent: 2, child: 4),
      const AppendChildOp(parent: 2, child: 3),
      const SetRootOp(nodeId: 1),
      const SetBackgroundColorOp(nodeId: 2, color: RgbaColor(26, 173, 25, 255)),
      const SetBorderRadiusOp(nodeId: 2, radii: <double>[5, 5, 5, 5]),
      const SetBackgroundImageOp(nodeId: 4, url: 'data:image/svg+xml;utf8,<svg/>'),
      const SetTransformOp(nodeId: 4, matrix: <double>[0, 1, -1, 0, 18, 0]),
      const SetTextContentOp(
        nodeId: 3,
        text: 'Loading Skyline Button',
        fontSize: 18,
        lineHeight: 24,
        fontWeight: 500,
        fontStyle: TextFontStyle.normal,
        textAlign: TextAlignKind.center,
        ellipsis: false,
        nowrap: true,
        maxLines: 1,
        color: RgbaColor(255, 255, 255, 255),
        fontFamily: 'sans-serif',
      ),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(
            width: 375,
            height: 667,
            child: SkylinePageSurface(controller: controller),
          ),
        ),
      ),
    );
    await tester.pump();

    expect(measuredWidth, greaterThan(60));
    expect(measuredHeight, greaterThanOrEqualTo(18));
    expect(controller.registry.nodeCount, 4);
    expect(controller.registry[2]!.size, const Size(343, 48));

    // Fast-path opacity update does not recreate nodes.
    controller.applyOps(const <RenderOp>[SetOpacityOp(nodeId: 2, opacity: 0.6)]);
    await tester.pump();
    expect(controller.registry[2]!.opacity, closeTo(0.6, 1e-3));

    controller.dispose();
  });

  testWidgets('ScrollView handles vertical and horizontal drag and reports offsets', (
    WidgetTester tester,
  ) async {
    final reported = <({int id, double left, double top})>[];
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: 300, height: 150),
        const SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: 300, height: 400),
        const SkylineLayoutRect(nodeId: 4, left: 0, top: 180, width: 300, height: 100),
        const SkylineLayoutRect(nodeId: 5, left: 0, top: 0, width: 600, height: 100),
      ],
      onScrollChanged: (int id, double left, double top) {
        reported.add((id: id, left: left, top: top));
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
      AppendChildOp(parent: 1, child: 4),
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
        child: SizedBox(
          width: 375,
          height: 400,
          child: SkylinePageSurface(controller: controller),
        ),
      ),
    );
    await tester.pump();

    // Drag vertical scroll-view upward -> scrollTop increases.
    await tester.dragFrom(const Offset(100, 100), const Offset(0, -80));
    await tester.pump();
    expect(controller.registry[2]!.scrollTop, greaterThan(40));
    expect(reported.any((r) => r.id == 2 && r.top > 40), isTrue);

    // Drag horizontal scroll-view leftward -> scrollLeft increases.
    await tester.dragFrom(const Offset(200, 220), const Offset(-100, 0));
    await tester.pump();
    expect(controller.registry[4]!.scrollLeft, greaterThan(50));
    expect(reported.any((r) => r.id == 4 && r.left > 50), isTrue);

    controller.dispose();
  });

  testWidgets('MarkLayoutDirty relayouts children when root constraints are unchanged', (
    WidgetTester tester,
  ) async {
    late SkylinePageController controller;
    var expanded = false;
    controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        SkylineLayoutRect(nodeId: 2, left: 0, top: 0, width: availW, height: expanded ? 200 : 48),
        SkylineLayoutRect(
          nodeId: 3,
          left: 10,
          top: expanded ? 80 : 0,
          width: availW - 20,
          height: expanded ? 100 : 0,
        ),
      ],
    );
    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
      AppendChildOp(parent: 1, child: 2),
      AppendChildOp(parent: 2, child: 3),
      SetRootOp(nodeId: 1),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(
            width: 375,
            height: 667,
            child: SkylinePageSurface(controller: controller),
          ),
        ),
      ),
    );
    await tester.pump();

    final rootSize = controller.registry[1]!.size;
    expect(rootSize.width, 375);
    expect(controller.registry[2]!.size, const Size(375, 48));
    expect(controller.registry[3]!.size, const Size(355, 0));

    expanded = true;
    controller.applyOps(const <RenderOp>[MarkLayoutDirtyOp(nodeId: 1)]);
    await tester.pump();

    expect(controller.registry[1]!.size, rootSize);
    expect(controller.registry[2]!.size, const Size(375, 200));
    expect(controller.registry[3]!.size, const Size(355, 100));
    expect((controller.registry[3]!.parentData! as BoxParentData).offset, const Offset(10, 80));

    controller.dispose();
  });

  testWidgets('Tap on input mounts EditableText overlay and DomHighLighter shows badge', (
    WidgetTester tester,
  ) async {
    String? latestValue;
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        const SkylineLayoutRect(nodeId: 2, left: 20, top: 40, width: 240, height: 40),
      ],
      onInputChanged: (int nodeId, String val) => latestValue = val,
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.input),
      AppendChildOp(parent: 1, child: 2),
      SetRootOp(nodeId: 1),
      SetInputPropsOp(
        nodeId: 2,
        value: '',
        placeholder: 'Type here',
        multiline: false,
        password: false,
        disabled: false,
        focused: false,
        maxLength: 50,
        fontSize: 15,
        color: RgbaColor(17, 17, 17, 255),
      ),
      SetInspectorHighlightOp(nodeId: 2, visible: true),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: SizedBox(
          width: 375,
          height: 400,
          child: SkylinePageSurface(controller: controller),
        ),
      ),
    );
    await tester.pump();

    expect(find.text('#2  240×40'), findsOneWidget);

    await tester.tapAt(const Offset(100, 60));
    await tester.pump();
    expect(controller.focusedInputNodeId, 2);
    expect(find.byType(EditableText), findsOneWidget);

    await tester.enterText(find.byType(EditableText), 'Hello Skyline');
    await tester.pump();
    expect(latestValue, 'Hello Skyline');

    controller.dispose();
  });

  testWidgets('Disposing parent before child detaches cleanly and still triggers relayout', (
    WidgetTester tester,
  ) async {
    var collapsed = false;
    final controller = SkylinePageController(
      calculateLayout: (int rootId, double availW, double availH) => <SkylineLayoutRect>[
        SkylineLayoutRect(nodeId: 1, left: 0, top: 0, width: availW, height: availH),
        SkylineLayoutRect(nodeId: 2, left: 16, top: 16, width: availW - 32, height: collapsed ? 22 : 56),
        if (!collapsed) ...<SkylineLayoutRect>[
          SkylineLayoutRect(nodeId: 3, left: 0, top: 0, width: availW - 32, height: 56),
          SkylineLayoutRect(nodeId: 4, left: 0, top: 0, width: availW - 32, height: 56),
        ],
        SkylineLayoutRect(
          nodeId: 5,
          left: 16,
          top: collapsed ? 46 : 80,
          width: 120,
          height: 36,
        ),
      ],
    );

    controller.applyOps(const <RenderOp>[
      CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 2, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 3, kind: RenderNodeKind.view),
      CreateNodeOp(nodeId: 4, kind: RenderNodeKind.text),
      CreateNodeOp(nodeId: 5, kind: RenderNodeKind.view),
      AppendChildOp(parent: 1, child: 2),
      AppendChildOp(parent: 2, child: 3),
      AppendChildOp(parent: 3, child: 4),
      AppendChildOp(parent: 1, child: 5),
      SetRootOp(nodeId: 1),
    ]);

    await tester.pumpWidget(
      Directionality(
        textDirection: TextDirection.ltr,
        child: Center(
          child: SizedBox(
            width: 375,
            height: 400,
            child: SkylinePageSurface(controller: controller),
          ),
        ),
      ),
    );
    await tester.pump();

    expect(controller.registry[2]!.size, const Size(343, 56));
    expect((controller.registry[5]!.parentData! as BoxParentData).offset, const Offset(16, 80));

    // Deliberately dispose parent (3) before child (4) without an explicit RemoveChildOp(3, 4),
    // verifying node_registry does not throw "A disposed RenderObject was mutated" and still
    // delivers onLayoutDirty so sibling (5) moves up to match Rust layout.
    collapsed = true;
    controller.applyOps(const <RenderOp>[
      RemoveChildOp(parent: 2, child: 3),
      DisposeNodeOp(nodeId: 3),
      DisposeNodeOp(nodeId: 4),
      MarkLayoutDirtyOp(nodeId: 1),
    ]);
    await tester.pump();

    expect(controller.registry[3], isNull);
    expect(controller.registry[4], isNull);
    expect(controller.registry[2]!.size, const Size(343, 22));
    expect((controller.registry[5]!.parentData! as BoxParentData).offset, const Offset(16, 46));

    controller.dispose();
  });
}
