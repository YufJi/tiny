import 'dart:convert';
import 'dart:typed_data';

import 'render_op_types.dart';
import 'render_ops.dart';

/// Zero-copy `ByteData` decoder for a `RenderOp` v1 byte batch.
class RenderOpDecoder {
  RenderOpDecoder(this._bytes) : _data = ByteData.sublistView(_bytes) {
    if (_bytes.length < renderOpHeaderBytes) {
      throw const RenderOpFormatException('truncated RenderOp header');
    }
    for (var i = 0; i < 4; i++) {
      if (_bytes[i] != renderOpMagic[i]) {
        throw const RenderOpFormatException('invalid RenderOp magic');
      }
    }
    final version = _data.getUint16(4, Endian.little);
    if (version != renderOpVersion) {
      throw RenderOpFormatException('unsupported RenderOp version: $version');
    }
    _remainingOps = _data.getUint32(8, Endian.little);
    _offset = renderOpHeaderBytes;
  }

  final Uint8List _bytes;
  final ByteData _data;
  int _offset = 0;
  int _remainingOps = 0;

  static List<RenderOp> decodeAll(Uint8List bytes) {
    final decoder = RenderOpDecoder(bytes);
    final ops = <RenderOp>[];
    while (true) {
      final op = decoder.nextOp();
      if (op == null) break;
      ops.add(op);
    }
    if (decoder._offset != bytes.length) {
      throw RenderOpFormatException(
        '${bytes.length - decoder._offset} trailing bytes after op_count',
      );
    }
    return ops;
  }

