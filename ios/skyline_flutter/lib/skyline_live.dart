import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'skyline_display_list_painter.dart';

/// Entrypoint used by `SkylineRenderSurface` when live Flutter rendering is on
/// (`-TINY_SKYLINE_FLUTTER_RENDER`). It receives the per-frame scene JSON from
/// Rust skyline-core over a MethodChannel and paints it with Flutter Canvas /
/// Impeller (replacing the CoreGraphics `SkylineCanvasView.draw`).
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

/// One direct child of a Skyline `<scroll-view>`, carrying its own paint
/// commands (absolute page coordinates).
class SkylineScrollChildScene {
  const SkylineScrollChildScene({
    required this.id,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    required this.commands,
  });

  final String id;
  final double x;
  final double y;
  final double width;
  final double height;
  final List<Map<String, dynamic>> commands;

  factory SkylineScrollChildScene.fromJson(Map<String, dynamic> json) {
    return SkylineScrollChildScene(
      id: json['id'] as String? ?? '',
      x: (json['x'] as num?)?.toDouble() ?? 0,
      y: (json['y'] as num?)?.toDouble() ?? 0,
      width: (json['width'] as num?)?.toDouble() ?? 0,
      height: (json['height'] as num?)?.toDouble() ?? 0,
      commands: ((json['commands'] as List<dynamic>?) ?? const <dynamic>[])
          .map((item) => (item as Map).cast<String, dynamic>())
          .toList(growable: false),
    );
  }
}

/// Descriptor for a Skyline `<scroll-view>` emitted by Rust
/// `SkylinePage::flutter_sliver_scene_json` so Dart can build a Flutter
/// `CustomScrollView` + `SliverList` for it.
class SkylineScrollViewScene {
  const SkylineScrollViewScene({
    required this.id,
    required this.x,
    required this.y,
    required this.width,
    required this.height,
    required this.scrollLeft,
    required this.scrollTop,
    required this.contentWidth,
    required this.contentHeight,
    required this.children,
  });

  final String id;
  final double x;
  final double y;
  final double width;
  final double height;
  final double scrollLeft;
  final double scrollTop;
  final double contentWidth;
  final double contentHeight;
  final List<SkylineScrollChildScene> children;

  factory SkylineScrollViewScene.fromJson(Map<String, dynamic> json) {
    return SkylineScrollViewScene(
      id: json['id'] as String? ?? '',
      x: (json['x'] as num?)?.toDouble() ?? 0,
      y: (json['y'] as num?)?.toDouble() ?? 0,
      width: (json['width'] as num?)?.toDouble() ?? 0,
      height: (json['height'] as num?)?.toDouble() ?? 0,
      scrollLeft: (json['scrollLeft'] as num?)?.toDouble() ?? 0,
      scrollTop: (json['scrollTop'] as num?)?.toDouble() ?? 0,
      contentWidth: (json['contentWidth'] as num?)?.toDouble() ?? 0,
      contentHeight: (json['contentHeight'] as num?)?.toDouble() ?? 0,
      children: ((json['children'] as List<dynamic>?) ?? const <dynamic>[])
          .map(
            (item) =>
                SkylineScrollChildScene.fromJson((item as Map).cast<String, dynamic>()),
          )
          .toList(growable: false),
    );
  }
}

class SkylineLiveScene {
  const SkylineLiveScene({required this.page, required this.scrollViews});

  final SkylineDisplayList page;
  final List<SkylineScrollViewScene> scrollViews;

