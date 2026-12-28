# API 补齐路线（WeChat 3.17.5 / WebView）

> 本文是**计划**，不是完成度事实。完成度以 `pnpm api:coverage`（W0 落地）的输出和
> [wechat-webview-parity.md](./wechat-webview-parity.md) §3 为准，本文只回答“先补什么、为什么这个顺序”。
>
> 基线：微信 3.17.5 + WebView renderer + glass-easel。
> 目标宿主：浏览器（`hosts/web` + `tests/host`）与 iOS（`hosts/ios`）。

## 0. 范围（2026-11-19 定）

按微信文档的 22 个 API 分类归口，**排除 9 类**：聊天工具、转发、支付、数据分析、开放接口、AI、
第三方平台、Skyline、广告。唯一例外是开放接口里的 7 个身份 API（见下）。

| 分类 | 总数 | 已有 | 缺失 | 范围 |
| --- | ---: | ---: | ---: | --- |
| 设备 | 110 | 22 | 88 | ✅ |
| 开放接口（其余） | 68 | 0 | 68 | ❌ |
| 开放接口·身份 Mock | 7 | 7 | 0 | ✅ |
| 界面 | 58 | 28 | 30 | ✅ |
| 媒体 | 48 | 3 | 45 | ✅ |
| 基础 | 43 | 25 | 18 | ✅ |
| 支付 | 28 | 0 | 28 | ❌ |
| 路由 | 19 | 5 | 14 | ✅ |
| 转发 | 18 | 3 | 15 | ❌ |
| 网络 | 18 | 4 | 14 | ✅ |
| 数据缓存 | 14 | 10 | 4 | ✅ |
| 位置 | 13 | 0 | 13 | ✅ |
| AI | 9 | 0 | 9 | ❌ |
| 数据分析 | 9 | 1 | 8 | ❌ |
| 跳转 | 7 | 0 | 7 | ✅ |
| Skyline | 6 | 0 | 6 | ❌ |
| 第三方平台 | 5 | 0 | 5 | ❌ |
| 画布 | 5 | 1 | 4 | ✅ |
| 聊天工具 | 5 | 0 | 5 | ❌ |
| 文件 | 4 | 1 | 3 | ✅ |
| WXML | 2 | 2 | 0 | ✅ |
| 广告 | 2 | 0 | 2 | ❌ |
| Worker | 1 | 1 | 0 | ✅ |

- **在范围 349 个，排除 150 个**（30%）。分类按键名近似归口，W0 用官方文档目录逐条校正；
  WXML/界面的文档条目还包含类与组件属性，不在 499 个方法里。
- **排除的语义**：不投入实现；已有桩在 W0 改成诚实失败；缺失的名字保持 `undefined`；
  `canIUse` 一律 false；**评分分母建议改为 349**，与“内置组件剔除 Skyline 23 个”的既有口径一致。
- **例外：身份类 Mock（7 个）**。`login`/`checkSession`/`authorize`/`getSetting`/`openSetting`/
  `getUserProfile`/`getUserInfo` **不禁用**：调用形状、`errMsg` 和返回字段按微信，值由宿主提供（可配置、可替换），
  `canIUse` 在本宿主提供该能力时为 true。其余 68 个开放接口仍排除。
- **Mock 的边界**：只用于“值由宿主/后端决定”的语义，判断标准是——调用方拿到的是一个**数据对象**
  （登录 code、用户档案、授权结果），而不是“某个引擎动作已发生”的确认。数据可以 Mock，动作确认不行：
  `login` 返回 code 可以是 Mock，`pageScrollTo` 返回 ok 必须是真的滚了。

## 1. 结论

1. **面够了，语义不够。** 在范围内的 349 个名字里，表里已有 277 个（79%），但端到端可用（A）只有 135 个
   （另有 5 个宿主扩展）、半可用（B）113 个、纯桩（C）24 个——**语义覆盖 72.5%**，72 个名字缺失。
2. **“假成功”已清零。** 2026-11-19 的 11 个在范围内“`canIUse` 说 true 但什么都不做”的 API，已按
   “真实现 / 诚实失败 / 声明不支持”三选一处理；`api:coverage` 的 honesty 段现在为 0。
3. **官方 demo 在范围内的缺口是 39 个**（另 12 个落在排除分类）。这是唯一能“跑一遍就知道有没有退步”的短周期目标。
4. **iOS 是短板**：142 个宿主 handler key 里 iOS 实现 113 个（身份、设置、剪贴板、批量存储、account/update、网络、电量与
电量事件、震动、屏幕亮度、常亮、toast/loading/modal/actionSheet、运动传感器、定位、文件系统、文档预览、HEVC、
录音源、WebSocket、TCP/UDP、输入框选区、画中画查询、蓝牙扫描与 GATT、iBeacon、电话/短信/通讯录/日历、录屏/无障碍检测、
音频中断、本地 IP、视频压缩/编辑、打开地图、退出/重启小程序）
   加 Rust 的 5 个路由与 2 个页面指令，并已通过 `hostCapabilities` 上报给 `canIUse`；媒体、网络、音频、
   传感器、Worker、文件仍全部缺失。新增 API 必须双宿主同时落地，否则 iOS 只能回答 false。
