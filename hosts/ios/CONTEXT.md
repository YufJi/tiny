# iOS Host Package Context (`@tiny-devkit/host-ios`)

Vite bundle producing the two JS assets embedded into `ios/TinyKit`:
- `src/service/`: JSCore service-thread entry (`entry.ts`, `start.ts`, `transport.ts`, `capabilities.ts`, `skyline-bridge.ts`).
- `src/web/`: WKWebView render-thread entry built on `@tiny-devkit/host-web`.

## Service Layer Split

- `transport.ts`: JSCore timer polyfill and host-bridge message transport.
- `capabilities.ts`: declared iOS host API capabilities (`IOS_HOST_API_KEYS`), checked by `@tiny-devkit/api` capability parity tests.
- `skyline-bridge.ts`: installs `@tiny-devkit/manifest` `NativeWorkletHost` over JSCore `__tinyWorklet*` globals and wires `createSkylineComponentProvider`.
- `start.ts`: thin assembly booting `bootServiceThread`.
