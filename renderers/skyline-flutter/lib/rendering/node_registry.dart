import 'package:flutter/rendering.dart';

import '../interaction/draggable_sheet_state.dart';
import '../interaction/swiper_state.dart';
import '../protocol/engine_types.dart';
import '../protocol/render_op_types.dart';
import '../protocol/render_ops.dart';
import 'image_cache.dart';
import 'render_skyline_box.dart';

/// Persistent O(1) registry of [RenderSkylineBox] instances for one Skyline page.
///
/// Consumes decoded binary `RenderOp` batches from Rust `skyline-core` and mutates
/// Flutter's `RenderObject` tree directly.
class SkylineNodeRegistry {
  SkylineNodeRegistry({
    required this.imageCache,
    this.onImageMetrics,
    this.onImageError,
    this.onRootChanged,
    this.onInspectorHighlightChanged,
    this.onLayoutDirty,
    this.onListBuilderUpdated,
    this.onScrollPropsUpdated,
    this.onSwiperPropsUpdated,
    this.onInputFocusRequested,
    this.onInputPropsUpdated,
    this.onTakeSnapshot,
    this.onNodeDisposed,
    this.onPagePropsUpdated,
  });

  final SkylineImageCache imageCache;
  final void Function(int nodeId, double natW, double natH)? onImageMetrics;
  final void Function(int nodeId, String errMsg)? onImageError;
  final void Function(int? rootId, RenderSkylineBox? rootBox)? onRootChanged;
  final void Function(int? highlightedNodeId)? onInspectorHighlightChanged;
  final VoidCallback? onLayoutDirty;
  final void Function(int containerId, SetListBuilderPropsOp props)? onListBuilderUpdated;
  final void Function(
    RenderSkylineBox box,
    SetScrollPropsOp? prev,
    SetScrollPropsOp next, {
    required bool programmaticChanged,
    required bool refresherChanged,
  })? onScrollPropsUpdated;
  final void Function(
    RenderSkylineBox box,
    SetSwiperPropsOp? prev,
    SetSwiperPropsOp next, {
    required bool currentChanged,
  })? onSwiperPropsUpdated;
  final void Function(int nodeId, bool focused)? onInputFocusRequested;
  final void Function(int nodeId, SetInputPropsOp next)? onInputPropsUpdated;
  final void Function(int nodeId, int requestId, RenderSkylineBox box)? onTakeSnapshot;
  final void Function(int nodeId)? onNodeDisposed;
  final void Function(SetPagePropsOp op)? onPagePropsUpdated;

  final Map<int, RenderSkylineBox> _nodes = <int, RenderSkylineBox>{};
  final Map<int, String> _heroNodes = <int, String>{};
  int? _rootNodeId;
  int? _highlightedNodeId;

  int? get rootNodeId => _rootNodeId;
  int? get highlightedNodeId => _highlightedNodeId;
  int get nodeCount => _nodes.length;
  Map<int, String> get heroNodes => Map<int, String>.unmodifiable(_heroNodes);

  RenderSkylineBox? operator [](int nodeId) => _nodes[nodeId];

  /// Synchronous text measurement entrypoint wired to `SkylineDartFfiTable.measure_text`.
  SkylineTextMeasureMetrics measureText(int nodeId, double? maxWidth, double? maxHeight) {
    final node = _nodes[nodeId];
    if (node == null) {
      return const SkylineTextMeasureMetrics(width: 0, height: 0, baseline: 0);
    }
    return node.measureText(maxWidth);
  }

