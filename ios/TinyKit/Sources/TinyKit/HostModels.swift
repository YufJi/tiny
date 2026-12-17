import SwiftUI
import UIKit

public struct AppInfo: Identifiable, Decodable, Hashable {
  public let id: String
  public let label: String
  public let title: String
  public let pages: Int
  public let firstPage: String

  public init(id: String, label: String, title: String, pages: Int, firstPage: String) {
    self.id = id
    self.label = label
    self.title = title
    self.pages = pages
    self.firstPage = firstPage
  }
}

public struct NavState: Decodable, Equatable {
  public let custom: Bool
  public let backgroundColor: String
  public let textStyle: String
}

public struct TabBarItemState: Decodable, Identifiable, Equatable {
  public let index: Int
  public let pagePath: String
  public let text: String
  public let iconPath: String?
  public let selectedIconPath: String?
  public let badge: String?
  public let redDot: Bool

  public var id: Int { index }
}

public struct TabBarState: Decodable, Equatable {
  public let visible: Bool
  public let custom: Bool
  public let position: String
  public let color: String
  public let selectedColor: String
  public let backgroundColor: String
  public let borderStyle: String
  public let selectedIndex: Int
  public let items: [TabBarItemState]
}

public struct HostUIState: Decodable, Equatable {
  public let appId: String
  public let pageId: String?
  public let path: String
  public let title: String
  public let canBack: Bool
  public let nav: NavState
  public let tabBar: TabBarState?
}

public struct HostSystemInfo {
  public let screenWidth: CGFloat
  public let screenHeight: CGFloat
  public let pixelRatio: CGFloat
  public let deviceSystem: String
  public let deviceModel: String
  public let language: String
  public let theme: String
  public let safeAreaRect: CGRect
  public let menuButtonRect: CGRect

  public let safeAreaTop: CGFloat
  public let safeAreaBottom: CGFloat

  public var menuButtonTopInset: CGFloat {
    max(0, menuButtonRect.minY - safeAreaTop)
  }

  public var menuButtonTrailingInset: CGFloat {
    max(0, screenWidth - menuButtonRect.maxX)
  }

  public var menuButtonWidth: CGFloat { menuButtonRect.width }
  public var menuButtonHeight: CGFloat { menuButtonRect.height }

  public var menuButton: [String: Any] {
    [
      "width": Double(menuButtonRect.width),
      "height": Double(menuButtonRect.height),
      "top": Double(menuButtonRect.minY),
      "right": Double(menuButtonRect.maxX),
      "bottom": Double(menuButtonRect.maxY),
      "left": Double(menuButtonRect.minX),
    ]
  }

  public static func current() -> HostSystemInfo {
    let screen = UIScreen.main
    let scene = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .first
    let window = scene?.windows.first(where: \.isKeyWindow)
    let bounds = window?.bounds ?? screen.bounds
    let insets = window?.safeAreaInsets ?? .zero
    let statusBarHeight = insets.top > 0
      ? insets.top
      : (scene?.statusBarManager?.statusBarFrame.height ?? 20)
    let language = Locale.preferredLanguages.first?
      .replacingOccurrences(of: "-", with: "_") ?? "en"
    let systemVersion = UIDevice.current.systemVersion

    let safeTop = max(insets.top, statusBarHeight)
    let safeAreaRect = CGRect(
      x: insets.left,
      y: safeTop,
      width: max(0, bounds.width - insets.left - insets.right),
      height: max(0, bounds.height - safeTop - insets.bottom)
    )
    let menuButtonRect = CGRect(
      x: bounds.width - 8 - 87,
      y: statusBarHeight + 4,
      width: 87,
      height: 32
    )

    return HostSystemInfo(
      screenWidth: bounds.width,
      screenHeight: bounds.height,
      pixelRatio: screen.scale,
      deviceSystem: "\(UIDevice.current.systemName) \(systemVersion)",
      deviceModel: UIDevice.current.model,
      language: language,
      theme: "light",
      safeAreaRect: safeAreaRect,
      menuButtonRect: menuButtonRect,
      safeAreaTop: safeTop,
      safeAreaBottom: insets.bottom,
    )
  }

