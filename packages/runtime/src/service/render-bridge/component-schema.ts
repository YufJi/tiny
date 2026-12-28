import type { ComponentArtifact } from '@tiny-devkit/manifest'
import {
  normalizeComponentDefinition,
} from '../../component/component-definition'
import { parsePureDataPattern } from '../../component/definition/pure-data'
import type { NormalizedComponentDefinition } from '../../component/definition/types'
import { readComponentGenerics } from '../../component/component-generics'
import type { MiniProgramComponentSchema } from '../../component/schema'

export function buildComponentSchemas(
  artifacts: ComponentArtifact[],
  definitions: ReadonlyMap<string, NormalizedComponentDefinition>,
): MiniProgramComponentSchema[] {
  return artifacts.map((artifact, index) => {
    const definition = definitions.get(artifact.path)
      ?? normalizeComponentDefinition({}, artifact.path)
    const effective = artifact.configuration?.effective ?? {}
    const styleIsolation = resolveStyleIsolation(definition, effective)
    const pureDataPattern = definition.options.pureDataPattern
      ?? parsePureDataPattern(effective.pureDataPattern)
    return {
      componentId: `component-${index + 1}`,
      path: artifact.path,
      data: definition.data,
      properties: definition.properties,
      using: readUsingComponents(effective),
      ...(readComponentPlaceholders(effective) ?? {}),
      generics: readComponentGenerics(effective),
      ...(pureDataPattern ? { pureDataPattern: pureDataPattern.source } : {}),
      externalClasses: definition.externalClasses,
      formField: definition.formField,
      formFieldGroup: definition.formFieldGroup,
      labelTarget: definition.labelTarget,
      observers: definition.observers.map((observer) => ({
        key: observer.key,
        paths: observer.paths,
      })),
      relations: definition.relations.map((relation) => ({
        key: relation.key,
        type: relation.type,
        target: relation.targetPath,
      })),
      options: {
        multipleSlots: definition.options.multipleSlots,
        virtualHost: definition.options.virtualHost,
        styleIsolation,
        explicitStyleIsolation:
          definition.options.explicitStyleIsolation || readStyleIsolation(effective) !== undefined,
        addGlobalClass: definition.options.addGlobalClass,
      },
    }
  })
}

function resolveStyleIsolation(
  definition: NormalizedComponentDefinition,
  effective: Record<string, unknown>,
): 'isolated' | 'apply-shared' | 'shared' {
  if (definition.options.explicitStyleIsolation) return definition.options.styleIsolation
  if (definition.options.addGlobalClass) return 'apply-shared'
  const fromJson = readStyleIsolation(effective)
  if (fromJson) return fromJson
  return 'isolated'
}

function readStyleIsolation(
  config: Record<string, unknown>,
): 'isolated' | 'apply-shared' | 'shared' | undefined {
  const value = config.styleIsolation
  if (value === 'isolated' || value === 'apply-shared' || value === 'shared') return value
  return undefined
}

function readComponentPlaceholders(
  config: Record<string, unknown>,
): { placeholders?: Record<string, string> } | undefined {
  const raw = config.componentPlaceholder
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const entries = Object.entries(raw as Record<string, unknown>)
    .filter(([, value]) => typeof value === 'string' && value.length > 0)
  return entries.length > 0
    ? { placeholders: Object.fromEntries(entries) as Record<string, string> }
    : undefined
}

function readUsingComponents(config: unknown): Record<string, string> {
  if (!config || typeof config !== 'object') return {}
  const usingComponents = (config as Record<string, unknown>).usingComponents
  if (!usingComponents || typeof usingComponents !== 'object') return {}
  return Object.fromEntries(
    Object.entries(usingComponents as Record<string, unknown>).map(([tag, value]) => [tag, String(value)]),
  )
}
