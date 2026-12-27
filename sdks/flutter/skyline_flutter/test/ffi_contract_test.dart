import 'dart:convert';
import 'dart:ffi' as ffi;
import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter_test/flutter_test.dart';
import 'package:skyline_flutter/core/ffi_bindings.dart';
import 'package:skyline_flutter/core/render_op.dart';

String? _resolveDylibPath() {
  final envPath = Platform.environment['TINY_SKYLINE_FFI_LIB'];
  if (envPath != null && File(envPath).existsSync()) return envPath;
  return null;
}

TinySkylineFfi? _tryOpenMatchingDylib() {
  final dylibPath = _resolveDylibPath();
  if (dylibPath == null) return null;
  try {
    return TinySkylineFfi.openPath(dylibPath);
  } on ArgumentError catch (e) {
    if (e.message.toString().contains('incompatible architecture')) {
      return null;
    }
    rethrow;
  }
}

void main() {
  test('RenderOp v1 binary codec round-trips all core ops and rejects corrupt streams', () {
    final enc = RenderOpEncoder()
      ..add(const CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view))
      ..add(const CreateNodeOp(nodeId: 2, kind: RenderNodeKind.text))
      ..add(const SetRootOp(nodeId: 1))
      ..add(const AppendChildOp(parent: 1, child: 2))
      ..add(const SetBackgroundColorOp(nodeId: 1, color: RgbaColor(7, 193, 96, 255)))
      ..add(const SetBorderRadiusOp(nodeId: 1, radii: <double>[8, 8, 4, 4]))
      ..add(const SetOpacityOp(nodeId: 1, opacity: 0.75))
      ..add(const SetTransformOp(nodeId: 1, matrix: <double>[1, 0, 0, 1, 10, -5]))
      ..add(const SetBackgroundImageOp(nodeId: 1, url: 'data:image/svg+xml;utf8,<svg/>'))
      ..add(
        const SetTextContentOp(
          nodeId: 2,
          text: '微信 Skyline 按钮',
          fontSize: 16,
          lineHeight: 22,
          fontWeight: 700,
          fontStyle: TextFontStyle.normal,
          textAlign: TextAlignKind.center,
          ellipsis: true,
          nowrap: false,
          maxLines: 2,
          color: RgbaColor(255, 255, 255, 255),
          fontFamily: 'PingFang SC',
        ),
      )
      ..add(
        const SetRichTextContentOp(
          nodeId: 5,
          runs: <RichTextRunOp>[
            RichTextRunOp(
              text: 'Hello ',
              color: RgbaColor(0, 0, 0, 255),
              fontSize: 16,
              fontWeight: 400,
              fontStyle: TextFontStyle.normal,
              fontFamily: 'sans-serif',
            ),
            RichTextRunOp(
              text: 'Skyline',
              color: RgbaColor(7, 193, 96, 255),
              fontSize: 16,
              fontWeight: 700,
              fontStyle: TextFontStyle.italic,
              fontFamily: 'sans-serif',
            ),
          ],
          lineHeight: 22,
          textAlign: TextAlignKind.left,
          ellipsis: false,
          nowrap: false,
          maxLines: 2,
        ),
      )
      ..add(
        const SetScrollPropsOp(
          nodeId: 3,
          scrollX: false,
          scrollY: true,
          bounces: true,
          showScrollbar: false,
          refresherEnabled: true,
          scrollLeft: 0,
          scrollTop: 48,
          cacheExtent: 250,
          snapInterval: 40,
        ),
      )
      ..add(
        const SetSwiperPropsOp(
          nodeId: 6,
          current: 1,
          vertical: false,
          circular: true,
          autoplay: true,
          intervalMs: 3000,
          indicatorDots: true,
          durationMs: 400,
          indicatorColor: RgbaColor(255, 255, 255, 115),
          indicatorActiveColor: RgbaColor(255, 255, 255, 255),
          previousMargin: 12,
          nextMargin: 16,
          displayMultipleItems: 1,
          currentSeq: 3,
        ),
      )
      ..add(const SetInspectorHighlightOp(nodeId: 2, visible: true))
      ..add(const TakeSnapshotOp(nodeId: 1, requestId: 9001))
      ..add(const SetTextureIdOp(nodeId: 4, textureId: 77))
      ..add(const DisposeNodeOp(nodeId: 4));

    final bytes = enc.toBytes();
    final ops = RenderOpDecoder.decodeAll(bytes);
    expect(ops.length, 17);
    expect((ops[8] as SetBackgroundImageOp).url, startsWith('data:image/svg+xml'));
    final textOp = ops[9] as SetTextContentOp;
    expect(textOp.text, '微信 Skyline 按钮');
    final richOp = ops[10] as SetRichTextContentOp;
    expect(richOp.runs.length, 2);
    expect(richOp.runs[1].fontWeight, 700);
    final scrollOp = ops[11] as SetScrollPropsOp;
    expect(scrollOp.snapInterval, closeTo(40.0, 0.01));
    final swiperOp = ops[12] as SetSwiperPropsOp;
    expect(swiperOp.durationMs, 400);
    expect(swiperOp.indicatorActiveColor, const RgbaColor(255, 255, 255, 255));
    expect(swiperOp.previousMargin, closeTo(12.0, 0.01));
    expect(swiperOp.nextMargin, closeTo(16.0, 0.01));
    expect(swiperOp.currentSeq, 3);
    expect((ops[14] as TakeSnapshotOp).requestId, 9001);
    expect((ops[15] as SetTextureIdOp).textureId, 77);

    expect(
      () => RenderOpDecoder.decodeAll(Uint8List.fromList(<int>[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])),
      throwsA(isA<RenderOpFormatException>()),
    );
    expect(
      () => RenderOpDecoder.decodeAll(bytes.sublist(0, bytes.length - 1)),
      throwsA(isA<RenderOpFormatException>()),
    );
  });

  test('RenderOp v1 wire bytes match Rust RenderOpEncoder golden fixture byte-for-byte', () {
    final enc = RenderOpEncoder()
      ..add(const CreateNodeOp(nodeId: 1, kind: RenderNodeKind.view))
      ..add(const SetBackgroundColorOp(nodeId: 1, color: RgbaColor(7, 193, 96, 255)))
      ..add(const SetOpacityOp(nodeId: 1, opacity: 0.5))
      ..add(const SetRootOp(nodeId: 1));
    final expected = Uint8List.fromList(<int>[
      0x54, 0x53, 0x52, 0x4F, 0x01, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00,
      0x01, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x24, 0x01, 0x00, 0x00, 0x00, 0x07, 0xC1, 0x60, 0xFF,
      0x22, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x3F,
      0x03, 0x01, 0x00, 0x00, 0x00,
    ]);
    expect(enc.toBytes(), expected);
  });

  testWidgets('Live dart:ffi roundtrip with real Rust SkylinePage + ui.ParagraphBuilder', (
    WidgetTester tester,
  ) async {
    final ffiHost = _tryOpenMatchingDylib();
    if (ffiHost == null) {
      markTestSkipped(
        'No libtiny_skyline_ffi matching Dart VM ABI (${ffi.Abi.current()}). '
        'Build with `cargo build --manifest-path native/Cargo.toml -p tiny-skyline-ffi --target <triple>` '
        'or set TINY_SKYLINE_FFI_LIB.',
      );
      return;
    }
    expect(ffiHost.abiVersion(), tinySkylineFfiAbiVersion);

    final windowId = ffiHost.createWindow(width: 375, height: 812, dpr: 2);
    expect(windowId, greaterThan(0));

    var scheduleCount = 0;
    var measureCount = 0;
    final nodeTexts = <int, String>{};

    final table = ffiHost.registerDartTable(
      windowId,
      SkylineDartCallbacks(
        onScheduleFrame: (int winId) {
          if (winId == windowId) scheduleCount += 1;
        },
        onApplyRenderOps: (int winId, int pageId, List<RenderOp> ops) {
          for (final op in ops) {
            if (op is SetTextContentOp) {
              nodeTexts[op.nodeId] = op.text;
            }
          }
        },
        onMeasureText: (int winId, int pageId, int nodeId, double? maxWidth, double? maxHeight) {
          measureCount += 1;
          final text = nodeTexts[nodeId] ?? '';
          final builder = ui.ParagraphBuilder(
            ui.ParagraphStyle(fontSize: 16, height: 1.5),
          )..addText(text);
          final paragraph = builder.build();
          paragraph.layout(ui.ParagraphConstraints(width: maxWidth ?? double.infinity));
          final width = paragraph.maxIntrinsicWidth.clamp(0.0, maxWidth ?? double.infinity);
          final height = paragraph.height;
          final baseline = paragraph.alphabeticBaseline;
          paragraph.dispose();
          return SkylineTextMeasureMetrics(width: width, height: height, baseline: baseline);
        },
      ),
    );

    try {
      expect(ffiHost.createPage(windowId: windowId, pageId: 1, width: 375, height: 812, dpr: 2), tinySkylineOk);

      final bincode = ffiHost.compileCssBincode(
        'pages/index/index.wxss',
        '.card { width: 200rpx; padding: 10px; background-color: #07c160; }',
      );
      expect(
        ffiHost.appendBincodeStylesheet(
          windowId: windowId,
          pageId: 1,
          path: 'pages/index/index.wxss',
          bincode: bincode,
          scopeId: 1,
        ),
        tinySkylineOk,
      );

      final opsJson = jsonEncode(<Map<String, Object?>>[
        <String, Object?>{'op': 'createElement', 'id': 'root', 'tag': 'page', 'stylingName': 'page'},
        <String, Object?>{'op': 'setStyleScope', 'id': 'root', 'styleScope': 1},
        <String, Object?>{'op': 'setRoot', 'id': 'root'},
        <String, Object?>{'op': 'createElement', 'id': 'card', 'tag': 'view', 'stylingName': 'view'},
        <String, Object?>{'op': 'setStyleScope', 'id': 'card', 'styleScope': 1},
        <String, Object?>{'op': 'addClass', 'id': 'card', 'value': 'card', 'scope': 1},
        <String, Object?>{'op': 'createText', 'id': 't1', 'text': 'Skyline persistent RenderObject text'},
        <String, Object?>{'op': 'appendChild', 'parent': 'card', 'child': 't1'},
        <String, Object?>{'op': 'appendChild', 'parent': 'root', 'child': 'card'},
      ]);

      expect(ffiHost.applyOpsJson(windowId, 1, opsJson), tinySkylineOk);
      // `schedule_frame` is registered via `NativeCallable.listener` (real Dart port),
      // so drain the real event loop outside FakeAsync.
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 20)));
      expect(scheduleCount, greaterThan(0));
      expect(ffiHost.beginFrame(windowId, 16666), tinySkylineOk);

      final rootId = ffiHost.rootNodeId(windowId, 1);
      final rects = ffiHost.calculateLayout(
        windowId: windowId,
        pageId: 1,
        rootNodeId: rootId,
        availWidth: 375,
        availHeight: -1,
      );
      expect(measureCount, greaterThan(0));
      expect(rects.length, 3);
      expect(rects[1].width, closeTo(100.0, 0.5));
      expect(rects[1].height, greaterThan(40.0));
    } finally {
      ffiHost.destroyWindow(windowId);
      table.dispose();
    }
  });
}