5. **分数杠杆很小，必须整域推进。** API 权重 20%，在范围分母 349，每 10 个语义条目只值 **0.57 分**；
   把 39 个 demo 缺口全补上约 **+2.2 分**（61.1% → ~63.3%）。零散补单点对总分几乎不可见。
6. **C 层是计划盲区。** 31 个在范围内的可调用空壳既不在“缺失”里，也不在“假 true”里，
   很容易被漏掉——`createWorker` 就是这么漏的。W0 必须先给每个桩定归属。

## 2. 现状（2026-11-19 实测）

| 指标 | 数值 | 口径 |
| --- | ---: | --- |
| 微信 3.17.5 `wx.*` 名字 | 499 | 基础库内嵌 canIUse 矩阵的方法表 |
| 在范围 / 排除 | 349 / 150 | 按 §0 的分类 |
| tiny 表内名字（在范围） | 277 | 273 core + 5 扩展，扣掉 6 个排除分类 |
| 端到端可用 A / 半可用 B / 纯桩 C | 135 / 113 / 24 + 5 扩展 | 逐条分级由 W0 的 `api:coverage` 产出 |
| 缺失（在范围） | 72 | 设备 20、媒体 12、界面 15、基础 4、路由 14、位置 2、跳转 5…… |
| 依赖宿主 handler 的 API | 113 | 其余 95 个是 service 侧逻辑 |
| iOS 已实现的宿主 handler key | 113 / 142 | 身份/设置/剪贴板/批量存储/account/update/网络/电量/震动/屏幕/传感器/定位/文件 + Rust 路由指令 |
| 官方 demo 调用到的唯一 API | 154 | `tests/apps/wechat-demo/**` 静态扫描 |
| 其中在范围且缺失的 | 39 | 另 12 个落在排除分类，5 个不是 3.17.5 名字 |
| 受影响的 demo 源文件 | 22 | 至少调用 1 个缺失名字 |
| `canIUse` 说 true 但无效果（在范围） | 0 | `api:coverage` 的 honesty 段；由 `catalog.test.ts` 强制 |

### 2.1 三个数字的含义

- **名字覆盖** 277/349 = 79%。只说明 `typeof wx.foo === 'function'` 成立，不代表能用。
- **语义覆盖** (A + B + 5 扩展)/349 = 72.5%。A 是有宿主 handler 且真的干活；B 是 handler 在但返回罐头数据。
- **demo 命中** 61 个缺口里，设备 31、媒体 10、网络 8、界面 3、位置 3、跳转 3、基础 2、画布 1。

### 2.2 诚实性（已清零）

**规则**：`status: 'stub'` ⇔ `canIUse` false，由 `catalog.test.ts` 双向强制。11 个“说 true 但无效果”的
API 已按三种方式处理：

| 处理 | API |
| --- | --- |
| 真实现（宿主 Mock） | `login`、`authorize`、`getSetting`、`openSetting`、`checkSession`、`getUserProfile`、`getUserInfo` |
| 诚实失败（宿主返回 `:fail`） | `pageScrollTo`、`setNavigationBarColor`、`show`/`hideNavigationBarLoading`（浏览器宿主） |
| 声明不支持（保留注册形状） | `on/offThemeChange`、`on/offMemoryWarning`、`on/offUserCaptureScreen` |

遗留一点：分享菜单 3 个（排除分类）在浏览器宿主改为诚实失败；devtool 通过宿主能力上报回答 true。

## 3. 排序模型

六个门，按顺序：

1. **范围门**：排除分类直接出局，不占任何波次的工期；只在 W0 登记“明确不支持”及原因。
2. **诚实门**：宁可不暴露，也不返回假 ok（[ADR-0027](./adr/0027-honest-compatibility-surface.md)）。
3. **杠杆门**：能解锁一整条链路的先做（临时文件 → 选图 → 上传 → 预览）。
4. **命中门**：官方 demo 已在调用的优先。
5. **双端门**：浏览器能跑、iOS 只能模拟或明确不支持的，不进同一批；进了就必须让 `canIUse` 反映。
6. **成本门**：TS handler 能解决的（fetch/File/Canvas/WebSocket/传感器）优先于需要新原生面的（蓝牙/NFC）。

## 4. 波次

三个阶段、九个波次（W0 前置）。每波是一条可演示的纵向链路，不是 API 名字的横切。

### P0：把“能用”补齐

#### W0 诚实与度量（S，1–2 PR，无新 API）

- **API catalog**：`name → { hostKey?, shape: plain|event|factory, stub?, excluded? }` 收成一份声明，
  `createApiHost`、`canIUse`、覆盖率报告都从这里读。150 个排除项也在表里，标 `excluded: true` + 原因。
- **`pnpm api:coverage`**：输出 名字/语义/demo 命中/iOS 对齐/假成功 五张表，分母用 349。
- **宿主能力上报（已落地 2026-11-19）**：宿主在 service URL 上声明自己真正能跑通的 `api` handler key，
  `createApiHost` 按声明过滤 `canIUse`（含 Rust HostCore 的 `navigate.*`/`page.*`）；声明了能力的宿主，
  其答案覆盖 `STUB_APIS`——devtool 的导航栏/分享 chrome 因此回答 true，浏览器宿主回答 false。
