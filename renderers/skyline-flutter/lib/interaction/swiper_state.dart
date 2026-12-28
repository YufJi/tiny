import 'dart:math' as math;
import 'dart:ui' show Offset;

import '../protocol/render_ops.dart';

/// Visible slide placement shared by both painting and hit-testing of `<swiper>`.
class SwiperSlidePlacement {
  const SwiperSlidePlacement({required this.slideIndex, required this.offset});

  final int slideIndex;
  final Offset offset;
}

/// Interactive paging state for Skyline `<swiper>` boxes.
class SkylineSwiperState {
  SkylineSwiperState({required this.props, int? initialIndex})
    : currentIndex = initialIndex ?? props.current,
      lastCurrentSeq = props.currentSeq;

  SetSwiperPropsOp props;
  int currentIndex;
  int lastCurrentSeq;
  double dragOffset = 0.0;

  double slideExtent(double mainViewportExtent) {
    final double usable = math.max(
      1.0,
      mainViewportExtent - props.previousMargin - props.nextMargin,
    );
    final int multi = math.max(1, props.displayMultipleItems);
    return usable / multi;
  }

  int maxStartIndex(int itemCount) {
    if (itemCount <= 0) return 0;
    if (props.circular) return itemCount - 1;
    final int multi = math.max(1, props.displayMultipleItems);
    return math.max(0, itemCount - multi);
  }

  /// Compute the ordered list of currently visible slides and their local offsets.
  List<SwiperSlidePlacement> visibleSlides(int itemCount, double mainViewportExtent) {
    if (itemCount <= 0) return const <SwiperSlidePlacement>[];
    final double mainSize = mainViewportExtent > 0 ? mainViewportExtent : 375.0;
    final int baseIdx = currentIndex.clamp(0, itemCount - 1);
    final double slideStep = slideExtent(mainSize);
    final double drag = dragOffset;
    final int minRel = math.max(
      -itemCount - 1,
      ((-props.previousMargin - drag) / slideStep).floor() - 1,
    );
    final int maxRel = math.min(
      itemCount + 1,
      ((mainSize - props.previousMargin - drag) / slideStep).ceil() + 1,
    );
    final out = <SwiperSlidePlacement>[];
    for (int rel = minRel; rel <= maxRel; rel++) {
      if (itemCount == 1 && rel != 0) continue;
      final int slideIdx = props.circular
          ? ((baseIdx + rel) % itemCount + itemCount) % itemCount
          : baseIdx + rel;
      if (slideIdx < 0 || slideIdx >= itemCount) continue;
      final double pos = props.previousMargin + rel * slideStep + drag;
      if (pos + slideStep < -1.0 || pos > mainSize + 1.0) continue;
      final Offset slideOff = props.vertical ? Offset(0, pos) : Offset(pos, 0);
      out.add(SwiperSlidePlacement(slideIndex: slideIdx, offset: slideOff));
    }
    return out;
  }

  /// Apply a drag delta along the swiper's main axis with iOS-style rubber-band
  /// damping at the leading/trailing edges when `circular == false`.
  void applyDragDelta(double delta, int itemCount, double mainViewportExtent) {
    if (itemCount <= 1 || delta == 0.0) return;
    final double extent = slideExtent(mainViewportExtent);
    if (!props.circular) {
      final int maxIdx = maxStartIndex(itemCount);
      final double next = dragOffset + delta;
      if ((currentIndex <= 0 && next > 0.0) || (currentIndex >= maxIdx && next < 0.0)) {
        final double maxOver = extent * 0.42;
        dragOffset = (dragOffset + delta * 0.35).clamp(-maxOver, maxOver);
        return;
      }
    }
    dragOffset += delta;
  }

  /// Resolve the target slide on pointer release and return the exact starting
  /// `dragOffset` from which to ease smoothly to `0.0` with zero visual jump.
  ({int nextIndex, double animStartOffset, bool changed}) resolveRelease(
    int itemCount,
    double mainViewportExtent,
    double velocity,
  ) {
    if (itemCount <= 1) {
      return (nextIndex: 0, animStartOffset: dragOffset, changed: false);
    }
    final double extent = slideExtent(mainViewportExtent);
    final double threshold = extent * 0.25;
    int step = 0;
    if (dragOffset.abs() >= extent * 0.5) {
      step = (-dragOffset / extent).round();
    } else if (dragOffset < -threshold || velocity < -300.0) {
      step = 1;
    } else if (dragOffset > threshold || velocity > 300.0) {
      step = -1;
    }

    int nextIdx;
    int appliedStep;
    if (props.circular) {
      nextIdx = ((currentIndex + step) % itemCount + itemCount) % itemCount;
      appliedStep = step;
    } else {
      final int maxIdx = maxStartIndex(itemCount);
      nextIdx = (currentIndex + step).clamp(0, maxIdx);
      appliedStep = nextIdx - currentIndex;
    }

    final bool changed = nextIdx != currentIndex;
    final double animStart = dragOffset + appliedStep * extent;
    currentIndex = nextIdx;
    dragOffset = animStart;
    return (nextIndex: nextIdx, animStartOffset: animStart, changed: changed);
  }

  /// Prepare a smooth transition from [currentIndex] to [targetIndex] by
  /// updating [currentIndex] and returning the signed starting [dragOffset]
  /// to animate back to `0.0`.
  double beginTransitionTo(
    int targetIndex,
    int itemCount,
    double mainViewportExtent, {
    bool forceForwardStep = false,
  }) {
    if (itemCount <= 1) {
      currentIndex = 0;
      dragOffset = 0.0;
      return 0.0;
    }
    final int maxIdx = maxStartIndex(itemCount);
    final int clamped = props.circular
        ? ((targetIndex % itemCount) + itemCount) % itemCount
        : targetIndex.clamp(0, maxIdx);
    if (clamped == currentIndex && !forceForwardStep) {
      return dragOffset;
    }
    final double extent = slideExtent(mainViewportExtent);
    int step;
    if (forceForwardStep && props.circular) {
      step = 1;
    } else if (props.circular) {
      final int fwd = (clamped - currentIndex + itemCount) % itemCount;
      final int bwd = (currentIndex - clamped + itemCount) % itemCount;
      step = fwd <= bwd ? fwd : -bwd;
    } else {
      step = clamped - currentIndex;
    }
    currentIndex = clamped;
    dragOffset = dragOffset + step * extent;
    return dragOffset;
  }

  int snapPage(int itemCount, double viewportExtent, double velocity) {
    final res = resolveRelease(itemCount, viewportExtent, velocity);
    dragOffset = 0.0;
    return res.nextIndex;
  }
}
