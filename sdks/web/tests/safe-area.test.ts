import { describe, expect, test } from 'vitest'
import { resolveSafeAreaCss } from '../src/threads/safe-area'

describe('resolveSafeAreaCss', () => {
  test('resolves env() and constant() expressions with device insets', () => {
    const css = [
      '.a { padding-top: env(safe-area-inset-top, 0px); }',
      '.b { padding: constant(safe-area-inset-top) 0 0; }',
      '.c { margin: env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left); }',
    ].join('\n')

    expect(resolveSafeAreaCss(css, { top: 44, right: 0, bottom: 34, left: 0 })).toBe([
      '.a { padding-top: 44px; }',
      '.b { padding: 44px 0 0; }',
      '.c { margin: 0px 34px 0px; }',
    ].join('\n'))
  })

  test('leaves unrelated css untouched', () => {
    expect(resolveSafeAreaCss('.a { color: red; }', { top: 1, right: 1, bottom: 1, left: 1 }))
      .toBe('.a { color: red; }')
  })
})
