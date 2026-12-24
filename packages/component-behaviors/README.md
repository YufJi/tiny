# @tiny/component-behaviors

Platform-neutral glass-easel **behavior** layer shared by Tiny's built-in component implementations. It is the JS half of the WeChat-style split:

- WeChat's `WAWebview.js` (WebView renderer) and `WARenderContext.js` (Skyline renderer) each define their own built-in templates/styles, but both compose the same *behavior* semantics (base/aria, hover, disabled, label target, group/item, touch tracking, size normalization, class prefix).
- Tiny mirrors that: `hosts/web-components` owns WebView DOM templates/styles and DOM-only behaviors (`native*`, `htmlParse`, `scroller`, …); `hosts/skyline-components` owns Skyline templates/state classes/UA styles; **shared behaviors live here** and both hosts import the same factories.

## Contents

- `base` — hidden/aria/tabindex properties, `applyAriaRole`, `setAriaRoleDefault`, and host helper methods.
- `hover` — hover/touch timers, `hover-class` application, hover stop propagation.
- `disabled` — disabled property + aria-disabled/related label aria (WebView side effects; guarded through optional runtime hooks).
- `labelTarget` / `labelAria` — label activation listener contract and aria helpers.
- `classPrefix`, `sizeNormalizer` (rpx → vw via `@tiny/css-units`), `touchTrack` (glass-easel event based tracking).
- `group` / `item` — checkbox/radio group membership and change dispatch.
- `findAncestorWithBehavior`, `bindHostListeners` / `unbindHostListeners` — shared helpers.
- `BUILTIN_BEHAVIOR_IDS`, public `wx://*` behavior registry (`createPublicBuiltinBehaviors`).

## Usage

```ts
import { createSharedBehaviors } from '@tiny/component-behaviors'

const behaviors = createSharedBehaviors(componentSpace)
componentDefinition.behavior(behaviors.base) // WebView and Skyline both use the same object factory
```

The factory must be called once per `ComponentSpace`; both hosts cache their instances (`createBuiltinBehaviors` in `hosts/web-components`, `getSkylineSharedBehaviors` in `hosts/skyline-components`).

Renderer-specific behavior stays in the host:
- WebView: `autofill`, `dataComponent`, `htmlParse`, `keyboardAccessoryHost`, `native`, `nativeCover`, `nativeHover`, `positioning*`, `quillCore`, `reload`, `scroller`.
- Skyline: native Rust hover/gesture semantics, class toggling (`toggleNodeClass(..., TEMP_EXTRA)`) and its UA CSS.
