import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

/// Drives native iOS/Android inertial momentum & bounce-back for Skyline
/// `<scroll-view>` containers using Flutter's official `BouncingScrollSimulation`
/// and `ClampingScrollSimulation` (ADR-0036 P1-6).
class SkylineScrollFlingController {
  SkylineScrollFlingController({
    required TickerProvider vsync,
    required this.onStep,
    this.onDone,
  }) {
    _ticker = vsync.createTicker(_onTick);
  }

  final void Function(double position) onStep;
  final VoidCallback? onDone;

  late final Ticker _ticker;
  Simulation? _simulation;

  bool get isActive => _ticker.isActive;

  void start({
    required double position,
    required double velocity,
    required double minExtent,
    required double maxExtent,
    required bool bounces,
  }) {
    stop();
    if (velocity.abs() < 40.0 && position >= minExtent && position <= maxExtent) {
      return;
    }
    if (bounces) {
      _simulation = BouncingScrollSimulation(
        position: position,
        velocity: velocity,
        leadingExtent: minExtent,
        trailingExtent: maxExtent,
        spring: SpringDescription.withDampingRatio(mass: 0.5, stiffness: 100.0, ratio: 1.1),
      );
    } else {
      if (position <= minExtent && velocity <= 0) return;
      if (position >= maxExtent && velocity >= 0) return;
      _simulation = ClampingScrollSimulation(
        position: position.clamp(minExtent, maxExtent),
        velocity: velocity,
      );
    }
    _ticker.start();
  }

  void _onTick(Duration elapsed) {
    final sim = _simulation;
    if (sim == null) {
      stop();
      return;
    }
    final double seconds = elapsed.inMicroseconds / Duration.microsecondsPerSecond;
    final double nextPos = sim.x(seconds);
    onStep(nextPos);
    if (sim.isDone(seconds)) {
      stop();
      onDone?.call();
    }
  }

  void stop() {
    _simulation = null;
    if (_ticker.isActive) {
      _ticker.stop();
    }
  }

  void dispose() {
    stop();
    _ticker.dispose();
  }
}
