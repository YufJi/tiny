import type { ApiContext } from './context'
import { runComponentCommand, type ComponentCallbacks } from './component-context'

/**
 * `wx.createVideoContext` (ADR-0023): video playback commands over the shared
 * component channel. Works in every host whose render tree has the video
 * component; camera/live-player contexts still need their own components.
 */
export type VideoContext = {
  play(options?: ComponentCallbacks): Promise<Record<string, unknown> | undefined>
  pause(options?: ComponentCallbacks): Promise<Record<string, unknown> | undefined>
  stop(options?: ComponentCallbacks): Promise<Record<string, unknown> | undefined>
  seek(position: number, options?: ComponentCallbacks): Promise<Record<string, unknown> | undefined>
  playbackRate(rate: number): Promise<Record<string, unknown> | undefined>
  requestFullScreen(options?: ComponentCallbacks & { direction?: number }): Promise<Record<string, unknown> | undefined>
  exitFullScreen(options?: ComponentCallbacks): Promise<Record<string, unknown> | undefined>
}

export function createVideoContext(context: ApiContext, videoId: string): VideoContext {
  const selector = `#${videoId}`
  const call = (
    method: string,
    args?: Record<string, unknown>,
    options: ComponentCallbacks = {},
  ) => runComponentCommand(context, selector, 'videoContext', method, args, options)
  return {
    play: (options = {}) => call('play', undefined, options),
    pause: (options = {}) => call('pause', undefined, options),
    stop: (options = {}) => call('stop', undefined, options),
    seek: (position, options = {}) => call('seek', { position: Number(position) }, options),
    playbackRate: (rate) => call('playbackRate', { rate: Number(rate) }),
    requestFullScreen: (options = {}) => {
      const { direction, ...callbacks } = options
      return call('requestFullScreen', { direction: Number(direction ?? 0) }, callbacks)
    },
    exitFullScreen: (options = {}) => call('exitFullScreen', undefined, options),
  }
}
