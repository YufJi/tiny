import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:skyline_flutter/skyline_display_list_painter.dart';
import 'package:skyline_flutter/skyline_live.dart';

void main() {
  testWidgets('Skyline DisplayList assets load and paint', (
    WidgetTester tester,
  ) async {
    late SkylineDisplayList list;
    late Map<String, ui.Image> images;
    await tester.runAsync(() async {
      list = await loadSkylineDisplayList();
      images = await loadSkylineDisplayListImages(list);
    });
    expect(list.commands.length, greaterThan(100));
    expect(images.length, 10);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SizedBox(
            width: list.width,
            height: list.height,
            child: CustomPaint(
              painter: SkylineDisplayListPainter(list: list, images: images),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
  });
  testWidgets('Skyline SliverList scrolls and reports offsets', (
    WidgetTester tester,
  ) async {
    final view = SkylineScrollViewScene.fromJson(<String, dynamic>{
      'id': 'sv',
      'x': 0,
      'y': 0,
      'width': 200,
      'height': 100,
      'scrollLeft': 0,
      'scrollTop': 0,
      'contentWidth': 200,
      'contentHeight': 400,
      'children': List<Map<String, dynamic>>.generate(4, (index) {
        return <String, dynamic>{
          'id': 'item$index',
          'x': 0,
          'y': index * 100.0,
          'width': 200,
          'height': 100,
          'commands': <Map<String, dynamic>>[
            <String, dynamic>{
              'op': 'drawRect',
              'x': 0,
              'y': index * 100.0,
              'width': 200,
              'height': 100,
              'radii': <double>[0, 0, 0, 0],
              'fill': <String, dynamic>{
                'type': 'solid',
                'color': <int>[230, 240, 255, 255],
              },
            },
          ],
        };
      }),
    });
    final reported = <double>[];
    final tapped = <Offset>[];
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: SizedBox(
              width: 200,
              height: 100,
              child: SkylineFlutterSliverView(
                view: view,
                images: const <String, ui.Image>{},
                onScrollTo: (id, left, top) {
                  if (top != null) reported.add(top);
                },
                onTapAt: (position) {},
                onPointer: (phase, id, position) {
                  if (phase == 'Down') tapped.add(position);
                },
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.byType(SliverList), findsOneWidget);

    await tester.tap(find.byType(CustomScrollView));
    await tester.pump();
    expect(tapped, isNotEmpty);

    await tester.drag(find.byType(CustomScrollView), const Offset(0, -80));
    await tester.pumpAndSettle();
    expect(reported, isNotEmpty);
    expect(reported.last, greaterThan(0));
  });

  testWidgets('Skyline horizontal SliverView scrolls on x', (tester) async {
    final view = SkylineScrollViewScene.fromJson(<String, dynamic>{
      'id': 'hsv',
      'x': 0,
      'y': 0,
      'width': 200,
      'height': 100,
      'scrollLeft': 0,
      'scrollTop': 0,
      'scrollX': true,
      'scrollY': false,
      'contentWidth': 400,
      'contentHeight': 100,
      'children': List<Map<String, dynamic>>.generate(4, (index) {
        return <String, dynamic>{
          'id': 'hitem$index',
          'x': index * 100.0,
          'y': 0,
          'width': 100,
          'height': 100,
          'commands': <Map<String, dynamic>>[],
          'scrollViews': <Map<String, dynamic>>[],
        };
      }),
    });
    final reportedLeft = <double>[];
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: SizedBox(
              width: 200,
              height: 100,
              child: SkylineFlutterSliverView(
                view: view,
                images: const <String, ui.Image>{},
                onScrollTo: (id, left, top) {
                  if (left != null) reportedLeft.add(left);
                },
                onTapAt: (position) {},
                onPointer: (phase, id, position) {},
              ),
            ),
          ),
        ),
      ),
    );
    await tester.pump();
    final scrollView = tester.widget<CustomScrollView>(
      find.byType(CustomScrollView),
    );
    expect(scrollView.scrollDirection, Axis.horizontal);

    await tester.drag(find.byType(CustomScrollView), const Offset(-80, 0));
    await tester.pumpAndSettle();
    expect(reportedLeft, isNotEmpty);
    expect(reportedLeft.last, greaterThan(0));
  });
}
