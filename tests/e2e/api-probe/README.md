# API probe / gallery

A mini program that exercises the `@tiny-devkit/api` surface on a real host. Each page
lists buttons; tapping one calls the API and appends `name -> ok/fail: value` to
the log, so the same build can be used in the browser host and on the iOS host.

## Pages

| Page | Covers |
| --- | --- |
| `pages/index/index` | deterministic probes (storage, fs, offscreen canvas, worker, request/download, pickers, audio, scanner, map) used by the acceptance gate |
| `pages/device/device` | system/window/device/app info, battery, brightness, keep-screen, vibration, HEVC, audio sources, network type, crypto, menu button, accessibility, screen recording, memory warning, accelerometer/compass |
| `pages/storage/storage` | storage async/sync/batch, FileSystemManager methods, openDocument/saveFileToDisk/saveFile |
| `pages/network/network` | request/download/upload, WebSocket, network status/weak events |
| `pages/media/media` | pickers, preview, image/video info, compress/crop, album save, innerAudio, background audio, recorder, legacy voice, video/map contexts |
| `pages/ui/ui` | toast/loading/modal/actionSheet, navigation chrome, scroll/pull-down, share menu, keyboard, selected text range, runtime events |
| `pages/bluetooth/bluetooth` | adapter, discovery, connection, GATT read/write/notify, RSSI, MTU |
| `pages/beacon/beacon` | iBeacon start/stop/list and events |
| `pages/native/native` | phone, SMS, contacts, calendar, screen recording, accessibility, debug flag, audio interruption |
| `pages/sockets/sockets` | TCP/UDP sockets and the local IP address |
| `pages/media-edit/media-edit` | openLocation, download sample video, compressVideo, openVideoEditor |
| `pages/sensors/sensors` | location (foreground/background), accelerometer/compass/gyroscope/device motion, battery events |
| `pages/misc/misc` | worker, offscreen canvas + pixels, identity mocks, clipboard, ext config, font, crypto, runtime error events |
| `pages/lifecycle/lifecycle` | navigateTo/back/redirectTo/reLaunch/switchTab, exitMiniProgram/restartMiniProgram |

## Browser

```bash
pnpm dev:glass-easel
# open http://localhost:5173/?app=api-probe
```

## iOS

```bash
pnpm ios:assets           # compiles fixtures into ios/Generated
pnpm ios:sim              # or open the project and run TinyHost
# in the native launcher choose tests/e2e/api-probe and tap through the pages
```

APIs that a host cannot honour report `fail` with the host's `errMsg`; that is
the intended way to see which capabilities the current host really has.

## Coverage check

`pnpm check:gallery` (also part of `pnpm accept:glass-easel`) scans the page
sources and fails when any supported API in the catalog has no `wx.<name>` case,
so the gallery cannot silently fall behind the API table.
