import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/physics.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

/// Maximum fling velocity (logical px/s), matching Flutter's `kMaxFlingVelocity`.
const double kSkylineMaxFlingVelocity = 8000.0;

/// Platform default for rubber-band overscroll bounce: iOS/macOS bounce, while
/// Android clamps at scroll boundaries like native Android `ScrollView`.
bool skylinePlatformAllowsBounce([TargetPlatform? platform]) {
  final TargetPlatform target = platform ?? defaultTargetPlatform;
  return target == TargetPlatform.iOS || target == TargetPlatform.macOS;
}

/// Maximum rubber-band overscroll distance for a viewport of `viewportExtent`
/// logical pixels (capped at 160 dp so tall displays never pull half a screen).
double skylineMaxOverscrollExtent(double viewportExtent) =>
    math.min(math.max(viewportExtent, 1.0) * 0.25, 160.0);

/// Rubber-band overscroll damping matching Flutter's `BouncingScrollPhysics`
/// with a tighter ceiling (`min(viewport * 0.25, 160 dp)`). Works on X and Y axes.
double applyBouncingOverscrollDelta({
  required double current,
  required double delta,
  required double minExtent,
  required double maxExtent,
  required double viewportExtent,
}) {
  if (delta == 0.0) return current;
  final double raw = current + delta;
  if (raw >= minExtent && raw <= maxExtent) {
    return raw;
  }
  final double maxPull = skylineMaxOverscrollExtent(viewportExtent);
  double base = current;
  double remaining = delta;
  if (current >= minExtent && current <= maxExtent) {
    if (raw < minExtent) {
      remaining = raw - minExtent;
      base = minExtent;
    } else {
      remaining = raw - maxExtent;
      base = maxExtent;
    }
  } else if ((base < minExtent && remaining > 0) || (base > maxExtent && remaining < 0)) {
    final double toward = base + remaining;
    if ((base < minExtent && toward >= minExtent) || (base > maxExtent && toward <= maxExtent)) {
      return toward.clamp(minExtent, maxExtent);
    }
    return toward;
  }

  final double overscroll = base < minExtent
      ? (minExtent - base)
      : (base > maxExtent ? (base - maxExtent) : 0.0);
  final double fraction = (overscroll / maxPull).clamp(0.0, 1.0);
  final double friction = 0.48 * math.pow(1.0 - fraction, 2);
  final double damped = base + remaining * friction;
  return damped.clamp(minExtent - maxPull, maxExtent + maxPull);
}

/// Drives native iOS/Android inertial momentum, rubber-band bounce-back,
/// paging snaps, and smooth programmatic scroll animations along either axis
/// (`Axis.horizontal` or `Axis.vertical`) using Flutter's official physics simulations.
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
  double? _animStart;
  double? _animTarget;
  double _animDurationSec = 0.0;

  bool get isActive => _ticker.isActive;

  void start({
    required double position,
    required double velocity,
    required double minExtent,
    required double maxExtent,
    required bool bounces,
    bool fastDeceleration = false,
  }) {
    stop();
    final double clampedVelocity = velocity.isFinite
        ? velocity.clamp(-kSkylineMaxFlingVelocity, kSkylineMaxFlingVelocity)
        : 0.0;
    final bool isOutOfBounds = position < minExtent || position > maxExtent;
    if (!isOutOfBounds && clampedVelocity.abs() < 40.0) {
      return;
    }
    final double effectiveVelocity = fastDeceleration ? clampedVelocity * 0.55 : clampedVelocity;
    if (bounces) {
      _simulation = BouncingScrollSimulation(
        position: position,
        velocity: effectiveVelocity,
        leadingExtent: minExtent,
        trailingExtent: maxExtent,
        spring: SpringDescription.withDampingRatio(
          mass: 0.5,
          stiffness: fastDeceleration ? 150.0 : 100.0,
          ratio: 1.1,
        ),
      );
    } else {
      final double clamped = position.clamp(minExtent, maxExtent);
      if (clamped <= minExtent && effectiveVelocity <= 0) return;
      if (clamped >= maxExtent && effectiveVelocity >= 0) return;
      _simulation = ClampingScrollSimulation(
        position: clamped,
        velocity: effectiveVelocity,
        friction: fastDeceleration ? 0.035 : 0.015,
      );
    }
    _ticker.start();
  }

  /// Smoothly spring from `from` to `target` (used for `paging-enabled` / `snapInterval` snaps).
  void startSpringTo({
    required double from,
    required double target,
    double velocity = 0.0,
  }) {
    stop();
    if ((from - target).abs() < 0.25) {
      onStep(target);
      onDone?.call();
      return;
    }
    final double clampedVelocity = velocity.isFinite
        ? velocity.clamp(-kSkylineMaxFlingVelocity, kSkylineMaxFlingVelocity)
        : 0.0;
    _simulation = SpringSimulation(
      SpringDescription.withDampingRatio(mass: 0.5, stiffness: 160.0, ratio: 1.0),
      from,
      target,
      clampedVelocity,
    );
    _ticker.start();
  }

  /// Ease-out cubic animation from `from` to `target` over `duration`.
  void startEaseTo({
    required double from,
    required double target,
    required Duration duration,
  }) {
    stop();
    if ((from - target).abs() < 0.25 || duration <= Duration.zero) {
      onStep(target);
      onDone?.call();
      return;
    }
    _animStart = from;
    _animTarget = target;
    _animDurationSec = duration.inMicroseconds / Duration.microsecondsPerSecond;
    _ticker.start();
  }

  void _onTick(Duration elapsed) {
    final double seconds = elapsed.inMicroseconds / Duration.microsecondsPerSecond;
    final sim = _simulation;
    if (sim != null) {
      final double nextPos = sim.x(seconds);
      onStep(nextPos);
      if (sim.isDone(seconds)) {
        stop();
        onDone?.call();
      }
      return;
    }
    final startVal = _animStart;
    final targetVal = _animTarget;
    if (startVal != null && targetVal != null && _animDurationSec > 0) {
      final double t = (seconds / _animDurationSec).clamp(0.0, 1.0);
      final double eased = 1.0 - math.pow(1.0 - t, 3);
      final double nextPos = startVal + (targetVal - startVal) * eased;
      onStep(nextPos);
      if (t >= 1.0) {
        stop();
        onDone?.call();
      }
      return;
    }
    stop();
  }

  void stop() {
    _simulation = null;
    _animStart = null;
    _animTarget = null;
    _animDurationSec = 0.0;
    if (_ticker.isActive) {
      _ticker.stop();
    }
  }

  void dispose() {
    stop();
    _ticker.dispose();
  }
}
