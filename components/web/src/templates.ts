import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import groups from './generated/templates'
import type { BuiltinComponentTag } from './tags'

type ProcGen = ReturnType<glassEasel.template.ComponentTemplate['content']>

/**
 * Resolves a template precompiled by `scripts/build-templates.mjs`. No WXML
 * parsing or code generation happens at runtime.
 */
export function builtinTemplate(
  tag: BuiltinComponentTag,
  variant?: string,
): glassEasel.template.ComponentTemplate {
  const name = variant ? `${tag}@${variant}` : tag
  const select = groups[name]
  if (!select) throw new Error(`Built-in template not found: ${name}`)
  return {
    groupList: groups as unknown as glassEasel.template.ComponentTemplate['groupList'],
    content: () => select('') as ProcGen,
  }
}

/** Resolve a template for a private implementation component. */
export function internalTemplate(name: string): glassEasel.template.ComponentTemplate {
  const select = groups[name]
  if (!select) throw new Error(`Internal template not found: ${name}`)
  return {
    groupList: groups as unknown as glassEasel.template.ComponentTemplate['groupList'],
    content: () => select('') as ProcGen,
  }
}
