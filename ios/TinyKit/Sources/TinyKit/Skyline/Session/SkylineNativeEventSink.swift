import Foundation

/// Narrow receiver implemented by `SkylineRenderSurface` so `SkylineWindowSession`
/// dispatches Flutter `dart:ffi` events without depending on concrete surface internals.
@MainActor
protocol SkylineNativeEventSink: AnyObject {
  func handleNativeEvent(
    windowId: UInt32,
    numericPageId: UInt32,
    numericNodeId: UInt32,
    eventKind: UInt32,
    payloadData: Data
  )
}
