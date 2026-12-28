import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSharedBehaviors, type SharedBehaviors } from '@tiny-devkit/components-behaviors'

const cache = new WeakMap<glassEasel.ComponentSpace, SharedBehaviors>()

/** Renderer-independent behavior instances for this Skyline ComponentSpace. */
export function getSkylineSharedBehaviors(space: glassEasel.ComponentSpace): SharedBehaviors {
  let behaviors = cache.get(space)
  if (!behaviors) {
    behaviors = createSharedBehaviors(space)
    cache.set(space, behaviors)
  }
  return behaviors
}