  RenderOp? nextOp() {
    if (_remainingOps == 0) return null;
    _remainingOps -= 1;
    final code = _u8();
    switch (code) {
      case RenderOpCode.createNode:
        final nodeId = _u32();
        final rawKind = _u8();
        final kind = RenderNodeKind.fromCode(rawKind);
        if (kind == null) {
          throw RenderOpFormatException('invalid RenderNodeKind: $rawKind');
        }
        return CreateNodeOp(nodeId: nodeId, kind: kind);
      case RenderOpCode.disposeNode:
        return DisposeNodeOp(nodeId: _u32());
      case RenderOpCode.setRoot:
        return SetRootOp(nodeId: _u32());
      case RenderOpCode.appendChild:
        return AppendChildOp(parent: _u32(), child: _u32());
      case RenderOpCode.insertBefore:
        return InsertBeforeOp(parent: _u32(), child: _u32(), before: _u32());
      case RenderOpCode.removeChild:
        return RemoveChildOp(parent: _u32(), child: _u32());
      case RenderOpCode.moveChild:
        return MoveChildOp(parent: _u32(), child: _u32(), before: _u32());
      case RenderOpCode.markLayoutDirty:
        return MarkLayoutDirtyOp(nodeId: _u32());
      case RenderOpCode.setVisibility:
        final nodeId = _u32();
        final visible = _bool();
        final rawPe = _u8();
        final pe = PointerEventsMode.fromCode(rawPe);
        if (pe == null) {
          throw RenderOpFormatException('invalid pointer_events: $rawPe');
        }
        return SetVisibilityOp(nodeId: nodeId, visible: visible, pointerEvents: pe);
      case RenderOpCode.setOpacity:
        return SetOpacityOp(nodeId: _u32(), opacity: _f32());
      case RenderOpCode.setTransform:
        final nodeId = _u32();
        final matrix = <double>[_f32(), _f32(), _f32(), _f32(), _f32(), _f32()];
        return SetTransformOp(nodeId: nodeId, matrix: matrix);
      case RenderOpCode.setBackgroundColor:
        return SetBackgroundColorOp(nodeId: _u32(), color: _rgba());
      case RenderOpCode.setBorderRadius:
        return SetBorderRadiusOp(
          nodeId: _u32(),
          radii: <double>[_f32(), _f32(), _f32(), _f32()],
        );
      case RenderOpCode.setBorders:
        return SetBordersOp(
          nodeId: _u32(),
          top: _borderEdge(),
          right: _borderEdge(),
          bottom: _borderEdge(),
          left: _borderEdge(),
        );
      case RenderOpCode.setClip:
        return SetClipOp(nodeId: _u32(), clipOverflow: _bool());
      case RenderOpCode.setZIndex:
        return SetZIndexOp(nodeId: _u32(), zIndex: _i32(), hasZIndex: _bool());
      case RenderOpCode.setLinearGradient:
        final nodeId = _u32();
        final angleDeg = _f32();
        final count = _u16();
        final stops = <GradientStopOp>[];
        for (var i = 0; i < count; i++) {
          final color = _rgba();
          final hasPos = _bool();
          final pos = _f32();
          stops.add(GradientStopOp(color: color, position: hasPos ? pos : null));
        }
        return SetLinearGradientOp(nodeId: nodeId, angleDeg: angleDeg, stops: stops);
      case RenderOpCode.setBoxShadows:
        final nodeId = _u32();
        final count = _u16();
        final shadows = <BoxShadowOp>[];
        for (var i = 0; i < count; i++) {
          shadows.add(
            BoxShadowOp(
              inset: _bool(),
              offsetX: _f32(),
              offsetY: _f32(),
              blur: _f32(),
              spread: _f32(),
              color: _rgba(),
            ),
          );
        }
        return SetBoxShadowsOp(nodeId: nodeId, shadows: shadows);
      case RenderOpCode.setBackgroundImage:
        return SetBackgroundImageOp(nodeId: _u32(), url: _str());
      case RenderOpCode.setBackdropFilter:
        return SetBackdropFilterOp(nodeId: _u32(), blurSigma: _f32());
      case RenderOpCode.setTextContent:
        final nodeId = _u32();
        final text = _str();
        final fontSize = _f32();
        final lineHeight = _f32();
        final fontWeight = _u16();
        final rawStyle = _u8();
        final fontStyle = TextFontStyle.fromCode(rawStyle);
        if (fontStyle == null) {
          throw RenderOpFormatException('invalid font_style: $rawStyle');
        }
        final rawAlign = _u8();
        final textAlign = TextAlignKind.fromCode(rawAlign);
        if (textAlign == null) {
          throw RenderOpFormatException('invalid text_align: $rawAlign');
        }
        final flags = _u8();
        final maxLines = _u32();
        final color = _rgba();
        final fontFamily = _str();
        final paddingLeft = _f32();
        final paddingTop = _f32();
        final paddingRight = _f32();
        final paddingBottom = _f32();
        return SetTextContentOp(
          nodeId: nodeId,
          text: text,
          fontSize: fontSize,
          lineHeight: lineHeight,
          fontWeight: fontWeight,
          fontStyle: fontStyle,
          textAlign: textAlign,
          ellipsis: (flags & 1) != 0,
          nowrap: (flags & 2) != 0,
          maxLines: maxLines,
          color: color,
          fontFamily: fontFamily,
          paddingLeft: paddingLeft,
          paddingTop: paddingTop,
          paddingRight: paddingRight,
          paddingBottom: paddingBottom,
          textDecoration: (flags >> 2) & 0x7,
        );
      case RenderOpCode.setRichTextContent:
        final nodeId = _u32();
        final count = _u16();
        final runs = <RichTextRunOp>[];
        for (var i = 0; i < count; i++) {
          final text = _str();
          final color = _rgba();
          final fontSize = _f32();
          final fontWeight = _u16();
          final rawStyle = _u8();
          final fontStyle = TextFontStyle.fromCode(rawStyle);
          if (fontStyle == null) {
            throw RenderOpFormatException('invalid font_style: $rawStyle');
          }
          final fontFamily = _str();
          final textDecoration = _u8();
          runs.add(
            RichTextRunOp(
              text: text,
              color: color,
              fontSize: fontSize,
              fontWeight: fontWeight,
              fontStyle: fontStyle,
              fontFamily: fontFamily,
              textDecoration: textDecoration,
            ),
          );
        }
        final lineHeight = _f32();
        final rawAlign = _u8();
        final textAlign = TextAlignKind.fromCode(rawAlign);
        if (textAlign == null) {
          throw RenderOpFormatException('invalid text_align: $rawAlign');
        }
        final flags = _u8();
        final maxLines = _u32();
        final paddingLeft = _f32();
        final paddingTop = _f32();
        final paddingRight = _f32();
        final paddingBottom = _f32();
        return SetRichTextContentOp(
          nodeId: nodeId,
          runs: runs,
          lineHeight: lineHeight,
          textAlign: textAlign,
          ellipsis: (flags & 1) != 0,
          nowrap: (flags & 2) != 0,
          maxLines: maxLines,
          paddingLeft: paddingLeft,
          paddingTop: paddingTop,
          paddingRight: paddingRight,
          paddingBottom: paddingBottom,
        );
      case RenderOpCode.setImageProps:
        final nodeId = _u32();
        final src = _str();
        final rawMode = _u8();
        final mode = ImageResizeMode.fromCode(rawMode);
        if (mode == null) {
          throw RenderOpFormatException('invalid image mode: $rawMode');
        }
        return SetImagePropsOp(nodeId: nodeId, src: src, mode: mode);
      case RenderOpCode.setInputProps:
        final nodeId = _u32();
        final value = _str();
        final placeholder = _str();
        final flags = _u8();
        final inputType = _u8();
        final confirmType = _u8();
        final maxLength = _i32();
        final fontSize = _f32();
        final lineHeight = _f32();
        final color = _rgba();
        final placeholderColor = _rgba();
        final paddingLeft = _f32();
        final paddingTop = _f32();
        final paddingRight = _f32();
        final paddingBottom = _f32();
        return SetInputPropsOp(
          nodeId: nodeId,
          value: value,
          placeholder: placeholder,
          multiline: (flags & 1) != 0,
          password: (flags & 2) != 0,
          disabled: (flags & 4) != 0,
          focused: (flags & 8) != 0,
          autoHeight: (flags & 16) != 0,
          adjustPosition: (flags & 32) != 0,
          inputType: inputType,
          confirmType: confirmType,
          maxLength: maxLength,
          fontSize: fontSize,
          lineHeight: lineHeight,
          color: color,
          placeholderColor: placeholderColor,
          paddingLeft: paddingLeft,
          paddingTop: paddingTop,
          paddingRight: paddingRight,
          paddingBottom: paddingBottom,
        );
      case RenderOpCode.setScrollProps:
        final nodeId = _u32();
        final flags = _u16();
        final rawRefStyle = _u8();
        final refresherDefaultStyle = RefresherDefaultStyle.fromCode(rawRefStyle);
        if (refresherDefaultStyle == null) {
          throw RenderOpFormatException('invalid refresher_default_style: $rawRefStyle');
        }
        final refresherBackground = _rgba();
        final refresherThreshold = _f32();
        final scrollLeft = _f32();
        final scrollTop = _f32();
        final cacheExtent = _f32();
        final programmaticScrollSeq = _u32();
        final refresherTriggeredSeq = _u32();
        final refresherSlotNodeId = _u32();
        final snapInterval = _f32();
        return SetScrollPropsOp(
          nodeId: nodeId,
          scrollX: (flags & 1) != 0,
          scrollY: (flags & 2) != 0,
          bounces: (flags & 4) != 0,
          showScrollbar: (flags & 8) != 0,
          refresherEnabled: (flags & 16) != 0,
          refresherTriggered: (flags & 32) != 0,
          scrollEnabled: (flags & 64) != 0,
          pagingEnabled: (flags & 128) != 0,
          fastDeceleration: (flags & 256) != 0,
          scrollWithAnimation: (flags & 512) != 0,
          refresherDefaultStyle: refresherDefaultStyle,
          refresherBackground: refresherBackground,
          refresherThreshold: refresherThreshold,
          scrollLeft: scrollLeft,
          scrollTop: scrollTop,
          cacheExtent: cacheExtent,
          programmaticScrollSeq: programmaticScrollSeq,
          refresherTriggeredSeq: refresherTriggeredSeq,
          refresherSlotNodeId: refresherSlotNodeId,
          snapInterval: snapInterval,
        );
      case RenderOpCode.setListBuilderProps:
        return SetListBuilderPropsOp(
          nodeId: _u32(),
          childCount: _u32(),
          defaultItemExtent: _f32(),
        );
      case RenderOpCode.setGridProps:
        final nodeId = _u32();
        final rawType = _u8();
        final gridType = GridLayoutKind.fromCode(rawType);
        if (gridType == null) {
          throw RenderOpFormatException('invalid grid_type: $rawType');
        }
        return SetGridPropsOp(
          nodeId: nodeId,
          gridType: gridType,
          crossAxisCount: _u32(),
          mainAxisGap: _f32(),
          crossAxisGap: _f32(),
        );
      case RenderOpCode.setStickyHeaderProps:
        return SetStickyHeaderPropsOp(
          nodeId: _u32(),
          offsetTop: _f32(),
          allowOverlapping: _bool(),
        );
      case RenderOpCode.setSwiperProps:
        final nodeId = _u32();
        final current = _u32();
        final flags = _u8();
        final intervalMs = _u32();
        final durationMs = _u32();
        final indicatorColor = _rgba();
        final indicatorActiveColor = _rgba();
        final previousMargin = _f32();
        final nextMargin = _f32();
        final displayMultipleItems = _u32();
        final currentSeq = _u32();
        return SetSwiperPropsOp(
          nodeId: nodeId,
          current: current,
          vertical: (flags & 1) != 0,
          circular: (flags & 2) != 0,
          autoplay: (flags & 4) != 0,
          indicatorDots: (flags & 8) != 0,
          intervalMs: intervalMs,
          durationMs: durationMs,
          indicatorColor: indicatorColor,
          indicatorActiveColor: indicatorActiveColor,
          previousMargin: previousMargin,
          nextMargin: nextMargin,
          displayMultipleItems: displayMultipleItems,
          currentSeq: currentSeq,
        );
      case RenderOpCode.setDraggableSheetProps:
        return SetDraggableSheetPropsOp(
          nodeId: _u32(),
          initialChildSize: _f32(),
          minChildSize: _f32(),
          maxChildSize: _f32(),
          snap: _bool(),
        );
      case RenderOpCode.setHeroProps:
        return SetHeroPropsOp(nodeId: _u32(), tag: _str());
      case RenderOpCode.setInspectorHighlight:
        return SetInspectorHighlightOp(nodeId: _u32(), visible: _bool());
      case RenderOpCode.takeSnapshot:
        return TakeSnapshotOp(nodeId: _u32(), requestId: _u64());
      case RenderOpCode.setTextureId:
        return SetTextureIdOp(nodeId: _u32(), textureId: _i64());
      case RenderOpCode.setPageProps:
        final bg = _rgba();
        final bgTop = _rgba();
        final bgBottom = _rgba();
        final textStyle = _u8();
        final flags = _u8();
        final reachBottomDist = _f32();
        final scrollToTop = _f32();
        final scrollToDurationMs = _u32();
        final scrollToSeq = _u32();
        final refreshSeq = _u32();
        return SetPagePropsOp(
          backgroundColor: bg,
          backgroundColorTop: bgTop,
          backgroundColorBottom: bgBottom,
          backgroundTextStyle: textStyle,
          disableScroll: (flags & 1) != 0,
          enablePullDownRefresh: (flags & 2) != 0,
          pullDownRefreshing: (flags & 4) != 0,
          onReachBottomDistance: reachBottomDist,
          scrollToTop: scrollToTop,
          scrollToDurationMs: scrollToDurationMs,
          scrollToSeq: scrollToSeq,
          refreshSeq: refreshSeq,
        );
      default:
        throw RenderOpFormatException('unknown RenderOp opcode: 0x${code.toRadixString(16)}');
    }
  }

