export type ReloadState = Record<string, unknown> & {
  _compVarList?: string[]
  wxComponents?: Record<string, unknown> & { _custom?: Record<string, unknown> }
}
