# Native Skyline Core Context (`native/skyline-core`)

Pure Rust Skyline layout, style, animation, Worklet, hit-test, and binary `RenderOp` v1 engine.

## Acyclic Layer Map

Enforced by `pnpm check:skyline-layers`:

```text
geometry (Layer 0, zero float-pigment deps) + render_op
   ▲
   ├── style/      (css_vars, bincode, animation_spec, resolve, computed)
   ├── animation/  (keyframes, view_animation, transition)
   ├── layout/     (forest_style, forest_node — RAII ForestHandle)
   ├── hit_test
   ├── render_commit
   └── worklet/    (physics, runtime, style_bridge)
          ▲
          └── tree/ (node, attrs, mutate, animations, style_pass, materialize, layout_pass, query)
```

## Key Invariants

- `geometry.rs` has zero `float-pigment-*` dependencies so `style/`, `animation/`, `hit_test`, and `worklet/` share math/transform/curve primitives without cycles.
- `style/` never depends on `animation/`, `layout/`, `hit_test`, `worklet/`, or `tree/`.
- `hit_test.rs` never depends on `animation/` or `layout/`.
- End-to-end integration tests live in `tests/integration.rs`; crate root `src/lib.rs` is a pure re-export facade.
