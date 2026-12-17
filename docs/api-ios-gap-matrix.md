# iOS host feasibility matrix for the remaining API gaps

The Web devtool/browser host cannot serve a number of WeChat APIs because the
capability is native. This matrix takes the current in-scope gaps (130 names,
`pnpm api:coverage`) and records what the iOS host can do about each group.
"Implemented" means the API enters the table with a Swift handler and an
`IOS_HOST_API_KEYS` entry; "partial" means the handler exists but iOS restricts
the result; "blocked" means no public iOS API (or entitlement) exists, so the
API stays absent instead of faking success.

## Summary

| Group | Names | iOS plan | Mechanism |
| --- | ---: | --- | --- |
| Bluetooth / BLE | 30 | 27 implemented, 3 blocked (pair/paired/MTU-set) | CoreBluetooth |
| Beacons | 7 | implemented | CoreLocation iBeacon ranging |
| Wi-Fi | 12 | blocked | iOS has no public Wi-Fi scan/connect API; `NEHotspotNetwork` needs the Access WiFi Information entitlement and only reveals the current network |
| NFC / HCE | 7 | blocked | CoreNFC reads tags but iOS forbids card emulation (HCE) and WeChat's adapter targets HCE |
| Phone / SMS / contacts / calendar | 5 | implemented | `tel:`, `MFMessageComposeViewController`, Contacts, EventKit |
| Screen recording / accessibility / debug | 5 | implemented | `UIScreen.isCaptured`, `UIAccessibility` |
| Media contexts | 10 | 1 implemented (video), 9 blocked | `video` componentCommand; no camera/live-player/pusher/WebAudio component on iOS |
| Media editing | 3 | 2 implemented, editImage blocked | `compressVideo` (AVAssetExportSession), `openVideoEditor` (UIVideoEditorController); `editImage` needs an editor UI |
| Audio interruption / inner-audio option | 5 | implemented | AVAudioSession notifications; options stored |
| Page chrome / preload | 15 | blocked | PC/devtool host concepts (window state, home button, poster, preload APIs) |
| Route events | 14 | blocked | semantics tied to WeChat's custom routing; no confirmed contract |
| Mini-program jumps | 7 | 2 implemented, 5 blocked | `exitMiniProgram` / `restartMiniProgram` native; cross-app jumps have no target |
| Background fetch / cache / update | 4 | blocked | BGTaskScheduler cannot reproduce WeChat's background fetch; `updateWeChatApp` has no store |
| Location UI | 3 | 1 implemented, 2 blocked | `openLocation` via Maps; `chooseLocation` / `choosePoi` need a map picker UI |
| TCP / UDP / local IP | 3 | implemented | Network.framework + `getifaddrs` |
| HTTP transfers (upload/download) | — | added with this pass | `URLSession` downloadTask + multipart uploadTask |

## Final tally

130 gaps: **58 implemented on the iOS host** (Bluetooth 27, Beacons 7, phone/SMS/
contacts/calendar 5, screen/accessibility/debug 5, media contexts 1 (video),
media editing 2, audio 5, TCP/UDP/local IP 3, mini-program lifecycle 2,
openLocation 1) and **72 blocked** with the reasons below (Wi-Fi 12, NFC/HCE 7,
PC chrome 15, route events 14, cross-program jumps 5, background fetch/cache 4,
media contexts 9, editImage 1, chooseLocation/choosePoi 2, Bluetooth pairing/MTU 3).
The blocked groups have no public iOS API or entitlement; keeping them absent is
the honest outcome.

## Bluetooth / BLE (30)

Implementable: adapter state (`openBluetoothAdapter`, `closeBluetoothAdapter`,
`getBluetoothAdapterState`, `on/offBluetoothAdapterStateChange`), discovery
(`start/stopBluetoothDevicesDiscovery`, `getBluetoothDevices`,
`getConnectedBluetoothDevices`, `on/offBluetoothDeviceFound`), connections
(`createBLEConnection`, `closeBLEConnection`, `on/offBLEConnectionStateChange`),
GATT (`getBLEDeviceServices`, `getBLEDeviceCharacteristics`, `read/write/notify`,
`on/offBLECharacteristicValueChange`) and RSSI (`getBLEDeviceRSSI`, connected
devices only).

Partial/blocked:

- `makeBluetoothPair` / `isBluetoothDevicePaired`: iOS never exposes pairing.
- `setBLEMTU`: iOS negotiates MTU automatically; the method returns fail.
- `getBLEMTU`: returns `maximumWriteValueLength(for:) + 3` for a connected
  peripheral.
- `openSystemBluetoothSetting`: opens Settings via `UIApplication.openSettingsURLString`.

## Beacons (7)

`startBeaconDiscovery` / `stopBeaconDiscovery` / `getBeacons` /
`on(off)BeaconUpdate` / `on(off)BeaconServiceChange` map to `CLBeaconRegion`
ranging. Ranging needs location permission and works while the app is in the
foreground; background ranging needs the "always" permission the host does not
request.

