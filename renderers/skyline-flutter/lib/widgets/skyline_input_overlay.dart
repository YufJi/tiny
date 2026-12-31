import 'package:flutter/services.dart';
import 'package:flutter/widgets.dart';

import '../protocol/render_ops.dart';

/// Native-keyboard backed Flutter `EditableText` overlay positioned over the
/// currently focused Skyline `<input>` or `<textarea>` `RenderSkylineBox`.
class SkylineInputOverlay extends StatefulWidget {
  const SkylineInputOverlay({
    super.key,
    required this.nodeId,
    required this.rect,
    required this.props,
    required this.onChanged,
    required this.onSubmitted,
    required this.onBlur,
  });

  final int nodeId;
  final Rect rect;
  final SetInputPropsOp props;
  final void Function(int nodeId, String value) onChanged;
  final void Function(int nodeId, String value) onSubmitted;
  final void Function(int nodeId, String value) onBlur;

  @override
  State<SkylineInputOverlay> createState() => _SkylineInputOverlayState();
}

class _SkylineInputOverlayState extends State<SkylineInputOverlay> {
  late final TextEditingController _controller;
  late final FocusNode _focusNode;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(text: widget.props.value);
    _focusNode = FocusNode();
    _focusNode.addListener(_handleFocusChange);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && !_focusNode.hasFocus) {
        _focusNode.requestFocus();
      }
    });
  }

  @override
  void didUpdateWidget(covariant SkylineInputOverlay oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.nodeId != widget.nodeId ||
        (!identical(oldWidget.props, widget.props) &&
            _controller.text != widget.props.value)) {
      _controller.value = TextEditingValue(
        text: widget.props.value,
        selection: TextSelection.collapsed(offset: widget.props.value.length),
      );
    }
  }

  void _handleFocusChange() {
    if (!_focusNode.hasFocus) {
      widget.onBlur(widget.nodeId, _controller.text);
    }
  }

  @override
  void dispose() {
    _focusNode.removeListener(_handleFocusChange);
    _focusNode.dispose();
    _controller.dispose();
    super.dispose();
  }

  TextInputType _resolveKeyboardType(SetInputPropsOp p) {
    if (p.multiline) return TextInputType.multiline;
    switch (p.inputType) {
      case 1: // number
        return TextInputType.number;
      case 2: // digit
        return const TextInputType.numberWithOptions(decimal: true);
      default:
        return p.password ? TextInputType.visiblePassword : TextInputType.text;
    }
  }

  TextInputAction _resolveTextInputAction(SetInputPropsOp p) {
    if (p.multiline && p.confirmType == 5) return TextInputAction.newline;
    switch (p.confirmType) {
      case 1:
        return TextInputAction.send;
      case 2:
        return TextInputAction.search;
      case 3:
        return TextInputAction.next;
      case 4:
        return TextInputAction.go;
      case 5:
        return TextInputAction.newline;
      default:
        return p.multiline ? TextInputAction.newline : TextInputAction.done;
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = widget.props;
    final textColor = Color.fromARGB(p.color.a, p.color.r, p.color.g, p.color.b);
    final double fontSize = p.fontSize > 0 ? p.fontSize : 15.0;
    final double? heightMult = p.lineHeight > 0 ? p.lineHeight / fontSize : null;

    return Positioned(
      left: widget.rect.left,
      top: widget.rect.top,
      width: widget.rect.width,
      height: widget.rect.height,
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          p.paddingLeft,
          p.paddingTop,
          p.paddingRight,
          p.paddingBottom,
        ),
        child: Align(
          alignment: p.multiline ? Alignment.topLeft : Alignment.centerLeft,
          child: EditableText(
            controller: _controller,
            focusNode: _focusNode,
            readOnly: p.disabled,
            obscureText: p.password,
            autocorrect: !p.password,
            enableSuggestions: !p.password,
            keyboardType: _resolveKeyboardType(p),
            textInputAction: _resolveTextInputAction(p),
            maxLines: p.multiline ? null : 1,
            style: TextStyle(color: textColor, fontSize: fontSize, height: heightMult),
            cursorColor: const Color(0xFF07C160),
            backgroundCursorColor: const Color(0xFFCCCCCC),
            onChanged: (String next) {
              String trimmed = next;
              if (p.maxLength > 0 && trimmed.length > p.maxLength) {
                trimmed = trimmed.substring(0, p.maxLength);
                _controller.value = TextEditingValue(
                  text: trimmed,
                  selection: TextSelection.collapsed(offset: trimmed.length),
                );
              }
              widget.onChanged(widget.nodeId, trimmed);
            },
            onSubmitted: (String value) => widget.onSubmitted(widget.nodeId, value),
          ),
        ),
      ),
    );
  }
}
