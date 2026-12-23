import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'skyline_display_list_painter.dart';

/// Entrypoint used by `SkylineRenderSurface` when live Flutter rendering is on
/// (`-TINY_SKYLINE_FLUTTER_RENDER`). It receives the per-frame DisplayList JSON
/// from Rust skyline-core over a MethodChannel and paints it with Flutter
/// Canvas / Impeller (replacing the CoreGraphics `SkylineCanvasView.draw`).
const MethodChannel skylineLiveChannel = MethodChannel('tiny.skyline.live');

class SkylineLiveApp extends StatelessWidget {
  const SkylineLiveApp({super.key});

  @override
  Widget build(BuildContext context) {
    return const MaterialApp(
      debugShowCheckedModeBanner: false,
      home: SkylineLiveDisplayListPage(),
    );
  }
}

class SkylineLiveDisplayListPage extends StatefulWidget {
  const SkylineLiveDisplayListPage({super.key});

  @override
  State<SkylineLiveDisplayListPage> createState() =>
      _SkylineLiveDisplayListPageState();
}

class _SkylineLiveDisplayListPageState
    extends State<SkylineLiveDisplayListPage> {
  SkylineDisplayList? _list;
  String? _error;
  Map<String, ui.Image> _images = <String, ui.Image>{};
  final Set<String> _loadingImages = <String>{};
  final Set<String> _failedImages = <String>{};

  @override
  void initState() {
    super.initState();
    skylineLiveChannel.setMethodCallHandler(_handleCall);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      skylineLiveChannel.invokeMethod<void>('ready');
    });
  }

  Future<dynamic> _handleCall(MethodCall call) async {
    if (call.method == 'updateDisplayList') {
      final raw = call.arguments;
      if (raw is! String) return null;
      try {
        final parsed = SkylineDisplayList.fromJson(
          jsonDecode(raw) as Map<String, dynamic>,
        );
        if (!mounted) return null;
        setState(() {
          _list = parsed;
          _error = null;
        });
        _loadMissingImages(parsed);
      } catch (error) {
        if (mounted) setState(() => _error = error.toString());
      }
    }
    return null;
  }

  void _loadMissingImages(SkylineDisplayList list) {
    final sources = <String>{};
    for (final command in list.commands) {
      if (command['op'] == 'drawImage' && command['src'] is String) {
        sources.add(command['src'] as String);
      }
    }
    for (final src in sources) {
      if (_images.containsKey(src) ||
          _loadingImages.contains(src) ||
          _failedImages.contains(src)) {
        continue;
      }
      _loadingImages.add(src);
      _loadImage(src);
    }
  }

  Future<void> _loadImage(String src) async {
    try {
      final data = await skylineLiveChannel.invokeMethod<Uint8List>('loadImage', src);
      if (data == null) {
        _failedImages.add(src);
        return;
      }
      final codec = await ui.instantiateImageCodec(data);
      final frame = await codec.getNextFrame();
      if (!mounted) {
        frame.image.dispose();
        return;
      }
      setState(() => _images[src] = frame.image);
    } catch (_) {
      _failedImages.add(src);
    } finally {
      _loadingImages.remove(src);
    }
  }

  @override
  void dispose() {
    skylineLiveChannel.setMethodCallHandler(null);
    for (final image in _images.values) {
      image.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final list = _list;
    if (list == null) {
      return ColoredBox(
        color: const Color(0xFFFFFFFF),
        child: _error == null
            ? const SizedBox.expand()
            : Center(
                child: Text(
                  _error!,
                  style: const TextStyle(color: Colors.red, fontSize: 12),
                ),
              ),
      );
    }
    return ColoredBox(
      color: const Color(0xFFFFFFFF),
      child: CustomPaint(
        painter: SkylineDisplayListPainter(list: list, images: _images),
        child: const SizedBox.expand(),
      ),
    );
  }
}