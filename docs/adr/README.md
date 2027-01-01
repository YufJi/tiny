# Architecture Decision Records (ADR)

本目录记录 `tiny-devkit/tiny` 核心引擎的架构决策。所有 **Accepted** 的 ADR 保留历史正文不变；当后续决策演进或推翻旧方案时，在旧 ADR 顶部 `## Status` 标明 `Amended by` 或 `Superseded by`，并同步更新本索引。

- 现行模块边界与工程事实请优先查阅各包的 `CONTEXT.md`（入口：[CONTEXT-MAP.md](../../CONTEXT-MAP.md)）。
- 状态图例：
  - **Active**：当前直接生效的核心决策
  - **Amended / Extended**：核心原则仍成立，部分协议、接口或路径已由后续 ADR 演进（读前先看该文件顶部 `## Status` 说明）
  - **Superseded**：已被后续 ADR 替代，仅保留用于历史溯源与防止外部链接断裂

---

## 核心架构与双树协议

| ADR | 标题 | 状态 | 演进 / 替代关系 |
| --- | --- | --- | --- |
| [0001](./0001-adopt-glass-easel-runtime-boundary.md) | Adopt glass-easel as the runtime core | Amended | Amended by 0006, 0009, 0012, 0035, 0036 |
| [0005](./0005-separate-compatibility-and-engine-naming.md) | Separate compatibility input from Tiny engine naming | Active | — |
| [0006](./0006-wechat-split-tree.md) | WeChat-style split trees for service logic and render | Amended | Amended by 0019, 0035, 0037 |
| [0019](./0019-runtime-thread-first-layout.md) | Thread-first runtime layout and transitive layer checks | Active | Supersedes directory clause of 0006 |
| [0035](./0035-service-owned-wxml-tree.md) | Service glass-easel owns the user WXML tree | Active | Supersedes 0010, 0018, 0020; extended by 0037 |
| [0037](./0037-perf-dx-pipeline-and-binary-protocol.md) | Performance & DX Pipeline (Perfetto, binary TSNO, parallel warmup, HMR, Explorer, CDP) | Active | Extends 0009, 0016, 0035, 0036 |

## Bridge、HostCore 与宿主边界

| ADR | 标题 | 状态 | 演进 / 替代关系 |
| --- | --- | --- | --- |
| [0003](./0003-devtool-runtime-protocol.md) | Devtool runtime protocol | Amended | Amended by 0004, 0009, 0016, 0037 |
| [0004](./0004-tiny-bridge-protocol.md) | Tiny bridge transport and command semantics | Amended | Amended by 0006, 0011, 0012, 0016, 0035, 0037 |
| [0009](./0009-rust-host-core.md) | Rust HostCore shared by native hosts and the web devtool | Amended | Amended by 0012, 0016, 0036, 0037 |
| [0011](./0011-host-authoritative-state.md) | Host-authoritative system/storage state and a synchronous host channel | Amended | Supersedes sync section of 0004; amended by 0013, 0016 |
| [0012](./0012-host-owned-connections.md) | Host-owned connections and host-composed API context | Amended | Refines 0011; amended by 0016 |
| [0013](./0013-concrete-host-sync-facts.md) | Concrete hosts own synchronous system/storage facts | Amended | Refines 0011, 0012; amended by 0016 |
| [0016](./0016-pure-js-bridge-host-handle.md) | Pure JS bridge with a host-injected communication handle | Extended | Consolidates former 0014 & 0015; extended by 0037 |
| [0038](./0038-renderer-component-decoupling-and-host-composition.md) | Renderer/component decoupling and standalone host composition layer (`tiny-host`) | Active | Extends 0012, 0035 |
| [0039](./0039-desktop-companion-ide-and-hybrid-host.md) | Desktop Companion IDE, hybrid Electron host, and dual-track debugger | Active | Extends 0009, 0036, 0037, 0038; supersedes desktop surface/compiler clauses of 0036 |

## 运行时语义、事件、WXS 与兼容面

| ADR | 标题 | 状态 | 演进 / 替代关系 |
| --- | --- | --- | --- |
| [0007](./0007-wxs-render-event-runtime.md) | Shared WXS runtime and render event execution | Amended | Amended by 0035, 0037 |
| [0008](./0008-event-compositor.md) | Event compositor at the render host | Active | — |
| [0017](./0017-set-data-callback-after-render.md) | Run `setData` completions after the render update | Active | — |
| [0021](./0021-component-ready-after-first-render.md) | Component `ready` waits for `onLoad` and the first render | Active | Revised by 0035 |
| [0022](./0022-inline-rpx-at-template-boundary.md) | Inline `rpx` is converted at the template boundary | Active | — |
| [0023](./0023-component-command-channel.md) | A component command channel for context APIs | Active | Context identity updated by 0035 |
| [0023b](./0023b-event-mark-and-longpress.md) | Event `mark` and longpress tap suppression | Amended | Disambiguated from 0023; amended by 0035 |
| [0024](./0024-data-copy-and-group-set-data.md) | Data ownership on setData and `groupSetData` | Active | — |
| [0025](./0025-animation-protocol-and-virtual-host.md) | WeChat's animation protocol and logical `virtualHost` hosts | Amended | Amended by 0035 |
| [0026](./0026-host-api-failures.md) | Unimplemented host API handlers fail instead of reporting `ok` | Active | — |
| [0027](./0027-honest-compatibility-surface.md) | An honest compatibility surface (unknown APIs, SDK version, stubs) | Active | — |
| [0028](./0028-wechat-builtin-behavior-inventory.md) | Built-in `wx://` behavior inventory | Active | — |

## Skyline 原生渲染引擎

| ADR | 标题 | 状态 | 演进 / 替代关系 |
| --- | --- | --- | --- |
| [0036](./0036-skyline-render-object-and-ffi.md) | Skyline persistent RenderObject tree, binary RenderOp, and C FFI contract | Amended | Amended by 0037, 0039 & multi-repo split (`#68`) |

## 已取代（历史参考）

| ADR | 标题 | 状态 | 替代者 |
| --- | --- | --- | --- |
| [0010](./0010-render-path-parity.md) | Render-path parity with WeChat (definition over the bridge, two evaluations) | Superseded | [ADR-0035](./0035-service-owned-wxml-tree.md) |
| [0018](./0018-pageframe-render-ownership.md) | Render pageframe owns WXML evaluation and diff | Superseded | [ADR-0035](./0035-service-owned-wxml-tree.md) |
| [0020](./0020-render-local-element-identity.md) | Element identity stays render-local | Superseded | [ADR-0035](./0035-service-owned-wxml-tree.md), [ADR-0037](./0037-perf-dx-pipeline-and-binary-protocol.md) |

---

## 缺号与归档说明

- **`0002`（`create-compiler-next`）**：历史 Webpack 4 迁移记录，已无外部引用，已在清理中移除（git 历史保留）。
- **`0014` / `0015`**：早期同步通道草案，已合并进 [ADR-0016](./0016-pure-js-bridge-host-handle.md) 并移除。
- **`0029`–`0034`**：WebView 内置组件视觉/布局基线对齐切片，已移至 [docs/archive/visual-baselines/](../archive/visual-baselines/) 归档。

## 维护规则

1. 新增 ADR 前先查阅本表，避免重复编号或遗漏关联决策。
2. 新 ADR 若修改或推翻既有 ADR，必须在同一个 PR 中更新旧 ADR 的 `## Status` 与本索引表，并删除已经失效的旧 `_Update_` 注释。
3. 单次组件视觉对齐或 bugfix 验收记录不再作为 ADR 编号，写入对应包文档或测试基线即可。