- **假成功清零**：已完成（11 → 0）；后续新 API 由 `catalog.test.ts` 的 stub⇔canIUse 规则挡住。
- **C 层 31 个桩逐个定归属**：能实现的挂到对应波次，不能实现的写清理由，多余的删除。
- **iOS 25 个缺口先“说真话”**：W0 只做能力上报与显式不支持声明，让 `canIUse` 在 iOS 上不再虚报。

DoD：`api:coverage` 进 CI；`canIUse` 与本宿主实际行为 0 差异；口径统一后回填 parity §3。

#### W1 快赢池：界面 / 基础 / 路由 / 跳转 / 身份（M，2 PR）

**已落地（2026-11-19）**：身份 7 个（宿主 Mock）；设备 5 个——`setKeepScreenOn`（Wake Lock）、
`loadFontFace`（FontFace）、`on/offNetworkWeakChange`（navigator.connection）、
`on/offBatteryInfoChange`（navigator.getBattery）；基础 10 个——`getSystemInfoAsync`、`getSystemSetting`、
`getAccountInfoSync`、`getEnterOptionsSync`、`getUpdateManager`、`getRandomValues`、`createBufferURL`、
`revokeBufferURL`、`requestIdleCallback`、`cancelIdleCallback`；环境事实 3 个——`getRendererUserAgent`
（宿主 UA）、`getApiCategory`（`default`）、`checkDeviceSupportHevc`（MediaSource/canPlayType）。
顺带实现了范围外的 `getExtConfig`/`getExtConfigSync`（如实返回 `{}`）与 `getAppAuthorizeSetting`
（Permissions API 缓存 + `not determined` 初始值），它们不进分母。

在范围缺失 240 个里，有约 55 个是“宿主事实或事件登记”级别的廉价项，一次清掉，demo 命中也跟着降。

- 界面：`setTopBarText`、`setBackgroundColor`、`setBackgroundTextStyle`、`hideHomeButton`、
  `setWindowSize`、`onWindowStateChange`/`off`、`onKeyDown`/`onKeyUp`/`off`、`getSelectedTextRange`、
  `enableAlertBeforeUnload`/`disable`、`checkIsPictureInPictureActive`、`setVisualEffectOnCapture`。
- 基础：`getEnterOptionsSync`、`getSystemInfoAsync`、`getSystemSetting`、`getAccountInfoSync`、
  `getUpdateManager`、`updateWeChatApp`、`getRandomValues`、`createBufferURL`/`revokeBufferURL`、
  `requestIdleCallback`/`cancelIdleCallback`、`getBackgroundFetchData`/`Token`/`setBackgroundFetchToken`。
- 身份 Mock（7 个）：`login`/`checkSession`/`authorize`/`getSetting`/`openSetting`/`getUserProfile`/
  `getUserInfo` 改走宿主 `identity.*` handler；code、profile、`authSetting` 由宿主提供且可配置，
  `authorize` 记账、`getSetting` 能回读，保证 demo 的 profile/授权流程走通。
- 路由/跳转：`onAppRoute`/`onBeforeAppRoute`/`onAfterPageLoad` 等 14 个事件；`navigateToMiniProgram`
  等 7 个跳转（浏览器诚实失败 + 宿主 hook，devtool/iOS 可接）。
- 设备里的廉价项：`makePhoneCall`（`tel:` 链接）、`addPhoneContact`/`addPhoneCalendar`（宿主能力，缺失则诚实失败）。
- 注意：`getUpdateManager`、`navigateToMiniProgram` 这类要按“形状对、行为诚实”实现，不能返回假 ok。

#### W2 本地媒体与画布（M，3–4 PR）

**已落地（2026-11-19）**：`chooseMessageFile`（任意文件选择，回 name/size/type）与 `compressImage`
（canvas 重编码，quality 0-100 映射到 0-1）；临时文件注册表 + 宿主选图/预览/保存——`chooseImage`、`chooseMedia`、`chooseVideo`、
`previewImage`、`previewMedia`、`getImageInfo`、`getVideoInfo`、`saveImageToPhotosAlbum`、`saveVideoToPhotosAlbum`、
`canvasToTempFilePath`（只支持 canvas node 形式，`canvasId` 诚实失败）、`canvasGetImageData` / `canvasPutImageData`
（canvas node 是转移到 service realm 的 OffscreenCanvas，像素读写不用过桥）；
`@tiny-devkit/host-web` 提供 `createTempFileRegistry`/`pickFiles`/`getVideoInfo`/`createMediaHandlers`，
acceptance host 与 devtool 挂同一套 handler。浏览器没有相册，保存落到“下载”，`previewImage` 无滑动/缩放，
`chooseVideo` 不产缩略图——这三处按 partial 计。

链路：**选图 → 临时文件 → 预览/保存 → 画布导出**。这是最高频的用户可见能力，也是 W3 上传的前置。