  /// Apply an incremental batch of decoded [RenderOp]s to the persistent `RenderObject` tree.
  void applyOps(List<RenderOp> ops) {
    bool needsLayout = false;
    for (final op in ops) {
      switch (op) {
        case CreateNodeOp():
          final existing = _nodes.remove(op.nodeId);
          if (existing != null) {
            _detachFromParent(existing);
            existing.removeAll();
            existing.dispose();
          }
          _nodes[op.nodeId] = RenderSkylineBox(
            nodeId: op.nodeId,
            kind: op.kind,
            imageCache: imageCache,
            onImageMetrics: onImageMetrics,
            onImageError: onImageError,
          );
          needsLayout = true;

        case DisposeNodeOp():
          final removed = _nodes.remove(op.nodeId);
          _heroNodes.remove(op.nodeId);
          onNodeDisposed?.call(op.nodeId);
          if (removed != null) {
            _detachFromParent(removed);
            // Detach all child RenderObjects before disposing so a subsequent
            // DisposeNodeOp for a descendant never mutates a disposed parent.
            removed.removeAll();
            if (_rootNodeId == op.nodeId) {
              _rootNodeId = null;
              onRootChanged?.call(null, null);
            }
            if (_highlightedNodeId == op.nodeId) {
              _highlightedNodeId = null;
              onInspectorHighlightChanged?.call(null);
            }
            removed.dispose();
            needsLayout = true;
          }

        case SetRootOp():
          if (op.nodeId == invalidNodeId) {
            _rootNodeId = null;
            onRootChanged?.call(null, null);
          } else {
            _rootNodeId = op.nodeId;
            onRootChanged?.call(op.nodeId, _nodes[op.nodeId]);
          }
          needsLayout = true;

        case AppendChildOp():
          final parent = _nodes[op.parent];
          final child = _nodes[op.child];
          if (parent != null && child != null) {
            _detachFromParent(child);
            parent.add(child);
            needsLayout = true;
          }

        case InsertBeforeOp():
          final parent = _nodes[op.parent];
          final child = _nodes[op.child];
          if (parent != null && child != null) {
            _detachFromParent(child);
            final anchor = op.before == invalidNodeId ? null : _nodes[op.before];
            if (anchor == null || anchor.parent != parent) {
              parent.add(child);
            } else {
              final prev = parent.childBefore(anchor);
              parent.insert(child, after: prev);
            }
            needsLayout = true;
          }

        case RemoveChildOp():
          final parent = _nodes[op.parent];
          final child = _nodes[op.child];
          if (parent != null && child != null && child.parent == parent) {
            parent.remove(child);
            needsLayout = true;
          }

        case MoveChildOp():
          final parent = _nodes[op.parent];
          final child = _nodes[op.child];
          if (parent != null && child != null) {
            final anchor = op.before == invalidNodeId ? null : _nodes[op.before];
            if (child.parent == parent) {
              if (anchor == null || anchor.parent != parent) {
                parent.move(child, after: parent.lastChild);
              } else {
                parent.move(child, after: parent.childBefore(anchor));
              }
            } else {
              _detachFromParent(child);
              if (anchor == null || anchor.parent != parent) {
                parent.add(child);
              } else {
                parent.insert(child, after: parent.childBefore(anchor));
              }
            }
            needsLayout = true;
          }

        case MarkLayoutDirtyOp():
          needsLayout = true;

        case SetVisibilityOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.visible = op.visible;
            node.pointerEvents = op.pointerEvents;
            node.markNeedsPaint();
          }

        case SetOpacityOp():
          _nodes[op.nodeId]?.setOpacityFast(op.opacity);

        case SetTransformOp():
          _nodes[op.nodeId]?.setTransformFast(op.matrix);

        case SetBackgroundColorOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.backgroundColor = op.color;
            node.markNeedsPaint();
          }

        case SetBorderRadiusOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.borderRadius = op.radii;
            node.markNeedsPaint();
          }

