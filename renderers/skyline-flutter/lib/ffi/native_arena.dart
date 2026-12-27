import 'dart:convert';
import 'dart:ffi' as ffi;
import 'dart:typed_data';

/// Small RAII helper wrapping `tiny_skyline_alloc_zeroed` / `tiny_skyline_free_buffer`
/// so FFI callers never leak temporary native buffers across exceptions.
class NativeArena {
  NativeArena({
    required ffi.Pointer<ffi.Uint8> Function(int) allocZeroed,
    required void Function(ffi.Pointer<ffi.Uint8>, int) freeBuffer,
  }) : this._(allocZeroed, freeBuffer);

  NativeArena._(this._allocZeroed, this._freeBuffer);

  final ffi.Pointer<ffi.Uint8> Function(int) _allocZeroed;
  final void Function(ffi.Pointer<ffi.Uint8>, int) _freeBuffer;

  T withBytes<T>(
    List<int> bytes,
    T Function(ffi.Pointer<ffi.Uint8> ptr, int len) body,
  ) {
    final ptr = _copyToNative(bytes);
    try {
      return body(ptr, bytes.length);
    } finally {
      _freeBuffer(ptr, bytes.length);
    }
  }

  T withUtf8<T>(
    String text,
    T Function(ffi.Pointer<ffi.Uint8> ptr, int len) body,
  ) =>
      withBytes(utf8.encode(text), body);

  T withZeroed<T>(int byteCount, T Function(ffi.Pointer<ffi.Uint8> ptr) body) {
    final ptr = _allocZeroed(byteCount);
    try {
      return body(ptr);
    } finally {
      _freeBuffer(ptr, byteCount);
    }
  }

  Uint8List? readOwnedBytes(
    int Function(ffi.Pointer<ffi.Pointer<ffi.Uint8>> outPtr, ffi.Pointer<ffi.Size> outLen) call,
    int okCode,
  ) {
    final outPtrBytes = ffi.sizeOf<ffi.Pointer<ffi.Uint8>>();
    final outLenBytes = ffi.sizeOf<ffi.Size>();
    return withZeroed(outPtrBytes, (rawOutPtr) {
      return withZeroed(outLenBytes, (rawOutLen) {
        final outPtrCell = rawOutPtr.cast<ffi.Pointer<ffi.Uint8>>();
        final outLenCell = rawOutLen.cast<ffi.Size>();
        final rc = call(outPtrCell, outLenCell);
        if (rc != okCode) return null;
        final bufPtr = outPtrCell.value;
        final bufLen = outLenCell.value;
        if (bufPtr == ffi.nullptr || bufLen == 0) return Uint8List(0);
        try {
          return Uint8List.fromList(bufPtr.asTypedList(bufLen));
        } finally {
          _freeBuffer(bufPtr, bufLen);
        }
      });
    });
  }

  ffi.Pointer<ffi.Uint8> _copyToNative(List<int> bytes) {
    if (bytes.isEmpty) return ffi.nullptr;
    final ptr = _allocZeroed(bytes.length);
    ptr.asTypedList(bytes.length).setAll(0, bytes);
    return ptr;
  }
}