| API | 依赖 |
| --- | --- |
| `chooseImage` / `chooseMedia` / `chooseVideo` / `chooseMessageFile` | `<input type=file>` + **临时文件注册表**（host 拥有，service 只拿 `tempFilePath`） |
| `previewImage` / `previewMedia` | 宿主 overlay（已有 toast/modal 的先例） |
| `saveImageToPhotosAlbum` / `saveVideoToPhotosAlbum` | 临时文件 + 下载 |
| `getImageInfo` / `compressImage` | 临时文件 + 宿主解码 |
| `canvasToTempFilePath` / `canvasGetImageData` / `canvasPutImageData` / `createOffscreenCanvas` | 临时文件 + 现有 canvas handoff |
| `wx.createAnimation` 多 step 与时序 | service 侧动画队列 |

关键设计：临时文件路径必须是 **host 拥有的不透明句柄**，不能是 blob URL 或本地路径——
否则 `uploadFile`、`openDocument`、`saveFile` 各自会发明一套路径语义。

#### W3 网络（M，2–3 PR）

**已落地（2026-11-19）**：WebSocket 十个 API——`connectSocket` 返回 SocketTask，`sendSocketMessage`/`closeSocket`
与 4 对 `on/offSocket*`；帧经 `socketOpen/Close/Error/Message` 全局事件分发，二进制走 base64 + `isBuffer`。
浏览器 WebSocket 不能设握手 header，所以 `connectSocket` 计 partial；`offSocket*` 不在 3.17.5 canIUse 矩阵里，
记入 `EXTRA_WECHAT_APIS`（不进分母）。

`uploadFile`/`downloadFile` + 任务进度——服务端按 50ms 轮询宿主的
`network.taskProgress`，宿主用 XHR（上传进度）与流式 fetch（下载）维护 `{loaded,total,done}`；
`abort()` 走 `network.abortTask`。WebSocket 仍待 bridge 流式通道，单独一篇 ADR 后再动。

| API | 说明 |
| --- | --- |
| `uploadFile` / `downloadFile` | 接临时文件表；返回 `UploadTask`/`DownloadTask`（`onProgressUpdate`/`abort`） |
| `connectSocket` / `sendSocketMessage` / `closeSocket` + 4 个 `onSocket*` | 需要在 bridge 上加一条流式通道 |
| `request` 补全 | `abort()` 真正取消、`timeout`、`responseType: arraybuffer`、`onChunkReceived` |
| `getNetworkType` 升级 + `onNetworkWeakChange` | `navigator.connection`，没有就诚实失败 |

DoD：一个 fixture 页面完成「选图 → 上传 → 下载 → 预览」，浏览器跑通；iOS 由能力上报标注。

### P1：把“业务”补齐

#### W4 数据缓存与文件（M–L，2–3 PR）

**已落地（2026-11-19）**：`batchGetStorage`/`batchSetStorage`（含 Sync）按微信 3.17.5 的真实形状实现
（`batchGetStorage` 回 `{dataList}`，`batchGetStorageSync` 直接回数组，`batchSetStorage` 收 `kvList`）；
acceptance host 的 storage 落 `localStorage`（按 appId 分区），刷新不再丢。

`getFileSystemManager` 已从 fail stub 转成真实管理器：`access`/`readFile`/`writeFile`/`mkdir`/`readdir`/
`stat`/`unlink`/`rmdir` 及 8 个 `*Sync` 变体，二进制走 base64 过桥，`Stats` 带 `isFile()`/`isDirectory()`。
宿主是内存 VFS（10MB 上限，`wxfile://usr/...` 树；`wxfile://tmp` 与 `..` 逃逸一律失败）。
已补：`copyFile`/`rename`/`appendFile`（含 Sync）、`saveFile`（把临时文件搬进 `wxfile://usr/saved/`）、
`openDocument`（blob URL 新窗口）、`saveFileToDisk`（下载）。未做：`getFileInfo`（digest）、fd 系列、`unzip`。

- 数据缓存：持久化（浏览器 IndexedDB/localStorage，iOS UserDefaults 已有）、
  `batchGetStorage`/`batchSetStorage`（4 个）。
- 文件：`getFileSystemManager` 从 4 个 fail stub 变成真实现（`access/readFile/writeFile/appendFile/
  mkdir/readdir/stat/unlink/rmdir/rename/copyFile/saveFile/getFileInfo`）、`openDocument`、`saveFileToDisk`。
- 浏览器用 OPFS（降级 IndexedDB VFS），iOS 用沙盒目录；`tempFilePath`/`savedFilePath` 语义与 errMsg
  错误码按微信对齐。

#### W5 媒体采集与播放（L，4+ PR）

**部分落地（2026-11-19）**：`createInnerAudioContext` 转真——宿主用 `HTMLAudioElement` 播放，
`play/pause/stop/seek/destroy` 经 `audio.*` host key 下发，状态（`currentTime`/`duration`/`paused`）
从 `audioStateChange` 全局事件回填；浏览器 autoplay 策略拒绝时走 `onError` 而不是静默。
后台音频 9 个也转真：`getBackgroundAudioManager` + 旧版 `play/pause/stop/seekBackgroundAudio`、
`getBackgroundAudioPlayerState`、`onBackgroundAudioPlay/Pause/Stop`，共用一个宿主 `HTMLAudioElement`。
移动端后台标签可能被系统挂起，所以按 partial 计。