  public func systemInfo(windowWidth: CGFloat, windowHeight: CGFloat) -> [String: Any] {
    [
      "pixelRatio": Double(pixelRatio),
      "windowWidth": Double(windowWidth),
      "windowHeight": Double(windowHeight),
      "screenWidth": Double(screenWidth),
      "screenHeight": Double(screenHeight),
      "statusBarHeight": Double(safeAreaTop),
      "safeArea": [
        "top": Double(safeAreaRect.minY),
        "left": Double(safeAreaRect.minX),
        "right": Double(safeAreaRect.maxX),
        "bottom": Double(safeAreaRect.maxY),
        "width": Double(safeAreaRect.width),
        "height": Double(safeAreaRect.height),
      ],
      "platform": "ios",
      "system": deviceSystem,
      "model": deviceModel,
      "brand": "Apple",
      "language": language,
      "version": "8.0.0",
      "SDKVersion": "3.17.5",
      "theme": theme,
      "host": "WeChat",
      "enableDebug": false,
    ]
  }

  public func payload(appId: String, smoke: Bool) -> [String: Any] {
    [
      "appId": appId,
      "smoke": smoke,
      "system": systemInfo(windowWidth: screenWidth, windowHeight: screenHeight),
      "menuButton": menuButton,
    ]
  }

  public func jsonString(appId: String, smoke: Bool) -> String {
    let value = payload(appId: appId, smoke: smoke)
    guard
      let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]),
      let text = String(data: data, encoding: .utf8)
    else {
      return "{}"
    }
    return text
  }
}

extension Color {
  init(hex: String, fallback: Color = .black) {
    var value = hex.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
    if value.hasPrefix("#") {
      value.removeFirst()
    }
    if value.count == 3 {
      value = value.map { "\($0)\($0)" }.joined()
    }
    guard value.count == 6, let number = UInt64(value, radix: 16) else {
      self = fallback
      return
    }
    let red = Double((number >> 16) & 0xff) / 255
    let green = Double((number >> 8) & 0xff) / 255
    let blue = Double(number & 0xff) / 255
    self.init(.sRGB, red: red, green: green, blue: blue, opacity: 1)
  }
}


public enum HostDebug {
  public static let directory: URL = {
    let arguments = ProcessInfo.processInfo.arguments
    if let index = arguments.firstIndex(of: "-TINY_RESULT_DIR"), index + 1 < arguments.count {
      return URL(fileURLWithPath: arguments[index + 1], isDirectory: true)
    }
    if let value = ProcessInfo.processInfo.environment["TINY_RESULT_DIR"], !value.isEmpty {
      return URL(fileURLWithPath: value, isDirectory: true)
    }
    return FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
      ?? FileManager.default.temporaryDirectory
  }()

  public static let runId: String = {
    let arguments = ProcessInfo.processInfo.arguments
    if let index = arguments.firstIndex(of: "-TINY_RUN_ID"), index + 1 < arguments.count {
      return arguments[index + 1]
    }
    return String(Int(Date().timeIntervalSince1970 * 1000))
  }()

  public static func log(_ message: String) {
    let line = "[tiny ios] \(message)\n"
    FileHandle.standardError.write(Data(line.utf8))
    do {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      let file = directory.appendingPathComponent("tiny-host.log")
      if let handle = try? FileHandle(forWritingTo: file) {
        handle.seekToEndOfFile()
        handle.write(Data(line.utf8))
        try? handle.close()
      } else {
        try Data(line.utf8).write(to: file)
      }
    } catch {
      // Logging must never affect the host.
    }
  }

  public static func writeResult(_ value: [String: Any], name: String) {
    guard let data = try? JSONSerialization.data(
      withJSONObject: value,
      options: [.prettyPrinted, .sortedKeys]
    ) else {
      return
    }
    do {
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      try data.write(to: directory.appendingPathComponent(name))
    } catch {
      log("could not write \(name): \(error.localizedDescription)")
    }
  }
}
