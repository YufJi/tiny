import Foundation
import JavaScriptCore
import tiny_host_core_ffiFFI

/// Installs Skyline Worklet & direct Skyline Composed-backend host bindings into
/// the mini-program `ServiceEngine` `JSContext`, keeping `ServiceEngine` free of
/// direct `tiny_host_core_ffiFFI` imports.
@MainActor
enum SkylineServiceBridge {
  static func install(in context: JSContext) {
    installWorkletGlobals(in: context)
    installSkylineBackendGlobals(in: context)
  }

  private static func installWorkletGlobals(in context: JSContext) {
    let createShared: @convention(block) (String) -> UInt32 = { initialJson in
      SkylineWorkletGateway.createShared(initialJson: initialJson)
    }
    let getShared: @convention(block) (UInt32) -> String = { sharedId in
      SkylineWorkletGateway.getSharedJson(sharedId: sharedId)
    }
    let setShared: @convention(block) (UInt32, String) -> Void = { sharedId, valueJson in
      SkylineWorkletGateway.setShared(sharedId: sharedId, valueJson: valueJson)
    }
    let startAnim: @convention(block) (UInt32, String) -> Void = { sharedId, specJson in
      SkylineWorkletGateway.startAnimation(sharedId: sharedId, specJson: specJson)
    }
    let cancelAnim: @convention(block) (UInt32) -> Void = { sharedId in
      SkylineWorkletGateway.cancelAnimation(sharedId: sharedId)
    }
    let registerMapper: @convention(block) (UInt32, String, [NSNumber], NSNumber, String, String) -> UInt32 = {
      numericPageId, nodeStrId, depsNums, hashNum, asString, closureJson in
      SkylineWorkletGateway.registerMapper(
        numericPageId: numericPageId,
        nodeStrId: nodeStrId,
        deps: depsNums.map { $0.uint32Value },
        workletHash: hashNum.uint64Value,
        asString: asString,
        closureJson: closureJson
      )
    }
    let unregisterMapper: @convention(block) (UInt32) -> Void = { mapperId in
      SkylineWorkletGateway.unregisterMapper(mapperId: mapperId)
    }
    let registerEventBinding: @convention(block) (UInt32, String, String, NSNumber, String, String) -> Void = {
      numericPageId, nodeStrId, eventName, hashNum, asString, closureJson in
      SkylineWorkletGateway.registerEventBinding(
        numericPageId: numericPageId,
        nodeStrId: nodeStrId,
        eventName: eventName,
        workletHash: hashNum.uint64Value,
        asString: asString,
        closureJson: closureJson
      )
    }
    let unregisterEventBinding: @convention(block) (UInt32, String, String) -> Void = {
      numericPageId, nodeStrId, eventName in
      SkylineWorkletGateway.unregisterEventBinding(
        numericPageId: numericPageId,
        nodeStrId: nodeStrId,
        eventName: eventName
      )
    }

    context.setObject(createShared, forKeyedSubscript: "__tinyWorkletCreateShared" as NSString)
    context.setObject(getShared, forKeyedSubscript: "__tinyWorkletGetShared" as NSString)
    context.setObject(setShared, forKeyedSubscript: "__tinyWorkletSetShared" as NSString)
    context.setObject(startAnim, forKeyedSubscript: "__tinyWorkletStartAnim" as NSString)
    context.setObject(cancelAnim, forKeyedSubscript: "__tinyWorkletCancelAnim" as NSString)
    context.setObject(registerMapper, forKeyedSubscript: "__tinyWorkletRegisterMapper" as NSString)
    context.setObject(unregisterMapper, forKeyedSubscript: "__tinyWorkletUnregisterMapper" as NSString)
    context.setObject(registerEventBinding, forKeyedSubscript: "__tinyWorkletRegisterEventBinding" as NSString)
    context.setObject(unregisterEventBinding, forKeyedSubscript: "__tinyWorkletUnregisterEventBinding" as NSString)
  }

  private static func installSkylineBackendGlobals(in context: JSContext) {
    let applyOps: @convention(block) (String, String) -> Void = { pageId, opsJson in
      SkylineEnginePool.shared.applyOrQueueOps(pageId: pageId, opsJson: opsJson)
    }
    let clearStyles: @convention(block) (String) -> Void = { pageId in
      guard let route = SkylineEnginePool.shared.resolvePageRoute(pageId: pageId) else { return }
      _ = tiny_skyline_page_clear_style_sheets(route.windowId, route.numericPageId)
    }
    let appendStyle: @convention(block) (String, String, String, UInt32) -> Void = { pageId, stylePath, content, scopeId in
      guard let route = SkylineEnginePool.shared.resolvePageRoute(pageId: pageId) else { return }
      skylineWithUtf8Bytes(stylePath) { pPtr, pLen in
        skylineWithUtf8Bytes(content) { cPtr, cLen in
          _ = tiny_skyline_page_append_source_stylesheet(
            route.windowId, route.numericPageId, pPtr, pLen, cPtr, cLen, scopeId
          )
        }
      }
    }
    let flushPage: @convention(block) (String) -> Void = { _ in
      // `tiny_skyline_page_apply_ops_json` already triggers the thread-safe
      // `NativeCallable.listener` `schedule_frame` callback.
    }

    context.setObject(applyOps, forKeyedSubscript: "__tinySkylineApplyOps" as NSString)
    context.setObject(clearStyles, forKeyedSubscript: "__tinySkylineClearStyles" as NSString)
    context.setObject(appendStyle, forKeyedSubscript: "__tinySkylineAppendStyle" as NSString)
    context.setObject(flushPage, forKeyedSubscript: "__tinySkylineFlush" as NSString)
  }
}