        case SetBordersOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.borders = <BorderEdgeOp>[op.top, op.right, op.bottom, op.left];
            node.markNeedsPaint();
          }

        case SetClipOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.clipOverflow = op.clipOverflow;
            if (op.clipOverflow && node.scrollLayerRole == SkylineScrollLayerRole.flowWrapper) {
              node.setScrollLayerRole(SkylineScrollLayerRole.itemBoundary);
            }
            node.markNeedsPaint();
          }

        case SetZIndexOp():
          _nodes[op.nodeId]?.setZIndex(op.zIndex, op.hasZIndex);

        case SetLinearGradientOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.gradientAngleDeg = op.stops.length >= 2 ? op.angleDeg : null;
            node.gradientStops = op.stops;
            node.markNeedsPaint();
          }

        case SetBoxShadowsOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.boxShadows = op.shadows;
            node.markNeedsPaint();
          }

        case SetBackgroundImageOp():
          _nodes[op.nodeId]?.setBackgroundImageUrl(op.url);

        case SetBackdropFilterOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.backdropBlurSigma = op.blurSigma;
            if (op.blurSigma > 0.05 && node.scrollLayerRole == SkylineScrollLayerRole.flowWrapper) {
              node.setScrollLayerRole(SkylineScrollLayerRole.itemBoundary);
            }
            node.markNeedsCompositingBitsUpdate();
            node.markNeedsPaint();
          }

        case SetTextContentOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            final bool hadSize = node.hasSize && node.paragraph.hasMeasured;
            final double prevW = node.paragraph.cachedWidth;
            final double prevH = node.paragraph.cachedHeight;
            final double? prevMaxW = node.paragraph.cachedMaxWidth;
            node.paragraph.setPlain(op);
            node.markNeedsPaint();
            if (hadSize && prevH > 0.0) {
              final nextMetrics = node.paragraph.measure(prevMaxW);
              final bool sameHeight = (nextMetrics.height - prevH).abs() < 0.5;
              final bool widthUnchanged = (nextMetrics.width - prevW).abs() < 0.5 ||
                  (node.computedSize.width >= nextMetrics.width - 0.5 &&
                      node.computedSize.width > prevW + 1.0);
              if (!sameHeight || !widthUnchanged) {
                needsLayout = true;
              }
            } else {
              needsLayout = true;
            }
          }

        case SetRichTextContentOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            final bool hadSize = node.hasSize && node.paragraph.hasMeasured;
            final double prevW = node.paragraph.cachedWidth;
            final double prevH = node.paragraph.cachedHeight;
            final double? prevMaxW = node.paragraph.cachedMaxWidth;
            node.paragraph.setRich(op);
            node.markNeedsPaint();
            if (hadSize && prevH > 0.0) {
              final nextMetrics = node.paragraph.measure(prevMaxW);
              final bool sameHeight = (nextMetrics.height - prevH).abs() < 0.5;
              final bool widthUnchanged = (nextMetrics.width - prevW).abs() < 0.5 ||
                  (node.computedSize.width >= nextMetrics.width - 0.5 &&
                      node.computedSize.width > prevW + 1.0);
              if (!sameHeight || !widthUnchanged) {
                needsLayout = true;
              }
            } else {
              needsLayout = true;
            }
          }

        case SetImagePropsOp():
          _nodes[op.nodeId]?.setImageProps(op.src, op.mode);

        case SetInputPropsOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            final prev = node.inputProps;
            final bool wasFocused = prev?.focused == true;
            node.setInputProps(op);
            if (op.multiline &&
                op.autoHeight &&
                (prev == null ||
                    prev.value != op.value ||
                    prev.placeholder != op.placeholder ||
                    !prev.autoHeight)) {
              needsLayout = true;
            }
            if (op.focused != wasFocused) {
              onInputFocusRequested?.call(op.nodeId, op.focused);
            }
            onInputPropsUpdated?.call(op.nodeId, op);
          }

        case SetScrollPropsOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            final prev = node.scrollProps;
            final bool snapModeChanged =
                prev == null || (prev.snapInterval <= 1.0) != (op.snapInterval <= 1.0);
            node.scrollProps = op;
            if (snapModeChanged) {
              node.refreshScrollLayerRoles();
            }
            if (prev == null) {
              node.lastProgrammaticScrollSeq = op.programmaticScrollSeq;
              node.lastRefresherTriggeredSeq = op.refresherTriggeredSeq;
              node.setScrollOffset(op.scrollLeft, op.scrollTop);
              if (op.refresherEnabled && op.refresherTriggered) {
                onScrollPropsUpdated?.call(
                  node,
                  null,
                  op,
                  programmaticChanged: false,
                  refresherChanged: true,
                );
              }
            } else {
              final bool programmaticChanged =
                  op.programmaticScrollSeq != node.lastProgrammaticScrollSeq;
              final bool refresherChanged =
                  op.refresherTriggeredSeq != node.lastRefresherTriggeredSeq;
              if (programmaticChanged) {
                node.lastProgrammaticScrollSeq = op.programmaticScrollSeq;
              }
              if (refresherChanged) {
                node.lastRefresherTriggeredSeq = op.refresherTriggeredSeq;
              }
              if (programmaticChanged || refresherChanged) {
                if (onScrollPropsUpdated != null) {
                  onScrollPropsUpdated!(
                    node,
                    prev,
                    op,
                    programmaticChanged: programmaticChanged,
                    refresherChanged: refresherChanged,
                  );
                } else if (programmaticChanged) {
                  node.setScrollOffset(op.scrollLeft, op.scrollTop);
                }
              }
            }
            node.markNeedsPaint();
          }

        case SetListBuilderPropsOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.listBuilderProps = op;
            onListBuilderUpdated?.call(op.nodeId, op);
            needsLayout = true;
          }

        case SetGridPropsOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.gridProps = op;
            needsLayout = true;
          }

        case SetStickyHeaderPropsOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.stickyHeaderProps = op;
            node.markNeedsPaint();
          }

        case SetSwiperPropsOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            final prevState = node.swiperState;
            if (prevState == null) {
              node.swiperState = SkylineSwiperState(props: op);
              onSwiperPropsUpdated?.call(node, null, op, currentChanged: false);
            } else {
              final prevProps = prevState.props;
              final bool currentChanged = op.currentSeq != prevState.lastCurrentSeq;
              prevState.props = op;
              if (currentChanged) {
                prevState.lastCurrentSeq = op.currentSeq;
              }
              if (onSwiperPropsUpdated != null) {
                onSwiperPropsUpdated!(node, prevProps, op, currentChanged: currentChanged);
              } else if (currentChanged) {
                prevState.currentIndex = op.current;
              }
            }
            node.markNeedsPaint();
          }

        case SetDraggableSheetPropsOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            if (node.sheetState == null) {
              node.sheetState = SkylineDraggableSheetState(props: op);
            } else {
              node.sheetState!.props = op;
            }
            node.markNeedsPaint();
          }

        case SetHeroPropsOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.heroTag = op.tag;
            if (op.tag.isNotEmpty) {
              _heroNodes[op.nodeId] = op.tag;
            } else {
              _heroNodes.remove(op.nodeId);
            }
          }

        case TakeSnapshotOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            onTakeSnapshot?.call(op.nodeId, op.requestId, node);
          }

        case SetTextureIdOp():
          final node = _nodes[op.nodeId];
          if (node != null) {
            node.textureId = op.textureId >= 0 ? op.textureId : null;
            node.markNeedsPaint();
          }

        case SetInspectorHighlightOp():
          if (_highlightedNodeId != null) {
            final prev = _nodes[_highlightedNodeId!];
            if (prev != null) {
              prev.inspectorHighlighted = false;
              prev.markNeedsPaint();
            }
          }
          _highlightedNodeId = op.visible ? op.nodeId : null;
          final next = _nodes[op.nodeId];
          if (next != null) {
            next.inspectorHighlighted = op.visible;
            next.markNeedsPaint();
          }
          onInspectorHighlightChanged?.call(_highlightedNodeId);

        case SetPagePropsOp():
          onPagePropsUpdated?.call(op);
      }
    }

    if (needsLayout) {
      onLayoutDirty?.call();
    }
  }

  void _detachFromParent(RenderSkylineBox child) {
    final parent = child.parent;
    if (parent is RenderSkylineBox && !parent.isDisposed) {
      parent.remove(child);
    }
  }

  void dispose() {
    onRootChanged?.call(null, null);
    for (final node in _nodes.values) {
      if (!node.isDisposed) {
        _detachFromParent(node);
        node.removeAll();
      }
    }
    for (final node in _nodes.values) {
      if (!node.isDisposed) {
        node.dispose();
      }
    }
    _nodes.clear();
    _rootNodeId = null;
    _highlightedNodeId = null;
  }
}
