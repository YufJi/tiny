import { describe, expect, test } from 'vitest'
import { BUILTIN_COMPONENT_TAGS } from '@tiny-devkit/manifest'
import { BUILTIN_COMPONENT_STYLES, BUILTIN_HOST_STYLES } from '../src'

function componentStyle(tag: string): string {
  return BUILTIN_COMPONENT_STYLES.find((entry) => entry.tag === tag)?.content ?? ''
}

describe('batch 4 media built-ins', () => {
  test('registers video and map', () => {
    expect(BUILTIN_COMPONENT_TAGS).toContain('video')
    expect(BUILTIN_COMPONENT_TAGS).toContain('map')
  })

  test('video keeps the WeChat default box and a native video element', () => {
    expect(BUILTIN_HOST_STYLES).toContain('tiny-video {\n  background: #000;')
    expect(BUILTIN_HOST_STYLES).toContain('height: 225px;')
    expect(BUILTIN_HOST_STYLES).toContain('width: 300px;')
    expect(BUILTIN_HOST_STYLES).toContain('tiny-video[hidden]')
    expect(componentStyle('video')).toContain('wx-video-player')
    expect(componentStyle('video')).toContain('wx-video-slot')
  })

  test('registers the remaining media and web-view tags', () => {
    for (const tag of ['audio', 'web-view']) {
      expect(BUILTIN_COMPONENT_TAGS).toContain(tag)
    }
    expect(BUILTIN_HOST_STYLES).toContain('tiny-audio {')
    expect(BUILTIN_HOST_STYLES).toContain('tiny-web-view {')
  })

  test('map uses the default box and a marker layer', () => {
    expect(BUILTIN_HOST_STYLES).toContain('tiny-map {\n  display: block;\n  height: 150px;')
    expect(BUILTIN_HOST_STYLES).toContain('tiny-map[hidden]')
    expect(componentStyle('map')).toContain('wx-map-markers')
    expect(componentStyle('map')).toContain('wx-map-marker')
  })

  test('textarea keeps WeChat content-box sizing and a one-line auto-height floor', () => {
    expect(BUILTIN_HOST_STYLES).toContain(
      'tiny-textarea {\n  display: block;\n  cursor: auto;\n  position: relative;\n  box-sizing: content-box;',
    )
    expect(BUILTIN_HOST_STYLES).toContain('overflow: hidden;')
    // The 3.17.5 simulator measures a one-line auto-height textarea at 20px
    // (1.25em at the 16px root font), not 1.4em.
    expect(BUILTIN_HOST_STYLES).toContain('tiny-textarea[auto-height] {\n  height: auto;\n  min-height: 1.25em;')
  })

  test('input keeps the WeChat auto width so caller padding does not overflow', () => {
    const inputRule = BUILTIN_HOST_STYLES.match(/tiny-input \{[^}]*\}/)?.[0] ?? ''
    expect(inputRule).toContain('display: block;')
    expect(inputRule).toContain('box-sizing: content-box;')
    expect(inputRule).toContain('height: 1.4rem;')
    expect(inputRule).not.toContain('width: 100%;')
  })
})