`getRecorderManager` 也转真：`MediaRecorder` + 麦克风权限，start/pause/resume/stop 经 `recorder.*` 下发，
录完的 blob 进临时文件表并回 `{tempFilePath, duration, fileSize}`；权限被拒发 `error` 事件。
未做：`getBackgroundAudioManager`、`createCameraContext`/`createVideoContext`、`onFrameRecorded`。

`createCameraContext`、`createVideoContext`、`createLivePlayerContext`/`PusherContext`、
`createInnerAudioContext`（真播放）、`getRecorderManager`、`createWebAudioContext`、
`scanCode`、`editImage`/`cropImage`、`saveMediaToPhotosAlbum`。这一波开始需要真实媒体元素与生命周期。

#### W6 位置与传感器（M，2 PR）

**已落地（2026-11-19）**：`getLocation` / `getFuzzyLocation` / `startLocationUpdate` / `stopLocationUpdate` +
`onLocationChange` / `onLocationChangeError`；加速度计/罗盘/陀螺仪/设备运动各 4 个（start/stop/on/off），
共 23 个。读数经 global event hub 进 `wx.onXXX`，单位按微信（加速度 g、陀螺仪 deg/s、设备运动 rad、罗盘角度）。
浏览器无地图，`chooseLocation`/`openLocation` 未做。

`getLocation`/`chooseLocation`/`openLocation` + 3 个定位事件；加速度计/罗盘/陀螺仪/设备运动 + 8 个事件
（走 `GlobalEventHub`）；`onKeyboardHeightChange`（`visualViewport`）；`getScreenBrightness`/`setKeepScreenOn`
的设备侧实现。浏览器不可用的（`getFuzzyLocation`、`choosePoi`）走诚实失败。

#### W7 Worker 与第三执行上下文（L，P1 末尾/P2 开头）

**已落地（2026-11-19）**：编译层把 `app.json.workers` 写进 manifest 并把 `workers/**` 原样产出（不打包）；
宿主用 `worker.create/postMessage/terminate` 建真实 Web Worker（bootstrap 提供 `worker` 全局，
`__tinyWorker` 信封往返，提前发送的消息会排队）；service 侧 `createWorker` 返回
`postMessage/onMessage/offMessage/terminate`，回复经 `workerMessage` 全局事件按 workerId 分发。
未做：worker 内 `require`（demo 的两个入口都是零依赖单文件）。

`createWorker` 现在是 Proxy 空壳，四层都断着：

| 层 | 现状 | 证据 |
| --- | --- | --- |
| 编译 | `app.json.workers` 没有进 manifest，`workers/**` 没有进产物 | demo 的 `workers/fib`、`workers/gaussianSplatting` 在 `generated/` 里不存在 |
| 宿主 | 浏览器只有 service/render 两个 realm，Worker 是第三个；iOS 需要第二个 `JSContext` | `hosts/web` 只有 iframe + MessagePort |
| API | Proxy 全 noop；worker 内该有的全局 `worker` 对象不存在 | `compat-stubs.ts:40` |
| 验收 | 只有 demo `packageAPI/pages/worker` 一页用，探针不看回包 | 125 页探针无 worker 断言 |

MVP 边界：`createWorker(path)` → `postMessage`/`onMessage`/`terminate`；worker 内提供全局 `worker`，
不提供 `wx.*`（与微信一致）；`require` 先只支持相对路径单文件；浏览器先做 Web Worker，iOS 后置；
`canIUse('createWorker')` 改由宿主能力上报决定。demo 两个入口都是零 `require` 的单文件，第一版不需要完整模块图。

### P2：把“平台”补齐

#### W8 设备深水区：蓝牙 / WiFi / NFC / Beacon（XL，按宿主分级）

在范围缺失 240 个里，设备占 88 个，是唯一的大块头：

| 域 | 数量 | 浏览器可行性 | 策略 |
| --- | ---: | --- | --- |
| 蓝牙 / BLE | 38 | Web Bluetooth 受限（无经典蓝牙、需用户手势） | 能做子集，其余诚实失败 |
| WiFi / NFC / HCE / iBeacon / 本地服务 | ~30 | 基本不可行 | 明确不支持 + `canIUse` false |
| 传感器 / 屏幕 | ~16 | 部分可做 | 已在 W6 覆盖，不重复排期 |

原则：**宁可 0 实现也不要假实现**。每个域产出一页“能力矩阵”，写清浏览器/iOS 各自行为。

## 4.1 波次状态（2026-11-19）

