import Foundation
import SwiftUI
import UIKit

@MainActor
public final class TinyProgram: ObservableObject {
  public let app: AppInfo
  let smoke: Bool
  public let systemInfo: HostSystemInfo
  let runtimeRoot: URL
  let appRoot: URL

  @Published public private(set) var uiState: HostUIState?
  @Published public private(set) var loading = true
  @Published public private(set) var errorMessage: String?
  @Published public private(set) var exitRequested = false

  private var nativeRuntime: HostCoreRuntime?
  private var nativeContainer: UIView?
  private var started = false
  private var closed = false
  private var lastVisible = true
  private var viewportSize: CGSize = .zero

  public var isClosed: Bool { closed }

  public init(app: AppInfo, runtimeRoot: URL, appRoot: URL, smoke: Bool = false) {
    self.app = app
    self.smoke = smoke
    self.systemInfo = HostSystemInfo.current()
    self.runtimeRoot = runtimeRoot
    self.appRoot = appRoot
  }

  /// Use the runtime assets bundled with TinyKit and the host-provided app
  /// directory (`apps/<id>/...`).
  public convenience init(app: AppInfo, appRoot: URL, smoke: Bool = false) {
    self.init(
      app: app,
      runtimeRoot: TinyRuntimeAssets.runtimeRoot,
      appRoot: appRoot,
      smoke: smoke
    )
  }

  public func makeNativeView() -> UIView {
    if let nativeContainer {
      if nativeContainer.superview != nil {
        nativeContainer.removeFromSuperview()
      }
      return nativeContainer
    }
    let container = HostViewportView()
    container.backgroundColor = .white
    container.onViewportChange = { [weak self] size in
      self?.updateViewport(size)
    }
    nativeContainer = container
    startIfNeeded()
    return container
  }

  public func startIfNeeded() {
    guard !started, !closed else { return }
    started = true
    guard let container = nativeContainer else { return }
    let runtime = HostCoreRuntime(
      app: app,
      runtimeRoot: runtimeRoot,
      appRoot: appRoot,
      container: container,
      smoke: smoke,
      hostInfo: systemInfo,
      viewportSize: viewportSize
    )
    nativeRuntime = runtime
    runtime.onExitRequest = { [weak self] in self?.requestExit() }
    runtime.onRestartRequest = { [weak self] in self?.restart() }
    runtime.onUIState = { [weak self] state in
      self?.uiState = state
      self?.loading = false
      let system = self?.nativeRuntime?.systemSnapshot ?? [:]
      if self?.smoke == true {
        HostDebug.writeResult([
          "appId": self?.app.id ?? "",
          "runId": HostDebug.runId,
          "title": state.title,
          "path": state.path,
          "pageId": state.pageId ?? "",
          "canBack": state.canBack,
          "tabBar": state.tabBar == nil ? "none" : "visible",
          "system": system,
        ], name: "ui-state.json")
      }
    }
    runtime.onReady = { [weak self] _ in
      guard let self else { return }
      self.loading = false
    }
    runtime.onError = { [weak self] message in
      self?.reportError(message)
    }
    do {
      try runtime.start()
    } catch {
      reportError((error as? LocalizedError)?.errorDescription ?? error.localizedDescription)
    }
  }

  public func back() {
    nativeRuntime?.back()
  }

  private func updateViewport(_ size: CGSize) {
    guard size.width > 0, size.height > 0 else { return }
    viewportSize = size
    nativeRuntime?.updateWindowSize(width: size.width, height: size.height)
  }

  public func switchTab(_ index: Int) {
    nativeRuntime?.switchTab(index: index)
  }

  public func setVisible(_ visible: Bool) {
    guard !closed else { return }
    guard visible != lastVisible else { return }
    lastVisible = visible
    nativeRuntime?.setVisible(visible)
  }

  public func loadAssetImage(_ path: String) -> UIImage? {
    var relative = path
    if relative.hasPrefix("/") { relative.removeFirst() }
    let url = appRoot.appendingPathComponent("apps/\(app.id)/assets/\(relative)")
    return UIImage(contentsOfFile: url.path)
  }

  public func requestExit() {
    exitRequested = true
  }

  public func restart() {
    guard !closed else { return }
    nativeRuntime?.close()
    nativeRuntime = nil
    nativeContainer?.removeFromSuperview()
    nativeContainer = nil
    started = false
    _ = makeNativeView()
  }

  public func close() {
    guard !closed else { return }
    closed = true
    nativeRuntime?.close()
    nativeRuntime = nil
    nativeContainer?.removeFromSuperview()
    nativeContainer = nil
  }

  private func reportError(_ message: String) {
    HostDebug.log("native host error: \(message)")
    if smoke {
      HostDebug.writeResult([
        "appId": app.id,
        "runId": HostDebug.runId,
        "error": message,
      ], name: "error.json")
    }
    errorMessage = message
    loading = false
  }
}

private final class HostViewportView: UIView {
  var onViewportChange: ((CGSize) -> Void)?
  private var lastReportedSize: CGSize = .zero

  override func layoutSubviews() {
    super.layoutSubviews()
    let size = bounds.size
    guard size.width > 0, size.height > 0, size != lastReportedSize else { return }
    lastReportedSize = size
    onViewportChange?(size)
  }
}
