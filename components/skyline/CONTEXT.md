# Skyline Components Context (`@tiny-devkit/components-skyline`)

Built-in Skyline component definitions and UA stylesheets registered into the client service thread via `bootServiceThread({ builtinComponents })`.

## Module Layout

- `src/runtime/`: shared Skyline component helpers (`types.ts`, `template.ts`, `shared-behaviors.ts`, `worklet-events.ts`, `asset-transform.ts`, `view-events.ts`). Consumes canonical Worklet symbols/serializer from `@tiny-devkit/manifest` and `TINY_ENGINE_NAMING.skylineBuiltinPrefix`.
- `src/styles/`: domain-split pure UA CSS files (`base.css`, `button.css`, `form-controls.css`, `overlay-feedback.css`) compiled by `scripts/build-styles.mjs` into gitignored `src/generated/styles.ts` and re-exported from `src/styles/index.ts`.
- `src/components/`:
  - `gesture/`: Skyline gesture-handler wrappers
  - `scroll/`: `sliver-builders.ts`, `swiper.ts`, `picker-view.ts` (resolves `rpx` scale dynamically from `wx.getSystemInfoSync().windowWidth`)
  - `form/`: `form.ts`, `button.ts`, `switch.ts`, `checkable.ts`, `slider.ts`, `label.ts`, `picker.ts`
  - `rich-text/`: `html-parser.ts`, `render-tree.ts`, `index.ts`
  - `feedback/`, `movable/`, `navigation/`, `overlay/`, `media/`
- `src/provider.ts`: thin registration facade assembling all built-in components.

## Invariants

- Built-in internal style segments use `glassEasel.StyleSegmentIndex.TEMP_EXTRA` (never magic numbers).
- Components access host APIs through the injected `SkylineWxApiPort` rather than ad-hoc global casting.
- Rendering happens in Rust `native/skyline-core` + Flutter `renderers/skyline-flutter`, never DOM.
