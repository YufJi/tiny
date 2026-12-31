import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { BUILTIN_COMPONENT_TAGS, BUILTIN_HOST_TAG_PREFIX, type BuiltinComponentTag } from './tags'
import { TINY_ENGINE_NAMING } from '@tiny-devkit/manifest'
import { builtinTemplate, internalTemplate } from './templates'
import { createBuiltinBehaviors, getPublicBuiltinBehaviors } from './behaviors'
import {
  BUILTIN_BASE_STYLES,
  BUILTIN_COMPONENT_STYLES,
  BUILTIN_HOST_STYLES,
} from './styles'
import {
  EVENT_RETURN_TOKEN_FIELD,
  applyKeyboardListenerReturn,
  registerKeyboardListenerTarget,
} from './host-keyboard'
import type { BuiltinComponentDefinitions } from './contract'
import type { BuiltinContext, BuiltinComponentFactoryOptions } from './types'
import { defineView } from './components/view'
import { defineGridView } from './components/grid-view'
import { defineCoverView } from './components/cover-view'
import { defineCoverImage } from './components/cover-image'
import { defineRootPortal } from './components/root-portal'
import { definePageContainer } from './components/page-container'
import { defineMovableArea } from './components/movable-area'
import { defineMovableView } from './components/movable-view'
import { definePageMeta } from './components/page-meta'
import { defineNavigationBar } from './components/navigation-bar'
import { defineButton } from './components/button'
import { defineText } from './components/text'
import { defineRichText } from './components/rich-text'
import { defineLabel } from './components/label'
import { defineInput } from './components/input'
import { defineCheckbox } from './components/checkbox'
import { defineCheckboxGroup } from './components/checkbox-group'
import { defineRadio } from './components/radio'
import { defineRadioGroup } from './components/radio-group'
import { defineIcon } from './components/icon'
import { defineImage } from './components/image'
import { defineAudio } from './components/audio'
import { defineVideo } from './components/video'
import { defineMap } from './components/map'
import { defineNavigator } from './components/navigator'
import { defineScrollView } from './components/scroll-view'
import { defineSlider } from './components/slider'
import { defineProgress } from './components/progress'
import { defineSwitch } from './components/switch'
import { defineSwiper } from './components/swiper'
import { defineSwiperItem } from './components/swiper-item'
import { defineMatchMedia } from './components/match-media'
import { defineCanvas } from './components/canvas'
import { defineTextarea } from './components/textarea'
import { defineForm } from './components/form'
import { definePicker } from './components/picker'
import { definePickerView } from './components/picker-view'
import { definePickerViewColumn } from './components/picker-view-column'
import { defineWebView } from './components/web-view'

export { BUILTIN_COMPONENT_TAGS }
export { getPublicBuiltinBehaviors }
export { transformTextContent } from './components/text/content'
export { default as PRECOMPILED_BUILTIN_TEMPLATES } from './generated/templates'
export {
  EVENT_RETURN_TOKEN_FIELD,
  applyKeyboardListenerReturn,
  registerKeyboardListenerTarget,
}
export { BUILTIN_BASE_STYLES, BUILTIN_COMPONENT_STYLES, BUILTIN_HOST_STYLES }
export type { BuiltinComponentTag }
export type { BuiltinComponentFactoryOptions, BuiltinContext } from './types'
export type {
  BuiltinComponentDefinitions,
  BuiltinComponentFactory,
  BuiltinComponentFactoryContext,
  BuiltinHostEventSource,
} from './contract'

type DefinitionFactory = (ctx: BuiltinContext) => glassEasel.GeneralComponentDefinition

