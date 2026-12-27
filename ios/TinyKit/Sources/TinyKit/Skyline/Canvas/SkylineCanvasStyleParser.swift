import CoreGraphics
import Foundation
import UIKit

/// Pure CSS font-size and color parser for Skyline `<canvas>` 2D command streams.
enum SkylineCanvasStyleParser {
  static func parseFontSize(_ font: String) -> CGFloat {
    if let range = font.range(of: #"(\d+(?:\.\d+)?)px"#, options: [.regularExpression, .caseInsensitive]) {
      let token = font[range].dropLast(2)
      if let val = Double(token), val > 0 { return CGFloat(val) }
    }
    return 14.0
  }

  static func parseColor(_ raw: String) -> UIColor {
    let s = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    if s.hasPrefix("#") {
      let hex = String(s.dropFirst())
      if hex.count == 3, let val = UInt32(hex, radix: 16) {
        let r = ((val >> 8) & 0xf) * 17
        let g = ((val >> 4) & 0xf) * 17
        let b = (val & 0xf) * 17
        return UIColor(
          red: CGFloat(r) / 255.0,
          green: CGFloat(g) / 255.0,
          blue: CGFloat(b) / 255.0,
          alpha: 1.0
        )
      }
      if hex.count == 6, let val = UInt32(hex, radix: 16) {
        return UIColor(
          red: CGFloat((val >> 16) & 0xff) / 255.0,
          green: CGFloat((val >> 8) & 0xff) / 255.0,
          blue: CGFloat(val & 0xff) / 255.0,
          alpha: 1.0
        )
      }
    }
    if s.hasPrefix("rgb(") || s.hasPrefix("rgba("),
       let open = s.firstIndex(of: "("),
       let close = s.lastIndex(of: ")") {
      let parts = s[s.index(after: open)..<close].split(separator: ",").compactMap {
        Double($0.trimmingCharacters(in: .whitespaces))
      }
      if parts.count >= 3 {
        let a = parts.count >= 4 ? parts[3] : 1.0
        return UIColor(
          red: CGFloat(max(0, min(255, parts[0]))) / 255.0,
          green: CGFloat(max(0, min(255, parts[1]))) / 255.0,
          blue: CGFloat(max(0, min(255, parts[2]))) / 255.0,
          alpha: CGFloat(max(0, min(1, a)))
        )
      }
    }
    return .black
  }
}