  factory SkylineLiveScene.fromJson(Map<String, dynamic> json) {
    final views = (json['scrollViews'] as List<dynamic>?) ?? const <dynamic>[];
    return SkylineLiveScene(
      page: SkylineDisplayList.fromJson(
        (json['displayList'] as Map).cast<String, dynamic>(),
      ),
      scrollViews: views
          .map(
            (item) => SkylineScrollViewScene.fromJson(
              (item as Map).cast<String, dynamic>(),
            ),
          )
          .toList(growable: false),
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
  List<SkylineScrollViewScene> _scrollViews = const [];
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
    try {
      if (call.method == 'updateScene') {
        final raw = call.arguments;
        if (raw is! String) return null;
        final scene =
            SkylineLiveScene.fromJson(jsonDecode(raw) as Map<String, dynamic>);
        if (!mounted) return null;
        setState(() {
          _list = scene.page;
          _scrollViews = scene.scrollViews;
          _error = null;
        });
        _loadMissingImages(scene);
      } else if (call.method == 'updateDisplayList') {
        final raw = call.arguments;
        if (raw is! String) return null;
        final parsed = SkylineDisplayList.fromJson(
          jsonDecode(raw) as Map<String, dynamic>,
        );
        if (!mounted) return null;
        setState(() {
          _list = parsed;
          _scrollViews = const [];
          _error = null;
        });
        _loadMissingImages(
          SkylineLiveScene(page: parsed, scrollViews: const []),
        );
      }
    } catch (error) {
      if (mounted) setState(() => _error = error.toString());
    }
    return null;
  }

  void _loadMissingImages(SkylineLiveScene scene) {
    final sources = <String>{};
    void collect(List<Map<String, dynamic>> commands) {
      for (final command in commands) {
        if (command['op'] == 'drawImage' && command['src'] is String) {
          sources.add(command['src'] as String);
        }
      }
    }

    collect(scene.page.commands);
    for (final view in scene.scrollViews) {
      for (final child in view.children) {
        collect(child.commands);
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
      final data =
          await skylineLiveChannel.invokeMethod<Uint8List>('loadImage', src);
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

  void _sendScrollTo(String id, double top) {
    skylineLiveChannel.invokeMethod<void>('scrollTo', <String, Object>{
      'id': id,
      'top': top,
    });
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
      child: Stack(
        fit: StackFit.expand,
        children: [
          Positioned.fill(
            child: CustomPaint(
              painter: SkylineDisplayListPainter(list: list, images: _images),
              child: const SizedBox.expand(),
            ),
          ),
          for (final view in _scrollViews)
            Positioned(
              left: view.x,
              top: view.y,
              width: view.width,
              height: view.height,
              child: SkylineFlutterSliverView(
                key: ValueKey<String>(view.id),
                view: view,
                images: _images,
                onScrollTo: _sendScrollTo,
              ),
            ),
        ],
      ),
    );
  }
}

/// Flutter Sliver-backed Skyline `<scroll-view>`: the viewport is driven by a
/// `CustomScrollView` / `SliverList` (Flutter's physics, momentum & bouncing),
/// and scroll offsets are reported back to Rust skyline-core so `bindscroll`
/// and scroll-linked layout/events keep working.
class SkylineFlutterSliverView extends StatefulWidget {
  const SkylineFlutterSliverView({
    required this.view,
    required this.images,
    required this.onScrollTo,
    super.key,
  });

  final SkylineScrollViewScene view;
  final Map<String, ui.Image> images;
  final void Function(String id, double top) onScrollTo;

  @override
  State<SkylineFlutterSliverView> createState() =>
      _SkylineFlutterSliverViewState();
}

class _SkylineFlutterSliverViewState extends State<SkylineFlutterSliverView> {
  late final ScrollController _controller;
  double _reportedTop = -1;
  bool _reportScheduled = false;

  @override
  void initState() {
    super.initState();
    _controller = ScrollController(initialScrollOffset: widget.view.scrollTop);
    _controller.addListener(_onScroll);
  }

  void _onScroll() {
    final top = _controller.offset;
    if ((top - _reportedTop).abs() < 0.25) return;
    if (_reportScheduled) return;
    _reportScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _reportScheduled = false;
      if (!mounted || !_controller.hasClients) return;
      final next = _controller.offset;
      _reportedTop = next;
      widget.onScrollTo(widget.view.id, next);
    });
  }

  @override
  void didUpdateWidget(covariant SkylineFlutterSliverView oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_controller.hasClients) return;
    final target = widget.view.scrollTop;
    if ((target - _controller.offset).abs() > 2.0) {
      final position = _controller.position;
      _controller.jumpTo(
        target.clamp(position.minScrollExtent, position.maxScrollExtent),
      );
    }
  }

  @override
  void dispose() {
    _controller.removeListener(_onScroll);
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final view = widget.view;
    return ClipRect(
      child: CustomScrollView(
        controller: _controller,
        physics: const BouncingScrollPhysics(
          parent: AlwaysScrollableScrollPhysics(),
        ),
        slivers: [
          SliverList(
            delegate: SliverChildBuilderDelegate(
              (context, index) {
                final child = view.children[index];
                final childList = SkylineDisplayList(
                  width: view.width,
                  height: view.height,
                  commands: child.commands,
                );
                return SizedBox(
                  height: child.height,
                  width: view.width,
                  child: CustomPaint(
                    painter: SkylineDisplayListPainter(
                      list: childList,
                      images: widget.images,
                      origin: Offset(child.x, child.y),
                      paintBackground: false,
                      clipToBounds: false,
                    ),
                    child: const SizedBox.expand(),
                  ),
                );
              },
              childCount: view.children.length,
            ),
          ),
        ],
      ),
    );
  }
}