const DEFINITION_FACTORIES: Record<BuiltinComponentTag, DefinitionFactory> = {
  view: defineView,
  'grid-view': defineGridView,
  'cover-view': defineCoverView,
  'cover-image': defineCoverImage,
  'root-portal': defineRootPortal,
  'page-container': definePageContainer,
  'movable-area': defineMovableArea,
  'movable-view': defineMovableView,
  'page-meta': definePageMeta,
  'navigation-bar': defineNavigationBar,
  button: defineButton,
  text: defineText,
  'rich-text': defineRichText,
  label: defineLabel,
  input: defineInput,
  checkbox: defineCheckbox,
  'checkbox-group': defineCheckboxGroup,
  radio: defineRadio,
  'radio-group': defineRadioGroup,
  icon: defineIcon,
  image: defineImage,
  audio: defineAudio,
  video: defineVideo,
  map: defineMap,
  navigator: defineNavigator,
  'scroll-view': defineScrollView,
  slider: defineSlider,
  progress: defineProgress,
  switch: defineSwitch,
  swiper: defineSwiper,
  'swiper-item': defineSwiperItem,
  'match-media': defineMatchMedia,
  canvas: defineCanvas,
  textarea: defineTextarea,
  form: defineForm,
  picker: definePicker,
  'picker-view': definePickerView,
  'picker-view-column': definePickerViewColumn,
  'web-view': defineWebView,
}

export function createBuiltinComponents(
  space: glassEasel.ComponentSpace,
  options: BuiltinComponentFactoryOptions = {},
): BuiltinComponentDefinitions {
  const definitions = {} as BuiltinComponentDefinitions
  const styleScopes = new Map<BuiltinComponentTag, number>()
  const styleScopeFor = (tag: BuiltinComponentTag): number => {
    const existing = styleScopes.get(tag)
    if (existing !== undefined) return existing
    const scope = (options.registerStyleScope
      ?? ((name: string) => space.styleScopeManager.register(name)))(`${TINY_ENGINE_NAMING.builtinStyleScopePrefix}${tag}`)
    styleScopes.set(tag, scope)
    return scope
  }
  // Built-ins own a real host node in Tiny's internal namespace instead of
  // impersonating a mini-program implementation's private elements.
  const context: BuiltinContext = {
    space,
    options,
    template: builtinTemplate,
    internalTemplate,
    behaviors: createBuiltinBehaviors(space),
    getBuiltin: (tag) => definitions[tag],
    hostOptions: (tag, extra = {}) => ({
      virtualHost: false,
      hostNodeTagName: `${BUILTIN_HOST_TAG_PREFIX}*`,
      reflectToAttributes: true,
      styleScope: styleScopeFor(tag),
      ...extra,
    }),
  }
  for (const tag of BUILTIN_COMPONENT_TAGS) {
    definitions[tag] = DEFINITION_FACTORIES[tag](context)
  }
  return definitions
}

export type WebBuiltinComponentProvider = {
  createComponents(
    space: glassEasel.ComponentSpace,
    context: BuiltinComponentFactoryOptions,
  ): Record<string, glassEasel.GeneralComponentDefinition>
  defaultStyles(): string[]
  getPublicBehaviors(
    space: glassEasel.ComponentSpace,
    scheme: string,
  ): Record<string, glassEasel.GeneralBehavior> | undefined
  extractEventReturnToken(event: unknown): string | undefined
  applyEventReturn(eventToken: string, result: unknown): void
}

/**
 * Host/glue-layer Web built-in component provider injected into
 * `createGlassRenderEntry({ builtinComponents })` /
 * `createGlassRenderTree({ builtinComponents })` by Web and native WebView hosts.
 */
export function createWebBuiltinComponentProvider(): WebBuiltinComponentProvider {
  return {
    createComponents(space, context) {
      return createBuiltinComponents(space, context)
    },
    defaultStyles() {
      return [
        BUILTIN_BASE_STYLES,
        BUILTIN_HOST_STYLES,
        ...BUILTIN_COMPONENT_STYLES.map((item) => (
          typeof item === 'string' ? item : item.content
        )),
      ]
    },
    getPublicBehaviors(space, scheme) {
      return getPublicBuiltinBehaviors(space, scheme)
    },
    extractEventReturnToken(event) {
      if (!event || typeof event !== 'object') return undefined
      const token = (event as Record<string, unknown>)[EVENT_RETURN_TOKEN_FIELD]
      return typeof token === 'string' && token.length > 0 ? token : undefined
    },
    applyEventReturn(eventToken, result) {
      applyKeyboardListenerReturn(eventToken, result)
    },
  }
}
