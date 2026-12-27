import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createBaseBehavior } from './base'
import { createClassPrefixBehavior } from './classPrefix'
import { createDisabledBehavior } from './disabled'
import { createGroupBehavior } from './group'
import { createHoverBehavior } from './hover'
import { createItemBehavior } from './item'
import { createLabelAriaBehavior } from './labelAria'
import { createLabelTargetBehavior } from './labelTarget'
import { createSizeNormalizerBehavior } from './sizeNormalizer'
import { createTouchTrackBehavior } from './touchTrack'

/**
 * Behaviors shared by both renderers' built-in components.
 *
 * WebView and Skyline each define their own components/templates/styles (like
 * WeChat's WAWebview.js vs WARenderContext.js), but the behavior semantics
 * (base/aria, hover, disabled, label target, group/item, touch tracking,
 * size normalization, class prefix) are renderer-independent glass-easel code.
 */
export function createSharedBehaviors(space: glassEasel.ComponentSpace) {
  return {
    base: createBaseBehavior(space),
    hover: createHoverBehavior(space),
    sizeNormalizer: createSizeNormalizerBehavior(space),
    classPrefix: createClassPrefixBehavior(space),
    touchTrack: createTouchTrackBehavior(space),
    group: createGroupBehavior(space),
    item: createItemBehavior(space),
    disabled: createDisabledBehavior(space),
    labelAria: createLabelAriaBehavior(space),
    labelTarget: createLabelTargetBehavior(space),
  }
}

export type SharedBehaviors = ReturnType<typeof createSharedBehaviors>