| 波次 | 状态 | 说明 |
| --- | --- | --- |
| W0 诚实与度量 | ✅ 完成 | catalog + `api:coverage` + 宿主能力上报；11 个假成功清零；`stub ⇔ canIUse false` 由测试强制 |
| W1 快赢池 | 🟡 部分 | 身份 7、基础/环境 13、电池/字体/网络质量/键盘 5、页面级位置 3、页面 chrome 6（topBarText/背景色/背景文字样式/窗口尺寸/离开确认）+ 键盘按下/抬起事件、头像裁剪压缩等；跨小程序跳转与 14 个路由事件未做（语义不清） |
| W2 本地媒体与画布 | ✅ 完成 | 选图/选视频/文件、预览、图片信息、压缩、裁剪、相册保存（下载）、canvas 导出与像素读写 |
| W3 网络 | ✅ 完成 | request、uploadFile/downloadFile（进度+abort）、WebSocket（Task + 全局事件）；TCP/UDP 浏览器不可行 |
| W4 数据缓存与文件 | ✅ 完成 | 持久化、batch、FileSystemManager 主体、openDocument/saveFileToDisk；`saveFileSync` 因 Blob 无法同步读而缺席 |
| W5 媒体采集与播放 | 🟡 部分 | innerAudio、backgroundAudio、recorder、旧版 play/pause/stopVoice 与 startRecord/stopRecord、saveMediaToPhotosAlbum；camera/video/live-player/WebAudio 缺（需要组件侧承载） |
| W6 位置与传感器 | ✅ 完成 | 定位/模糊定位/持续更新、加速度计/罗盘/陀螺仪/设备运动、电池、键盘高度 |
| W7 Worker | ✅ 完成 | 编译层产出 + Blob Worker + `worker` 全局 bootstrap + 消息排队 |
| iOS 宿主 | 🟡 部分 | 113/142 个 handler key（身份、设置、剪贴板、批量存储、网络、WebSocket、TCP/UDP、电量与电量事件、震动、屏幕亮度、常亮、toast/loading/modal/actionSheet、四类运动传感器、定位、沙盒文件系统、文档预览与另存、HEVC、录音源、输入框选区、蓝牙扫描与 GATT、iBeacon、电话/短信/通讯录/日历、录屏/无障碍检测、音频中断、本地 IP、视频压缩/编辑、打开地图、退出/重启小程序），媒体、NFC 等仍缺 |

语义覆盖从 20.6% 提升到 72.5%，官方 demo 在范围内的缺口从 61 降到 39。

### 4.3 后续三条线

剩余 149 个缺口不在同一个层面，下一阶段建议按线推进，而不是继续加表项：

1. **组件承载线（16 个）**：`createCameraContext` / `createVideoContext` / `createLivePlayerContext` /
   `createMapContext` / `createWebAudioContext` / `createOffscreenCanvas` / 图片视频编辑。前提是先把
   `<camera>`/`<video>`/`<map>` 做到可承载（当前 39/60 标签里这几个仍是占位），做完再让 API 控制组件实例。
2. **devtool chrome 线（14 个）**：`setTopBarText`、`setBackgroundColor`、`setBackgroundTextStyle`、
   `hideHomeButton`、`setWindowSize`、window/key 事件、`enableAlertBeforeUnload`。改
   `apps/devtool/src/host-api.ts` 的 `onNavigation` 动作 + `PreviewStage` 渲染，浏览器宿主保持诚实失败。
3. **宿主插件线（71 个）**：蓝牙/WiFi/NFC/HCE/Beacon、TCP/UDP、支付、跨小程序、广告。产出应是
   “能力矩阵 + 宿主插件接口”，不是逐条实现；`canIUse` 由宿主能力上报回答。

iOS 侧同理：媒体、传感器、Worker 三族的 Swift handler 补上后，`IOS_HOST_API_KEYS` 会从 38 继续上升，
`canIUse` 也会随之变真——列表与实现的漂移已由 `host-capabilities.test.ts` 兜住。

### 4.2 最终验证记录（2026-11-20）

| 检查 | 命令 | 结果 |
| --- | --- | --- |
| 覆盖率基线 | `pnpm api:coverage --check` | 277 / 349 名字（79.4%），语义 72.5%，demo 缺口 39 |
| 单元测试 | `pnpm test` | 837 个用例全部通过 |
| 验收门禁 | `pnpm accept:glass-easel` | 49.6s，六段浏览器全绿（含 API probe） |
| iOS 类型检查 | `pnpm --filter @tiny-devkit/host-ios typecheck` | 通过 |
| iOS 模拟器构建 | `xcodebuild -scheme TinyHost -sdk iphonesimulator ARCHS=arm64` | BUILD SUCCEEDED |

### 4.5 第二阶段增量（第 30–50 轮）

