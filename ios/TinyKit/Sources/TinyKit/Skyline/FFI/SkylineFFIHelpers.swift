import Foundation
import tiny_host_core_ffiFFI

/// Shared UTF-8 / Rust-buffer / JSON marshaling helpers for `native/skyline-ffi`.
func skylineWithUtf8Bytes<R>(_ string: String, _ body: (UnsafePointer<UInt8>?, Int) -> R) -> R {
  let bytes = Array(string.utf8)
  if bytes.isEmpty {
    return body(nil, 0)
  }
  return bytes.withUnsafeBufferPointer { buf in
    body(buf.baseAddress, buf.count)
  }
}

func skylineReadOwnedRustString(
  _ call: (UnsafeMutablePointer<UnsafeMutablePointer<UInt8>?>, UnsafeMutablePointer<Int>) -> Int32
) -> String? {
  var outPtr: UnsafeMutablePointer<UInt8>?
  var outLen = 0
  let rc = call(&outPtr, &outLen)
  guard rc == TINY_SKYLINE_OK, let ptr = outPtr, outLen > 0 else {
    return nil
  }
  defer { tiny_skyline_free_buffer(ptr, outLen) }
  return String(decoding: Data(bytes: ptr, count: outLen), as: UTF8.self)
}

func skylineEncodeJSON(_ value: Any) -> String? {
  guard JSONSerialization.isValidJSONObject(value),
        let data = try? JSONSerialization.data(withJSONObject: value)
  else { return nil }
  return String(decoding: data, as: UTF8.self)
}

func skylineDecodeJSONObject(_ raw: String) -> [String: Any]? {
  guard raw != "null",
        let data = raw.data(using: .utf8),
        let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
  else { return nil }
  return obj
}
