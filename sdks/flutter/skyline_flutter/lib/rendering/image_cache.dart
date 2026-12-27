import 'dart:async';
import 'dart:collection';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

typedef ImageLoadedCallback = void Function(String src, ui.Image image);
typedef ImageErrorCallback = void Function(String src, String error);

/// Shared asynchronous image decoder & bounded LRU cache for Skyline `<image>`
/// and `background-image`.
///
/// Decodes local files, `data:` base64 images, and `http(s)://` URLs directly inside
/// the Flutter isolate without needing a MethodChannel round-trip.
class SkylineImageCache {
  SkylineImageCache({this.appRootPath, this.appId, this.maxEntries = 128});

  String? appRootPath;
  String? appId;
  final int maxEntries;

  // LinkedHashMap preserves insertion/access order for O(1) LRU eviction.
  final LinkedHashMap<String, ui.Image> _decoded = LinkedHashMap<String, ui.Image>();
  final Map<String, List<({ImageLoadedCallback onLoaded, ImageErrorCallback? onError})>> _pending =
      <String, List<({ImageLoadedCallback onLoaded, ImageErrorCallback? onError})>>{};
  final Set<String> _failed = <String>{};
  HttpClient? _httpClient;
  bool _disposed = false;

  int get cachedCount => _decoded.length;

  ui.Image? get(String src) {
    final img = _decoded.remove(src);
    if (img != null) {
      _decoded[src] = img;
    }
    return img;
  }

  void resolve(
    String src, {
    required ImageLoadedCallback onLoaded,
    ImageErrorCallback? onError,
  }) {
    if (_disposed || src.isEmpty || src.startsWith('data:image/svg+xml')) return;
    final cached = get(src);
    if (cached != null) {
      onLoaded(src, cached);
      return;
    }
    if (_failed.contains(src)) {
      onError?.call(src, 'previous load failed');
      return;
    }
    final waiters = _pending[src];
    if (waiters != null) {
      waiters.add((onLoaded: onLoaded, onError: onError));
      return;
    }
    _pending[src] = <({ImageLoadedCallback onLoaded, ImageErrorCallback? onError})>[
      (onLoaded: onLoaded, onError: onError),
    ];
    unawaited(_loadAndDecode(src));
  }

  void _insertDecoded(String src, ui.Image image) {
    final prev = _decoded.remove(src);
    prev?.dispose();
    _decoded[src] = image;
    while (_decoded.length > maxEntries && _decoded.isNotEmpty) {
      final oldestKey = _decoded.keys.first;
      final evicted = _decoded.remove(oldestKey);
      evicted?.dispose();
    }
  }

  Future<void> _loadAndDecode(String src) async {
    try {
      final bytes = await _fetchBytes(src);
      if (_disposed) return;
      if (bytes == null || bytes.isEmpty) {
        throw StateError('empty image payload for $src');
      }
      final codec = await ui.instantiateImageCodec(bytes);
      final frame = await codec.getNextFrame();
      codec.dispose();
      final image = frame.image;
      if (_disposed) {
        image.dispose();
        return;
      }
      _insertDecoded(src, image);
      final waiters = _pending.remove(src) ?? const [];
      for (final w in waiters) {
        w.onLoaded(src, image);
      }
    } catch (e) {
      final waiters = _pending.remove(src) ?? const [];
      if (_disposed) return;
      _failed.add(src);
      final msg = e.toString();
      for (final w in waiters) {
        w.onError?.call(src, msg);
      }
    }
  }

  Future<Uint8List?> _fetchBytes(String src) async {
    if (src.startsWith('data:')) {
      final comma = src.indexOf(',');
      if (comma <= 0) return null;
      final meta = src.substring(0, comma);
      final data = src.substring(comma + 1);
      if (meta.contains(';base64')) {
        return base64Decode(data);
      }
      return Uint8List.fromList(utf8.encode(Uri.decodeComponent(data)));
    }
    if (src.startsWith('http://') || src.startsWith('https://')) {
      final client = _httpClient ??= HttpClient();
      final req = await client.getUrl(Uri.parse(src));
      final resp = await req.close();
      if (resp.statusCode != 200) {
        await resp.drain<void>();
        return null;
      }
      final builder = BytesBuilder(copy: false);
      await for (final chunk in resp) {
        builder.add(chunk);
      }
      return builder.takeBytes();
    }
    String cleaned = src;
    if (cleaned.startsWith('tinyapp://app/')) {
      cleaned = cleaned.substring('tinyapp://app/'.length);
    } else if (cleaned.startsWith('tinyapp://')) {
      cleaned = cleaned.substring('tinyapp://'.length);
    } else if (cleaned.startsWith('file://')) {
      cleaned = Uri.parse(cleaned).toFilePath();
    }
    final int queryIdx = cleaned.indexOf('?');
    if (queryIdx >= 0) {
      cleaned = cleaned.substring(0, queryIdx);
    }
    final File direct = File(cleaned);
    if (direct.existsSync()) {
      return direct.readAsBytes();
    }
    if (appRootPath != null && appRootPath!.isNotEmpty) {
      final rel = cleaned.startsWith('/') ? cleaned.substring(1) : cleaned;
      final candidates = <String>[
        '$appRootPath/$rel',
        if (appId != null && appId!.isNotEmpty) '$appRootPath/apps/$appId/assets/$rel',
        if (appId != null && appId!.isNotEmpty) '$appRootPath/apps/$appId/$rel',
      ];
      for (final path in candidates) {
        final candidate = File(path);
        if (candidate.existsSync()) {
          return candidate.readAsBytes();
        }
      }
    }
    return null;
  }

  void dispose() {
    if (_disposed) return;
    _disposed = true;
    _httpClient?.close(force: true);
    _httpClient = null;
    for (final img in _decoded.values) {
      img.dispose();
    }
    _decoded.clear();
    _pending.clear();
    _failed.clear();
  }
}
