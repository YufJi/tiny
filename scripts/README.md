# scripts/

Core repository automation for `tiny-devkit/tiny`:

- `checks/check-core-boundaries.mjs` — asserts zero host/tooling/site/test directories or dependencies exist in the core repo
- `checks/check-runtime-purity.mjs` — asserts `@tiny-devkit/runtime`, `@tiny-devkit/api`, and `@tiny-devkit/wxs-runtime` stay free of host globals
- `checks/check-runtime-layers.mjs` — enforces unidirectional internal runtime layers and `@tiny-devkit/api` isolation
- `checks/check-skyline-layers.mjs` — enforces the 6-layer Dart DAG in `renderers/skyline-flutter` and Rust module boundaries in `native/skyline-core`
- `checks/api-coverage.mjs` — reports `wx.*` API catalog coverage
- `release/release-packages.mjs` — packs the 14 publishable `@tiny-devkit/*` core packages into `.cache/release-packages`