| 批次 | 内容 | 效果 |
| --- | --- | --- |
| iOS 传感器 | 加速度计/陀螺仪/设备运动/罗盘（CoreMotion + CLLocationManager heading） | iOS +2 能力 key，16 个 API 转真 |
| iOS 定位 | get/fuzzy/start/startBackground/stop（CLLocationManager + 权限映射） | iOS +5 key，事件走 locationChange |
| iOS 文件系统 | 11 个 fs.*（沙盒 Documents/usr，sync+async） | iOS +11 key，FMS 全方法可用 |
| iOS 文档 | openDocument（UIDocumentInteractionController）+ saveFileToDisk（分享面板） | iOS +2 key |
| iOS 设备 | 屏幕亮度读写、常亮、电池快照与事件、HEVC 检测、录音源 | iOS +4 key |
| iOS WebSocket | URLSessionWebSocketTask 三件套 | iOS +3 key，W3 双端闭环 |
| iOS 输入/画中画 | 输入框选区、PiP 查询（如实 false） | iOS +2 key |
| devtool chrome | topBarText/背景色/背景文字样式/窗口尺寸/离开确认/home 按钮 | +7 API（partial），语义 +7 |
| 键盘事件 | on/offKeyDown、on/offKeyUp（同源 iframe capture） | +4 API（real），语义 +4 |
| 组件线 | createOffscreenCanvas（同步 canvas adapter） | +1 API（partial），语义 +1 |
| iOS 蓝牙 | CoreBluetooth 适配器 + 发现 + 连接 + GATT（服务/特征/读写/notify/RSSI/MTU，27 个 API） | 语义 +27 |
| iOS Beacon | CoreLocation iBeacon ranging（start/stop/get/update/serviceChange，7 个 API） | 语义 +7 |
| iOS 通讯 | 电话、短信、通讯录、日历（5 个 API） | 语义 +5 |
| iOS 检测与音频 | 录屏检测、无障碍、调试开关、音频中断、innerAudio 选项（10 个 API） | 语义 +10 |
| iOS 套接字 | TCP/UDP 客户端 + 本地 IP（3 个 API） | 语义 +3 |
| 视频上下文与原生编辑 | createVideoContext（组件命令）+ 压缩/编辑视频 + openLocation（4 个 API） | 语义 +4 |
| iOS 生命周期 | exitMiniProgram / restartMiniProgram（2 个 API） | 语义 +2 |
| iOS 网络传输 | downloadFile / uploadFile（URLSession 下载与 multipart 上传，含 taskProgress/abortTask） | iOS 113/142 handler key |
| 媒体长尾 | playVoice/pauseVoice/stopVoice、startRecord/stopRecord、saveMediaToPhotosAlbum | +6 API（partial），语义 +6 |

阶段净增：**在范围名字 210 → 219，语义覆盖 53.0% → 55.9%，iOS 能力 61 → 69 / 105**。

## 5. 第一批 PR（建议）

1. **PR-1（W0）**：`packages/api/src/catalog.ts` + `scripts/checks/api-coverage.mjs` + `pnpm api:coverage`，
   零行为变化；150 个排除项登记为 `excluded`。
2. **PR-2（W0）**：假成功清零 + `canIUse` 与实现对齐，测试断言“每个 non-stub API 至少有一个 handler key”。
3. **PR-3（W1）**：快赢池第一批（界面 + 基础，约 25 个）。
4. **PR-4（W2）**：临时文件注册表 + `chooseImage` + `previewImage` + `saveImageToPhotosAlbum`。

## 6. 回归与度量

- **`pnpm api:coverage`**：分母 349；输出 名字/语义/demo 命中/iOS 对齐/假成功；阈值只升不降。
- **demo 命中清零**：`tests/apps/wechat-demo` 静态扫描出的 61 个在范围缺口作为红榜。
- **双宿主门**：新 API 必须有浏览器 + iOS 两个 handler，或显式登记为“本宿主不支持”。
- **契约测试**：`apiName:ok` / `apiName:fail <reason>`、`success→complete` 顺序、Promise 与回调二选一。
- **C 层只减不增**：37 是当前基线，任何新增桩都要在 PR 里写明归属。
- **新增 fixture**：`tests/apps/api` 按域一页，覆盖“能成功”和“该失败”两条路径。

## 7. 不做什么

- **不对排除分类做任何实现**：包括“先放个 noop 占位”。150 个名字里缺少的继续保持 `undefined`，
  已有的桩改成诚实失败；需要时再解禁，不动架构。
- **不批量造假 stub**：`ADR-0027` 用 `undefined` + `UNSUPPORTED_API` 表达“没有”，
  批量 noop 会让 `typeof` 特性检测全部失效，比缺更糟。
- **不在 service 层造宿主能力**：文件、网络、媒体、权限都必须在 host handler 里。
- **不为分数补条目**：每个条目必须有一条能跑通的 fixture 路径。
- **不把 `worklet` 和 `createWorker` 混为一谈**：前者属 Skyline，保持 noop；后者是 WebView 能力，在 W7。

## 8. 风险

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 身份 Mock 与真实后端不一致 | Mock 的 code/profile 换不到真 session，业务上线才发现 | 宿主可配置、devtool 可切换；文档与 `getAccountInfoSync` 明确标注“宿主 Mock” |
| 排除数据分析导致 demo 调用 `reportEvent` 抛错 | demo 部分页面的按钮失效 | 接受；demo 只作探针，不作业务验收 |
| 临时文件与持久文件路径语义混淆 | 上传/预览/保存互相不认账 | W2 定死 host 拥有句柄，W4 只做持久层 |
| iOS 宿主能力长期落后 | `canIUse` 在 iOS 上继续失真 | W0 的宿主能力上报作为硬门 |
| 分类归口靠键名近似 | 分母与优先级可能偏差 | W0 用官方文档目录校正，偏差超 5% 就重算 |
| WebSocket 走 bridge 的流式改造 | 影响 bridge 协议稳定性 | 单独 ADR，先做 `onChunkReceived` 验证通道 |

