/**
 * Shared WebView/DOM renderer for Tiny mini-programs.
 *
 * Consumed by browser hosts (`@tiny-devkit/host-web`) and native WebView hosts
 * (`@tiny-devkit/host-native` / iOS WKWebView / Android WebView).
 */
export {
  createGlassRenderEntry,
  installBuiltinStyles,
  type GlassRenderEntry,
  type GlassRenderEntryOptions,
} from './entry'
export {
  applyHostProps,
  createGlassRenderTree,
  type GlassRenderEvent,
  type GlassRenderTree,
  type GlassRenderTreeOptions,
} from './tree'
export {
  createRenderHostEventBus,
  type RenderHostEventBus,
  type RenderHostEventSource,
} from './host-events'
export type {
  WebViewBuiltinComponentContext,
  WebViewBuiltinComponentProvider,
} from './provider'
export {
  installNavigationBarBridge,
  installPageLifecycleBridge,
  installPageMetaBridge,
  type PageBehaviorSource,
  type WebViewPageBehavior,
} from './page-lifecycle'
export {
  COMPONENT_COMMANDS,
  invokeComponentCommand,
  type CommandElement,
} from './component-commands'
export {
  attachEventCompositor,
  createGestureRecognizer,
  createMouseAdapter,
  createTouchAdapter,
  projectTouch,
  type InputAdapter,
  type InputEvent,
  type InputPoint,
  type GestureDetail,
  type GestureRecognizerOptions,
} from './event-compositor'