  void _ensure(int n) {
    if (_offset + n > _bytes.length) {
      throw RenderOpFormatException('truncated RenderOp stream at $_offset (needed $n bytes)');
    }
  }

  int _u8() {
    _ensure(1);
    final v = _bytes[_offset];
    _offset += 1;
    return v;
  }

  bool _bool() => _u8() != 0;

  int _u16() {
    _ensure(2);
    final v = _data.getUint16(_offset, Endian.little);
    _offset += 2;
    return v;
  }

  int _u32() {
    _ensure(4);
    final v = _data.getUint32(_offset, Endian.little);
    _offset += 4;
    return v;
  }

  int _i32() {
    _ensure(4);
    final v = _data.getInt32(_offset, Endian.little);
    _offset += 4;
    return v;
  }

  int _u64() {
    _ensure(8);
    final v = _data.getUint64(_offset, Endian.little);
    _offset += 8;
    return v;
  }

  int _i64() {
    _ensure(8);
    final v = _data.getInt64(_offset, Endian.little);
    _offset += 8;
    return v;
  }

  double _f32() {
    _ensure(4);
    final v = _data.getFloat32(_offset, Endian.little);
    _offset += 4;
    return v;
  }

  RgbaColor _rgba() {
    _ensure(4);
    final c = RgbaColor(
      _bytes[_offset],
      _bytes[_offset + 1],
      _bytes[_offset + 2],
      _bytes[_offset + 3],
    );
    _offset += 4;
    return c;
  }

  String _str() {
    final len = _u32();
    _ensure(len);
    final slice = Uint8List.sublistView(_bytes, _offset, _offset + len);
    _offset += len;
    try {
      return utf8.decode(slice);
    } on FormatException catch (e) {
      throw RenderOpFormatException('invalid UTF-8 string: ${e.message}');
    }
  }

  BorderEdgeOp _borderEdge() {
    final width = _f32();
    final rawStyle = _u8();
    final style = BorderLineStyle.fromCode(rawStyle);
    if (style == null) {
      throw RenderOpFormatException('invalid border_style: $rawStyle');
    }
    final color = _rgba();
    return BorderEdgeOp(width: width, style: style, color: color);
  }
}
