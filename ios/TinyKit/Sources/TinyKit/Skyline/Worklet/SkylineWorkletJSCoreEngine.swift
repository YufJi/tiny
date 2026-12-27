import Foundation
import JavaScriptCore
import tiny_host_core_ffiFFI

/// Independent `JavaScriptCore` context running compiled `'worklet'` functions
/// synchronously on the Flutter UI thread (ADR-0036 Phase 3).
final class SkylineWorkletJSCoreEngine: @unchecked Sendable {
  private let lock = NSLock()
  private var jsContext: JSGlobalContextRef?
  private var evalFnName: JSStringRef?

  init() {
    let ctx = JSGlobalContextCreate(nil)
    self.jsContext = ctx
    if let ctx {
      let bootstrap = """
        globalThis._WORKLET = true;
        globalThis.__tinyWorkletCache = Object.create(null);
        globalThis.__tinyWrapClosure = function(obj, updates) {
          if (!obj || typeof obj !== 'object') return obj;
          if (typeof obj.__tinySharedId === 'number') {
            var sid = obj.__tinySharedId;
            var current = obj.value;
            var proxy = { __tinySharedId: sid };
            Object.defineProperty(proxy, 'value', {
              enumerable: true,
              get: function() { return current; },
              set: function(next) { current = next; updates[String(sid)] = next; }
            });
            return proxy;
          }
          if (Array.isArray(obj)) {
            return obj.map(function(item) { return globalThis.__tinyWrapClosure(item, updates); });
          }
          var out = {};
          var keys = Object.keys(obj);
          for (var i = 0; i < keys.length; i++) {
            out[keys[i]] = globalThis.__tinyWrapClosure(obj[keys[i]], updates);
          }
          return out;
        };
        globalThis.__tinyEvalWorklet = function(hash, code, closureJson) {
          var fn = globalThis.__tinyWorkletCache[hash];
          if (!fn) {
            fn = new Function('jsThis', 'evt', 'return (' + code + ').call(jsThis, evt);');
            globalThis.__tinyWorkletCache[hash] = fn;
          }
          var parsed = closureJson ? JSON.parse(closureJson) : {};
          var updates = {};
          if (parsed && typeof parsed === 'object' && 'event' in parsed && 'closure' in parsed) {
            var wrapped = globalThis.__tinyWrapClosure(parsed.closure, updates);
            var evtArg = { detail: parsed.event, ...parsed.event };
            var res = fn({ _closure: wrapped }, evtArg);
            if (Object.keys(updates).length > 0) {
              return JSON.stringify({ sharedUpdates: updates });
            }
            return res && typeof res === 'object' ? JSON.stringify(res) : '';
          }
          var result = fn({ _closure: globalThis.__tinyWrapClosure(parsed, updates) }, undefined);
          return result && typeof result === 'object' ? JSON.stringify(result) : '';
        };
        """
      let script = JSStringCreateWithUTF8CString(bootstrap)
      defer { JSStringRelease(script) }
      var exception: JSValueRef?
      JSEvaluateScript(ctx, script, nil, nil, 0, &exception)
      if let exception {
        HostDebug.log("skyline worklet bootstrap exception: \(Self.stringify(ctx: ctx, value: exception))")
      }
      self.evalFnName = JSStringCreateWithUTF8CString("__tinyEvalWorklet")
    }
  }

  deinit {
    dispose()
  }

  func dispose() {
    lock.lock()
    defer { lock.unlock() }
    if let name = evalFnName {
      JSStringRelease(name)
      evalFnName = nil
    }
    if let ctx = jsContext {
      JSGlobalContextRelease(ctx)
      jsContext = nil
    }
  }

  func evaluate(hash: UInt64, code: String, closureJson: String) -> String? {
    lock.lock()
    defer { lock.unlock() }
    guard let ctx = jsContext, let fnName = evalFnName else { return nil }

    let global = JSContextGetGlobalObject(ctx)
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
    if let exception {
      HostDebug.log("skyline worklet eval exception (hash=\(hash)): \(Self.stringify(ctx: ctx, value: exception))")
      return nil
    }
    guard let result, JSValueIsString(ctx, result) else {
      return nil
    }
    let out = Self.stringify(ctx: ctx, value: result)
    return out.isEmpty ? nil : out
  }

  private static func stringify(ctx: JSGlobalContextRef, value: JSValueRef) -> String {
    let jsStr = JSValueToStringCopy(ctx, value, nil)
    defer { JSStringRelease(jsStr) }
    let maxSize = JSStringGetMaximumUTF8CStringSize(jsStr)
    guard maxSize > 1 else { return "" }
    var buf = [CChar](repeating: 0, count: maxSize)
    let written = JSStringGetUTF8CString(jsStr, &buf, maxSize)
    guard written > 1 else { return "" }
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
