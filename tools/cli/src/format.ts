import type { Diagnostic } from '@tiny-devkit/manifest'

export function formatDiagnostic(diagnostic: Diagnostic): string {
  const location = diagnostic.file
    ? `${diagnostic.file}${diagnostic.location ? `:${diagnostic.location.line}:${diagnostic.location.column}` : ''}`
    : ''
  return `${location ? `${location} ` : ''}${diagnostic.severity} ${diagnostic.code}: ${diagnostic.message}`
}
