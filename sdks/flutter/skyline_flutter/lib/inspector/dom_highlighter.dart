import 'package:flutter/widgets.dart';

/// DevTools WXML element inspection badge drawn above the highlighted Skyline node.
class DomHighLighterOverlay extends StatelessWidget {
  const DomHighLighterOverlay({
    super.key,
    required this.nodeId,
    required this.rect,
  });

  final int nodeId;
  final Rect rect;

  @override
  Widget build(BuildContext context) {
    final String label = '#$nodeId  ${rect.width.round()}×${rect.height.round()}';
    final double badgeTop = rect.top >= 22 ? rect.top - 20 : rect.bottom + 2;
    return IgnorePointer(
      child: Stack(
        children: <Widget>[
          Positioned(
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            child: DecoratedBox(
              decoration: BoxDecoration(
                color: const Color(0x3342A5F5),
                border: Border.all(color: const Color(0xFF1E88E5), width: 1.5),
              ),
            ),
          ),
          Positioned(
            left: rect.left.clamp(0.0, 260.0),
            top: badgeTop,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              decoration: BoxDecoration(
                color: const Color(0xE61F2937),
                borderRadius: BorderRadius.circular(3),
              ),
              child: Text(
                label,
                style: const TextStyle(
                  color: Color(0xFFFFFFFF),
                  fontSize: 10,
                  height: 1.2,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
