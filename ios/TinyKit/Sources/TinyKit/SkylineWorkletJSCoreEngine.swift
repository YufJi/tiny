import Foundation
import JavaScriptCore
import tiny_host_core_ffiFFI

/// Independent `JavaScriptCore` context running compiled `'worklet'` functions
/// synchronously on the Flutter UI thread (ADR-0036 Phase 3).
///
/// Uses Apple's system `JSGlobalContextCreate` so Worklet closures run with native
/// iOS JIT performance and zero extra binary size, completely isolated from the
/// mini-program JS service thread.
final class SkylineWorkletJSCoreEngine: @unchecked Sendable {
  private let lock = NSLock()
  private var jsContext: JSGlobalContextRef?

  init() {
    let ctx = JSGlobalContextCreate(nil)
    self.jsContext = ctx
    if let ctx {
      let bootstrap = """
        globalThis._WORKLET = true;
        globalThis.__tinyWorkletCache = Object.create(null);
        globalThis.__tinyEvalWorklet = function(hash, code, closureJson) {
          var fn = globalThis.__tinyWorkletCache[hash];
          if (!fn) {
            fn = new Function('jsThis', 'return (' + code + ').call(jsThis);');
            globalThis.__tinyWorkletCache[hash] = fn;
          }
          var closure = closureJson ? JSON.parse(closureJson) : {};
          var result = fn({ _closure: closure });
          return result && typeof result === 'object' ? JSON.stringify(result) : '';
        };
        """
      let script = JSStringCreateWithUTF8CString(bootstrap)
      defer { JSStringRelease(script) }
      JSEvaluateScript(ctx, script, nil, nil, 0, nil)
    }
  }

  deinit {
    dispose()
  }

  func dispose() {
    lock.lock()
    defer { lock.unlock() }
    if let ctx = jsContext {
      JSGlobalContextRelease(ctx)
      jsContext = nil
    }
  }

  func evaluate(hash: UInt64, code: String, closureJson: String) -> String? {
    lock.lock()
    defer { lock.unlock() }
    guard let ctx = jsContext else { return nil }

    let global = JSContextGetGlobalObject(ctx)
    let fnName = JSStringCreateWithUTF8CString("__tinyEvalWorklet")
    defer { JSStringRelease(fnName) }
    let fnVal = JSObjectGetProperty(ctx, global, fnName, nil)
    guard let fnVal, JSValueIsObject(ctx, fnVal),
          let fnObj = JSValueToObject(ctx, fnVal, nil),
          JSObjectIsFunction(ctx, fnObj)
    else { return nil }

    let hashStr = JSStringCreateWithUTF8CString(String(hash))
    let codeStr = JSStringCreateWithUTF8CString(code)
    let closureStr = JSStringCreateWithUTF8CString(closureJson)
    defer {
      JSStringRelease(hashStr)
      JSStringRelease(codeStr)
      JSStringRelease(closureStr)
    }

    var args: [JSValueRef?] = [
      JSValueMakeString(ctx, hashStr),
      JSValueMakeString(ctx, codeStr),
      JSValueMakeString(ctx, closureStr),
    ]
    var exception: JSValueRef?
    let result = JSObjectCallAsFunction(ctx, fnObj, global, 3, &args, &exception)
    guard exception == nil, let result, JSValueIsString(ctx, result) else {
      return nil
    }
    let outJsStr = JSValueToStringCopy(ctx, result, nil)
    defer { JSStringRelease(outJsStr) }
    let maxSize = JSStringGetMaximumUTF8CStringSize(outJsStr)
    var buf = [CChar](repeating: 0, count: maxSize)
    let written = JSStringGetUTF8CString(outJsStr, &buf, maxSize)
    guard written > 1 else { return nil }
    return String(cString: buf)
  }
}

/// C ABI trampoline passed to `tiny_skyline_worklet_register_eval_callback`.
func skylineWorkletEvalTrampoline(
  workletHash: UInt64,
  codePtr: UnsafePointer<UInt8>?,
  codeLen: Int,
  closurePtr: UnsafePointer<UInt8>?,
  closureLen: Int,
  outPtr: UnsafeMutablePointer<UnsafeMutablePointer<UInt8>?>?,
  outLen: UnsafeMutablePointer<Int>?,
  userData: UnsafeMutableRawPointer?
) -> Int32 {
  guard let userData, let outPtr, let outLen else {
    return TINY_SKYLINE_ERR_INVALID_ARG
  }
  let engine = Unmanaged<SkylineWorkletJSCoreEngine>.fromOpaque(userData).takeUnretainedValue()
  let code = (codePtr != nil && codeLen > 0)
    ? String(decoding: Data(bytes: codePtr!, count: codeLen), as: UTF8.self)
    : ""
  let closure = (closurePtr != nil && closureLen > 0)
    ? String(decoding: Data(bytes: closurePtr!, count: closureLen), as: UTF8.self)
    : "{}"

  guard let resultJson = engine.evaluate(hash: workletHash, code: code, closureJson: closure),
        !resultJson.isEmpty
  else {
    outPtr.pointee = nil
    outLen.pointee = 0
    return TINY_SKYLINE_ERR_DECODE
  }
  let bytes = Array(resultJson.utf8)
  guard let nativeBuf = tiny_skyline_alloc_zeroed(bytes.count) else {
    return TINY_SKYLINE_ERR_LOCK
  }
  bytes.withUnsafeBufferPointer { src in
    if let base = src.baseAddress {
      nativeBuf.initialize(from: base, count: bytes.count)
    }
  }
  outPtr.pointee = nativeBuf
  outLen.pointee = bytes.count
  return TINY_SKYLINE_OK
}
