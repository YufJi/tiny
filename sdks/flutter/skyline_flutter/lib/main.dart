import 'package:flutter/widgets.dart';

import 'skyline_live.dart';

/// Flutter entrypoint used by iOS (`TinyKit`), Android, and Desktop Embedder hosts.
/// Connects directly to `native/skyline-ffi` via `dart:ffi` (ADR-0036).
@pragma('vm:entry-point')
void skylineLiveMain() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const SkylineEngineApp());
}

/// Default Flutter entrypoint alias required by `flutter build ios-framework`.
void main() => skylineLiveMain();
