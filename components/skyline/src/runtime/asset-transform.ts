import { resolveAssetReference } from '@tiny-devkit/manifest'
import type { BuiltinComponentProvider } from '@tiny-devkit/runtime'

type TransformAttributeFn = NonNullable<BuiltinComponentProvider['transformAttribute']>

/** Resolve relative asset paths on Skyline media tags (`image`, `cover-image`, `video`, `audio`). */
export const transformSkylineAttribute: TransformAttributeFn = (tagName, name, value, ctx) => {
  if (
    ((tagName === 'image' && name === 'src')
      || ((tagName === 'video' || tagName === 'audio') && name === 'poster')
      || (tagName === 'cover-image' && name === 'src'))
    && typeof value === 'string'
    && value.length > 0
    && ctx.resolveAssetUrl
    && ctx.sourcePath.length > 0
  ) {
    const reference = resolveAssetReference(ctx.sourcePath, value)
    if (reference) {
      const resolved = ctx.resolveAssetUrl(reference.path, { sourcePath: ctx.sourcePath })
      if (resolved) return resolved + reference.suffix
    }
  }
  return value
}
