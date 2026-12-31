import 'dart:convert';
import 'dart:typed_data';

import 'render_op_types.dart';
import 'render_ops.dart';

/// Little-endian binary encoder matching Rust `RenderOpEncoder` byte-for-byte.
class RenderOpEncoder {
  RenderOpEncoder() {
    _builder.add(renderOpMagic);
    _u16(renderOpVersion);
    _u16(0);
    _u32(0);
  }

  final BytesBuilder _builder = BytesBuilder(copy: true);
  final ByteData _scratch = ByteData(8);
  int _opCount = 0;

  int get opCount => _opCount;

  void add(RenderOp op) {
    _opCount += 1;
    switch (op) {
      case CreateNodeOp():
        _u8(RenderOpCode.createNode);
        _u32(op.nodeId);
        _u8(op.kind.code);
      case DisposeNodeOp():
        _u8(RenderOpCode.disposeNode);
        _u32(op.nodeId);
      case SetRootOp():
        _u8(RenderOpCode.setRoot);
        _u32(op.nodeId);
      case AppendChildOp():
        _u8(RenderOpCode.appendChild);
        _u32(op.parent);
        _u32(op.child);
      case InsertBeforeOp():
        _u8(RenderOpCode.insertBefore);
        _u32(op.parent);
        _u32(op.child);
        _u32(op.before);
      case RemoveChildOp():
        _u8(RenderOpCode.removeChild);
        _u32(op.parent);
        _u32(op.child);
      case MoveChildOp():
        _u8(RenderOpCode.moveChild);
        _u32(op.parent);
        _u32(op.child);
        _u32(op.before);
      case MarkLayoutDirtyOp():
        _u8(RenderOpCode.markLayoutDirty);
        _u32(op.nodeId);
      case SetVisibilityOp():
        _u8(RenderOpCode.setVisibility);
        _u32(op.nodeId);
        _bool(op.visible);
        _u8(op.pointerEvents.code);
      case SetOpacityOp():
        _u8(RenderOpCode.setOpacity);
        _u32(op.nodeId);
        _f32(op.opacity);
      case SetTransformOp():
        _u8(RenderOpCode.setTransform);
        _u32(op.nodeId);
        for (var i = 0; i < 6; i++) {
          _f32(op.matrix[i]);
        }
      case SetBackgroundColorOp():
        _u8(RenderOpCode.setBackgroundColor);
        _u32(op.nodeId);
        _rgba(op.color);
      case SetBorderRadiusOp():
        _u8(RenderOpCode.setBorderRadius);
        _u32(op.nodeId);
        for (var i = 0; i < 4; i++) {
          _f32(op.radii[i]);
        }
      case SetBordersOp():
        _u8(RenderOpCode.setBorders);
        _u32(op.nodeId);
        for (final edge in <BorderEdgeOp>[op.top, op.right, op.bottom, op.left]) {
          _f32(edge.width);
          _u8(edge.style.code);
          _rgba(edge.color);
        }
      case SetClipOp():
        _u8(RenderOpCode.setClip);
        _u32(op.nodeId);
        _bool(op.clipOverflow);
      case SetZIndexOp():
        _u8(RenderOpCode.setZIndex);
        _u32(op.nodeId);
        _i32(op.zIndex);
        _bool(op.hasZIndex);
      case SetLinearGradientOp():
        _u8(RenderOpCode.setLinearGradient);
        _u32(op.nodeId);
        _f32(op.angleDeg);
        _u16(op.stops.length);
        for (final stop in op.stops) {
          _rgba(stop.color);
          if (stop.position != null) {
            _u8(1);
            _f32(stop.position!);
          } else {
            _u8(0);
            _f32(0.0);
          }
        }
      case SetBoxShadowsOp():
        _u8(RenderOpCode.setBoxShadows);
        _u32(op.nodeId);
        _u16(op.shadows.length);
        for (final s in op.shadows) {
          _bool(s.inset);
          _f32(s.offsetX);
          _f32(s.offsetY);
          _f32(s.blur);
          _f32(s.spread);
          _rgba(s.color);
        }
      case SetBackgroundImageOp():
        _u8(RenderOpCode.setBackgroundImage);
        _u32(op.nodeId);
        _str(op.url);
      case SetBackdropFilterOp():
        _u8(RenderOpCode.setBackdropFilter);
        _u32(op.nodeId);
        _f32(op.blurSigma);
      case SetTextContentOp():
        _u8(RenderOpCode.setTextContent);
        _u32(op.nodeId);
        _str(op.text);
        _f32(op.fontSize);
        _f32(op.lineHeight);
        _u16(op.fontWeight);
        _u8(op.fontStyle.code);
        _u8(op.textAlign.code);
        final flags =
            (op.ellipsis ? 1 : 0) |
            (op.nowrap ? 2 : 0) |
            ((op.textDecoration & 0x7) << 2);
        _u8(flags);
        _u32(op.maxLines);
        _rgba(op.color);
        _str(op.fontFamily);
        _f32(op.paddingLeft);
        _f32(op.paddingTop);
        _f32(op.paddingRight);
        _f32(op.paddingBottom);
      case SetRichTextContentOp():
        _u8(RenderOpCode.setRichTextContent);
        _u32(op.nodeId);
        _u16(op.runs.length);
        for (final run in op.runs) {
          _str(run.text);
          _rgba(run.color);
          _f32(run.fontSize);
          _u16(run.fontWeight);
          _u8(run.fontStyle.code);
          _str(run.fontFamily);
          _u8(run.textDecoration);
        }
        _f32(op.lineHeight);
        _u8(op.textAlign.code);
        final flags = (op.ellipsis ? 1 : 0) | (op.nowrap ? 2 : 0);
        _u8(flags);
        _u32(op.maxLines);
        _f32(op.paddingLeft);
        _f32(op.paddingTop);
        _f32(op.paddingRight);
        _f32(op.paddingBottom);
      case SetImagePropsOp():
        _u8(RenderOpCode.setImageProps);
        _u32(op.nodeId);
        _str(op.src);
        _u8(op.mode.code);
      case SetInputPropsOp():
        _u8(RenderOpCode.setInputProps);
        _u32(op.nodeId);
        _str(op.value);
        _str(op.placeholder);
        final flags =
            (op.multiline ? 1 : 0) |
            (op.password ? 2 : 0) |
            (op.disabled ? 4 : 0) |
            (op.focused ? 8 : 0) |
            (op.autoHeight ? 16 : 0) |
            (op.adjustPosition ? 32 : 0);
        _u8(flags);
        _u8(op.inputType);
        _u8(op.confirmType);
        _i32(op.maxLength);
        _f32(op.fontSize);
        _f32(op.lineHeight);
        _rgba(op.color);
        _rgba(op.placeholderColor);
        _f32(op.paddingLeft);
        _f32(op.paddingTop);
        _f32(op.paddingRight);
        _f32(op.paddingBottom);
      case SetScrollPropsOp():
        _u8(RenderOpCode.setScrollProps);
        _u32(op.nodeId);
        final flags =
            (op.scrollX ? 1 : 0) |
            (op.scrollY ? 2 : 0) |
            (op.bounces ? 4 : 0) |
            (op.showScrollbar ? 8 : 0) |
            (op.refresherEnabled ? 16 : 0) |
            (op.refresherTriggered ? 32 : 0) |
            (op.scrollEnabled ? 64 : 0) |
            (op.pagingEnabled ? 128 : 0) |
            (op.fastDeceleration ? 256 : 0) |
            (op.scrollWithAnimation ? 512 : 0);
        _u16(flags);
        _u8(op.refresherDefaultStyle.code);
        _rgba(op.refresherBackground);
        _f32(op.refresherThreshold);
        _f32(op.scrollLeft);
        _f32(op.scrollTop);
        _f32(op.cacheExtent);
        _u32(op.programmaticScrollSeq);
        _u32(op.refresherTriggeredSeq);
        _u32(op.refresherSlotNodeId);
        _f32(op.snapInterval);
      case SetListBuilderPropsOp():
        _u8(RenderOpCode.setListBuilderProps);
        _u32(op.nodeId);
        _u32(op.childCount);
        _f32(op.defaultItemExtent);
      case SetGridPropsOp():
        _u8(RenderOpCode.setGridProps);
        _u32(op.nodeId);
        _u8(op.gridType.code);
        _u32(op.crossAxisCount);
        _f32(op.mainAxisGap);
        _f32(op.crossAxisGap);
      case SetStickyHeaderPropsOp():
        _u8(RenderOpCode.setStickyHeaderProps);
        _u32(op.nodeId);
        _f32(op.offsetTop);
        _bool(op.allowOverlapping);
      case SetSwiperPropsOp():
        _u8(RenderOpCode.setSwiperProps);
        _u32(op.nodeId);
        _u32(op.current);
        final flags =
            (op.vertical ? 1 : 0) |
            (op.circular ? 2 : 0) |
            (op.autoplay ? 4 : 0) |
            (op.indicatorDots ? 8 : 0);
        _u8(flags);
        _u32(op.intervalMs);
        _u32(op.durationMs);
        _rgba(op.indicatorColor);
        _rgba(op.indicatorActiveColor);
        _f32(op.previousMargin);
        _f32(op.nextMargin);
        _u32(op.displayMultipleItems);
        _u32(op.currentSeq);
      case SetDraggableSheetPropsOp():
        _u8(RenderOpCode.setDraggableSheetProps);
        _u32(op.nodeId);
        _f32(op.initialChildSize);
        _f32(op.minChildSize);
        _f32(op.maxChildSize);
        _bool(op.snap);
      case SetHeroPropsOp():
        _u8(RenderOpCode.setHeroProps);
        _u32(op.nodeId);
        _str(op.tag);
      case SetInspectorHighlightOp():
        _u8(RenderOpCode.setInspectorHighlight);
        _u32(op.nodeId);
        _bool(op.visible);
      case TakeSnapshotOp():
        _u8(RenderOpCode.takeSnapshot);
        _u32(op.nodeId);
        _u64(op.requestId);
      case SetTextureIdOp():
        _u8(RenderOpCode.setTextureId);
        _u32(op.nodeId);
        _i64(op.textureId);
      case SetPagePropsOp():
        _u8(RenderOpCode.setPageProps);
        _rgba(op.backgroundColor);
        _rgba(op.backgroundColorTop);
        _rgba(op.backgroundColorBottom);
        _u8(op.backgroundTextStyle);
        var flags = 0;
        if (op.disableScroll) flags |= 1;
        if (op.enablePullDownRefresh) flags |= 2;
        if (op.pullDownRefreshing) flags |= 4;
        _u8(flags);
        _f32(op.onReachBottomDistance);
        _f32(op.scrollToTop);
        _u32(op.scrollToDurationMs);
        _u32(op.scrollToSeq);
        _u32(op.refreshSeq);
    }
  }

  Uint8List toBytes() {
    final bytes = _builder.toBytes();
    final view = ByteData.sublistView(bytes);
    view.setUint32(8, _opCount, Endian.little);
    return bytes;
  }

  void _u8(int v) => _builder.addByte(v & 0xFF);
  void _bool(bool v) => _builder.addByte(v ? 1 : 0);

  void _u16(int v) {
    _scratch.setUint16(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 2));
  }

  void _u32(int v) {
    _scratch.setUint32(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 4));
  }

  void _i32(int v) {
    _scratch.setInt32(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 4));
  }

  void _u64(int v) {
    _scratch.setUint64(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 8));
  }

  void _i64(int v) {
    _scratch.setInt64(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 8));
  }

  void _f32(double v) {
    _scratch.setFloat32(0, v, Endian.little);
    _builder.add(_scratch.buffer.asUint8List(0, 4));
  }

  void _rgba(RgbaColor c) {
    _u8(c.r);
    _u8(c.g);
    _u8(c.b);
    _u8(c.a);
  }

  void _str(String s) {
    final encoded = utf8.encode(s);
    _u32(encoded.length);
    _builder.add(encoded);
  }
}
