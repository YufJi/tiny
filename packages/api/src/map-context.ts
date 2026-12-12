import type { ApiContext } from './context'
import { COMPONENT_COMMAND, runComponentCommand, type ComponentCallbacks } from './component-context'

export { COMPONENT_COMMAND }

/**
 * `wx.createMapContext` (ADR-0023).
 *
 * The map lives in the render tree, so every method is a component command.
 */
export type MapContext = {
  getCenterLocation(options?: ComponentCallbacks): Promise<Record<string, unknown> | undefined>
  moveToLocation(
    options?: ComponentCallbacks & { latitude?: number; longitude?: number },
  ): Promise<Record<string, unknown> | undefined>
  getScale(options?: ComponentCallbacks): Promise<Record<string, unknown> | undefined>
}

export function createMapContext(context: ApiContext, mapId: string): MapContext {
  const selector = `#${mapId}`
  return {
    getCenterLocation: (options = {}) => (
      runComponentCommand(context, selector, 'mapContext', 'getCenterLocation', undefined, options)
    ),
    getScale: (options = {}) => (
      runComponentCommand(context, selector, 'mapContext', 'getScale', undefined, options)
    ),
    moveToLocation: (options = {}) => {
      const { latitude, longitude, ...callbacks } = options
      return runComponentCommand(
        context,
        selector,
        'mapContext',
        'moveToLocation',
        { latitude, longitude },
        callbacks,
      )
    },
  }
}