## 附录 A：剩余 72 个缺口的归因（2026-11-19）

继续堆 API 层的收益已经很小：剩下的缺口大多不在 `@tiny-devkit/api`，而在组件、devtool UI 或浏览器能力边界。

| 原因 | 数量 | 代表 API | 建议 |
| --- | ---: | --- | --- |
| 浏览器无对应能力 | 19 | 蓝牙 30+、WiFi/NFC/HCE/Beacon 20+、`createTCPSocket`/`createUDPSocket`、`sendSms`、通讯录/日历、录屏、`getBackgroundFetchData` | 不实现；W8 只产出能力矩阵 |
| 需要内置组件或宿主 UI 承载 | 16 | `createCameraContext`/`createVideoContext`/`createLivePlayerContext`、`createWebAudioContext`、`createMapContext`、`editImage`/`openVideoEditor`、`chooseLocation`/`openLocation` | 与组件波次一起做；先补 §4.4 的组件命令通道 |
| 需要页面 chrome | 14 | `setTopBarText`/`setBackgroundColor`/`setBackgroundTextStyle`/`hideHomeButton`/`setWindowSize`、window/key 事件、`enableAlertBeforeUnload`、preload 系列 | devtool 预览层 + 能力上报；浏览器诚实失败 |
| 自定义路由语义未确认 | 14 | `onAppRoute`/`onBeforePageLoad` 等 | 先在微信模拟器确认再实现 |
| 跨小程序生态 | 5 | `navigateToMiniProgram`/`openEmbeddedMiniProgram` | 宿主插件接口，浏览器无目标 |
| 其他未排期 | 8 | `updateWeChatApp`、`setInnerAudioOption`、`loadBuiltInFontFace`、`createCacheManager`、音频中断事件 | 逐项评估 |

其中「浏览器无对应能力」的 19 个、组件承载 16 个主要靠原生/组件线消化；`api:coverage` 的语义覆盖再往上走，需要先做组件与 devtool 的基础设施，而不是继续加表项。

### 4.4 组件上下文为什么还没做

`createCameraContext` / `createVideoContext` / `createLivePlayerContext` / `createMapContext` 要操作的是
**渲染侧的组件实例**（播放、seek、相机参数、地图中心），而 service 侧只持有逻辑树。

现有的 service→render 路径其实有两条：

- **bridge 控制调用**：`createRenderRpc`（`packages/runtime/src/service/render-bridge/rpc.ts`）用
  `connection.call(TREE_PROTOCOL.domain, ...)` 请求渲染侧；`packages/runtime/src/render/thread.ts`（约 594 行）
  用 `connection.onControl(...)` 应答 measure / queryView / intersection / canvas measure。请求-响应语义是现成的。
- **canvas 中继**：service iframe 通过 `window.parent.postMessage` 把请求交给宿主页，宿主页再转给 render
  （`hosts/web/src/canvas-bridge.ts` 的 `requestCanvasHandoff`），这是跨 iframe 的同源消息通道。

所以缺的不是 RPC 管道，而是三块具体能力：

1. **协议方法**：`packages/runtime/src/tree-protocol/protocol.ts` 增加组件命令域（例如
   `component.invoke { componentId | selector, method, args }`），并在 `render/thread.ts` 注册对应 `onControl`。
2. **render 侧实例分发**：`renderer` 目前只有 `measure` / `query` / `observeIntersection` 等节点级能力，
   没有“按组件 id 取实例并调用方法”的入口。需要在 glass render tree（`hosts/web`）补一个受控的
   `invokeComponent(id, method, args)`：方法白名单、参数与返回值必须可结构化克隆。
3. **service 侧 API 面**：每个上下文对象的方法表（map / video / camera），以及 `ApiContext` 上的适配器——
   参照 `createOffscreenCanvas`：类型定义在 `packages/api/src/context.ts`，由 `hosts/web/src/service-entry.ts`
   注入实现。

剩余缺口的 iOS 落地评估见 [api-ios-gap-matrix.md](api-ios-gap-matrix.md)（哪些能原生实现、哪些需要权限、哪些不可行）。

协议与方法白名单的提案见 [ADR-0023](adr/0023-component-command-channel.md)。三块已按 ADR 落地第一刀：
`component.invoke` 控制域（含 Rust 侧 `ProtocolDomain::Component`）、`render/thread.ts` 的分发、
`hosts/web` 的 `invokeComponent`（白名单 + `tiny:command` 事件）、`@tiny-devkit/api` 的 `createMapContext`
（`getCenterLocation` / `moveToLocation` / `getScale`）。video/camera 需要扩展各标签的白名单后再打开。

浏览器实测（2026-11-20，wechat-demo 地图页，组件 `id="map"`）：`getScale` 返回 18；
`getCenterLocation` 返回 `23.099994 / 113.32452`；`moveToLocation(31.23, 121.47)` 后读数与渲染侧
`<tiny-map latitude/longitude>` 同步变为新坐标。没有活动页面时命令立即以 `no active page` 失败，
不再等桥接的 30s 超时。
