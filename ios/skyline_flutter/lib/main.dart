import 'package:flutter/material.dart';

import 'skyline_live.dart';

/// Flutter entrypoint used by `SkylineRenderSurface` (Skyline pages inside the
/// mini-program container). Runs the per-page Skyline renderer inside the
/// embedded FlutterEngine (Dart UI + Flutter Sliver + Impeller).
@pragma('vm:entry-point')
void skylineLiveMain() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const SkylineLiveApp());
}

/// Default Flutter entrypoint (kept so `flutter build ios-framework` succeeds).
/// Skyline pages run [skylineLiveMain] instead.
void main() => skylineLiveMain();
