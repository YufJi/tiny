import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'skyline_display_list_painter.dart';
import 'skyline_live.dart';

/// Tiny Skyline × Flutter PoC.
///
/// This page is rendered by the Flutter Engine (Impeller / Skia) embedded in
/// TinyHost. It demonstrates the Sliver scrolling stack we want to reuse for
/// Skyline's `<scroll-view>` / `<list-view>` instead of hand-written scroll
/// physics.
const MethodChannel skylinePocChannel = MethodChannel('tiny.skyline.flutter');
final GlobalKey<NavigatorState> skylinePocNavigatorKey = GlobalKey<NavigatorState>();

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  skylinePocChannel.setMethodCallHandler((call) async {
    if (call.method == 'showDisplayList') {
      final navigator = skylinePocNavigatorKey.currentState;
      if (navigator != null && !navigator.canPop()) {
        navigator.push(
          MaterialPageRoute<void>(
            builder: (_) => const SkylineDisplayListPage(),
          ),
        );
      }
    }
  });
  runApp(const SkylineFlutterPocApp());
}

class SkylineFlutterPocApp extends StatelessWidget {
  const SkylineFlutterPocApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: skylinePocNavigatorKey,
      debugShowCheckedModeBanner: false,
      title: 'Tiny Skyline × Flutter',
      theme: ThemeData(
        useMaterial3: true,
        colorSchemeSeed: const Color(0xff1aad19),
        brightness: Brightness.light,
        scaffoldBackgroundColor: const Color(0xFFF7F7F7),
      ),
      home: const SkylineFlutterHome(),
    );
  }
}

class SkylineFlutterHome extends StatefulWidget {
  const SkylineFlutterHome({super.key});

  @override
  State<SkylineFlutterHome> createState() => _SkylineFlutterHomeState();
}

class _SkylineFlutterHomeState extends State<SkylineFlutterHome> {
  int _taps = 0;
  final ScrollController _controller = ScrollController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      skylinePocChannel.invokeMethod<void>('ready');
    });
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: CustomScrollView(
        controller: _controller,
        physics: const BouncingScrollPhysics(
          parent: AlwaysScrollableScrollPhysics(),
        ),
        slivers: [
          SliverAppBar(
            pinned: true,
            stretch: true,
            backgroundColor: const Color(0xFFF7F7F7),
            surfaceTintColor: Colors.transparent,
            title: const Text(
              'Tiny Skyline × Flutter',
              style: TextStyle(
                fontSize: 17,
                fontWeight: FontWeight.w700,
                color: Color(0xFF111111),
              ),
            ),
            actions: const [
              Padding(
                padding: EdgeInsets.only(right: 14),
                child: Center(
                  child: Text(
                    'Impeller',
                    style: TextStyle(fontSize: 12, color: Color(0xFF888888)),
                  ),
                ),
              ),
            ],
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 8),
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: const Color(0xFF1AAD19),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Flutter Engine Render Layer',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 18,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Dart UI + Flutter Sliver + Skia/Impeller — '
                      'the same rendering stack WeChat Skyline uses.',
                      style: TextStyle(
                        color: Colors.white.withValues(alpha: 0.9),
                        fontSize: 13,
                        height: 1.45,
                      ),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        _badge('SliverList'),
                        const SizedBox(width: 6),
                        _badge('SliverAppBar'),
                        const SizedBox(width: 6),
                        _badge('BouncingScrollPhysics'),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
          SliverPersistentHeader(
            pinned: true,
            delegate: _SectionHeaderDelegate(
              title: 'SliverList · 100 rows · sticky header',
            ),
          ),
          SliverList.builder(
            itemCount: 100,
            itemBuilder: (context, index) {
              final hue = (index * 37) % 360;
              return Container(
                margin: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 14,
                ),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Row(
                  children: [
                    Container(
                      width: 30,
                      height: 30,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: HSLColor.fromAHSL(1, hue.toDouble(), 0.65, 0.55)
                            .toColor(),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        '$index',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        'Sliver row $index — native-quality scroll, '
                        'bouncing & momentum come from Flutter.',
                        style: const TextStyle(
                          fontSize: 14,
                          color: Color(0xFF222222),
                          height: 1.35,
                        ),
                      ),
                    ),
                    const Icon(
                      Icons.chevron_right,
                      size: 18,
                      color: Color(0xFFBBBBBB),
                    ),
                  ],
                ),
              );
            },
          ),
          SliverToBoxAdapter(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 40),
              child: Column(
                children: [
                  Text(
                    'Taps: $_taps',
                    style: const TextStyle(
                      fontSize: 14,
                      color: Color(0xFF666666),
                    ),
                  ),
                  const SizedBox(height: 10),
                  FilledButton(
                    onPressed: () => setState(() => _taps += 1),
                    child: const Text('Flutter interaction works'),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton(
                    onPressed: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => const SkylineDisplayListPage(),
                        ),
                      );
                    },
                    child: const Text('Skyline DisplayList → Flutter Canvas'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _badge(String text) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.18),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        text,
        style: const TextStyle(
          color: Colors.white,
          fontSize: 10,
          fontWeight: FontWeight.w500,
        ),
      ),
    );
  }
}

class _SectionHeaderDelegate extends SliverPersistentHeaderDelegate {
  _SectionHeaderDelegate({required this.title});

  final String title;

  @override
  double get minExtent => 34;

  @override
  double get maxExtent => 34;

  @override
  Widget build(
    BuildContext context,
    double shrinkOffset,
    bool overlapsContent,
  ) {
    return Container(
      color: const Color(0xFFF7F7F7),
      alignment: Alignment.centerLeft,
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Text(
        title,
        style: const TextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w600,
          color: Color(0xFF555555),
        ),
      ),
    );
  }

  @override
  bool shouldRebuild(covariant _SectionHeaderDelegate oldDelegate) {
    return oldDelegate.title != title;
  }
}

/// Entrypoint used by SkylineRenderSurface's live Flutter rendering path.
/// Must live in this main library (Flutter resolves the entrypoint by name
/// within the main library).
@pragma('vm:entry-point')
void skylineLiveMain() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const SkylineLiveApp());
}