## Wi-Fi (12)

Blocked. iOS provides no API to scan, list or connect to Wi-Fi networks.
`getConnectedWifi` is only possible with the Access WiFi Information entitlement
plus `NEHotspotNetwork.fetchCurrent`, and returns just the current SSID/BSSID;
without the entitlement the host must not claim support. `connectWifi`,
`getWifiList`, `setWifiList` have no iOS equivalent.

## NFC / HCE (7)

Blocked. WeChat's `getNFCAdapter` is for card emulation; iOS gives apps tag
reading (CoreNFC, entitlement, iPhone 7+) but forbids HCE, so none of
`getHCEState` / `startHCE` / `stopHCE` / `sendHCEMessage` / `onHCEMessage` can
be honoured.

## Phone / SMS / contacts / calendar (5)

`makePhoneCall` opens `tel:`; `sendSms` presents `MFMessageComposeViewController`;
`addPhoneContact` uses `CNContactStore` (contacts permission);
`addPhoneCalendar` / `addPhoneRepeatCalendar` use EventKit (calendar permission).
The compose/save sheets are user-driven, so a "cancel" returns fail.

## Screen recording / accessibility / debug (5)

`getScreenRecordingState` reads `UIScreen.isCaptured` and
`on(off)ScreenRecordingStateChanged` observes
`UIScreen.capturedDidChangeNotification`; `checkIsOpenAccessibility` reads
`UIAccessibility.isVoiceOverRunning`; `setEnableDebug` stores the flag (the host
has no WeChat debug channel, so it is a no-op with an honest errMsg).

## Media contexts (10)

Only `createVideoContext` is feasible: the render tree already owns a `<video>`
component (WKWebView), so the existing `COMPONENT_CONTROL.invoke` channel gets a
`video` whitelist entry (`play`, `pause`, `stop`, `seek`, `playbackRate`,
`requestFullScreen`, `exitFullScreen`) and the same API works in the browser
host. `createCameraContext` needs a `<camera>` component; `createLivePlayerContext`
/ `createLivePusherContext` need an RTMP stack; `createWebAudioContext` /
`createAudioContext` need a service-realm audio graph; `createMediaRecorder` /
`createMediaContainer` / `createMediaAudioPlayer` / `createVideoDecoder` need a
media pipeline. None exist, so they stay absent.

## Media editing (3)

`compressVideo` maps to `AVAssetExportSession`, `openVideoEditor` to
`UIVideoEditorController`. `editImage` needs a crop/rotate editor UI; leaving it
out is better than a fake success.

## Audio interruption / inner-audio option (5)

`AVAudioSession.interruptionNotification` drives
`on(off)AudioInterruptionBegin` / `on(off)AudioInterruptionEnd`;
`setInnerAudioOption` stores `mixWithOther` / `obeyMuteSwitch` (iOS does not let
an app force mixing or ignore the mute switch, so it is recorded as partial).

## Page chrome / preload (15)

Blocked: `onWindowStateChange`, `onGeneratePoster`, `onLazyLoadError`,
`preloadAssets`, `preloadWebview`, `preDownloadSubpackage`,
`onApiCategoryChange`, `onMenuButtonBoundingClientRectWeightChange`,
`loadBuiltInFontFace`, `setVisualEffectOnCapture`. These describe the PC WeChat
window/debugger chrome or WeChat-only lifecycle, not a user-facing capability the
native host can honestly simulate.

## Route events (14)

Blocked until the custom-routing contract is confirmed (`onAppRoute`,
`onBeforePageLoad`, …). Emitting them from the native navigation stack without
WeChat's semantics would be worse than leaving them absent.

## Mini-program jumps (7)

`exitMiniProgram` and `restartMiniProgram` are native (return to the launcher /
relaunch the current app). `navigateToMiniProgram`, `navigateBackMiniProgram`,
`openEmbeddedMiniProgram` and the embedded height event need another mini
program to open, which the native host does not have.

## Background fetch / cache / update (4)

Blocked: `getBackgroundFetchData` / `onBackgroundFetchData` rely on WeChat's
background fetch service (`BGTaskScheduler` cannot reproduce the data channel);
`createCacheManager` and `updateWeChatApp` have no native counterpart.

## Location UI (3)

`openLocation` opens the system Maps app (`MKMapItem.openInMaps`).
`chooseLocation` / `choosePoi` need a map picker with search; deferred until the
native map UI exists.

## TCP / UDP / local IP (3)

`createTCPSocket` / `createUDPSocket` map to `NWConnection` (host/port,
connect/send/close, `onMessage`); `getLocalIPAddress` enumerates `getifaddrs`
and returns the first non-loopback IPv4 address. Sockets are functional but the
WeChat event payloads are approximated, so they are marked partial.
