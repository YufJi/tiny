import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:skyline_flutter/main.dart';

void main() {
  testWidgets('Skyline × Flutter PoC renders sliver list and handles taps', (
    WidgetTester tester,
  ) async {
    await tester.pumpWidget(const SkylineFlutterPocApp());
    await tester.pumpAndSettle();

    expect(find.text('Tiny Skyline × Flutter'), findsOneWidget);
    expect(find.textContaining('Sliver row 0'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Flutter interaction works'),
      500,
      scrollable: find.byType(Scrollable),
    );
    await tester.pumpAndSettle();
    expect(find.text('Taps: 0'), findsOneWidget);

    await tester.tap(find.text('Flutter interaction works'));
    await tester.pump();

    expect(find.text('Taps: 1'), findsOneWidget);
  });
}
