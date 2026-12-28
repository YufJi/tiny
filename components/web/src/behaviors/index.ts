import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createAutofillBehavior } from './autofill'
import { createDataComponentBehavior } from './dataComponent'
import { createKeyboardAccessoryHostBehavior } from './keyboardAccessoryHost'
import { createHtmlParseBehavior } from './htmlParse'
import { createNativeBehavior } from './native'
import { createNativeCoverBehavior } from './nativeCover'
import { createNativeHoverBehavior } from './nativeHover'
import { createPositioningContainerBehavior } from './positioningContainer'
import { createQuillCoreBehavior } from './quillCore'
import { createPositioningTargetBehavior } from './positioningTarget'
import { createReloadBehavior } from './reload'
import { createScrollerBehavior } from './scroller'
import {
  createSharedBehaviors,
  createPublicBuiltinBehaviors,
  getPublicBuiltinBehaviors,
  publicBuiltinBehaviorIds,
  BUILTIN_BEHAVIOR_IDS,
  bindHostListeners,
  unbindHostListeners,
} from '@tiny-devkit/components-behaviors'

export {
  BUILTIN_BEHAVIOR_IDS,
  bindHostListeners,
  unbindHostListeners,
  findAncestorWithBehavior,
  createSharedBehaviors,
  createBaseBehavior,
  createClassPrefixBehavior,
  createDisabledBehavior,
  createGroupBehavior,
  createHoverBehavior,
  createItemBehavior,
  createLabelAriaBehavior,
  createLabelTargetBehavior,
  createSizeNormalizerBehavior,
  createTouchTrackBehavior,
  createPublicBuiltinBehaviors,
  getPublicBuiltinBehaviors,
  publicBuiltinBehaviorIds,
} from '@tiny-devkit/components-behaviors'
export type {
  AriaRuntime,
  GroupHandler,
  HostClassElement,
  HostEvent,
  HostListenable,
  HoverRuntime,
  HoverTimer,
  ItemRuntime,
  LabelAriaRuntime,
  LabelTargetRuntime,
  SharedBehaviors,
  TouchTrackEvent,
} from '@tiny-devkit/components-behaviors'
export type { ReloadState } from './types'
export type { PositionBox, PositioningContainerHost } from './positioningTarget'

/**
 * WebView-specific built-in behaviors. The renderer-independent behaviors
 * (base/aria, hover, disabled, label target, group/item, touch tracking,
 * size normalization, class prefix) live in @tiny-devkit/components-behaviors and are
 * shared with the Skyline client built-ins.
 */
export function createBuiltinBehaviors(space: glassEasel.ComponentSpace) {
  const shared = createSharedBehaviors(space)
  const behaviors = {
    ...shared,
    reload: createReloadBehavior(space),
    autofill: createAutofillBehavior(space),
    keyboardAccessoryHost: createKeyboardAccessoryHostBehavior(space),
    dataComponent: createDataComponentBehavior(space),
    positioningTarget: createPositioningTargetBehavior(space),
    positioningContainer: createPositioningContainerBehavior(space),
    native: createNativeBehavior(space),
    nativeCover: createNativeCoverBehavior(space),
    nativeHover: createNativeHoverBehavior(space),
    htmlParse: createHtmlParseBehavior(space),
    quillCore: createQuillCoreBehavior(space),
    scroller: createScrollerBehavior(space),
  }
  // `wx://` ids are a separate (public) registry; built-ins compare the marker
  // behaviors by identity because glass-easel resolves behavior strings by URL.
  const publicBehaviors = createPublicBuiltinBehaviors(space, behaviors)
  return {
    ...behaviors,
    formField: publicBehaviors.markers.formField,
    formFieldGroup: publicBehaviors.markers.formFieldGroup,
    formFieldButton: publicBehaviors.markers.formFieldButton,
  }
}

export type BuiltinBehaviors = ReturnType<typeof createBuiltinBehaviors>
