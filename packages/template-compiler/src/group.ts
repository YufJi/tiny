// group.ts — mirrors group.rs
// The TmplGroup class that manages template trees and generates JS code.

import { JsTopScopeWriter, JsFunctionScopeWriter } from './proc_gen/writer'
import { parseTemplate } from './parse/tag'
import { ParseState } from './parse/state'
import { ParseError, TmplError, positionDefault } from './types'
import { Template, templateDirectDependencies, templateScriptDependencies } from './parse/tag'
import { genLitStr } from './escape'
import { TmplGroupRef, templateToProcGen } from './proc_gen/tag'
import { stringifyTemplate } from './stringify/stringifier'
import { TINY_ENGINE_NAMING } from '@tiny-devkit/manifest'
import { convertRpx } from '@tiny-devkit/css-units'
import wxsAdapterSourceRaw from './runtime/wxs-adapter.js?raw'
import { transformWxsSource } from './wxs/transform'

export type WxsModuleTableEntry = {
  id: string
  code: string
  map: string
}

export type WxsModuleTable = {
  modules: WxsModuleTableEntry[]
}

// ---------------------------------------------------------------------------
// Runtime snippets (mirrors RUNTIME_ITEMS and EXTRA_RUNTIME_ITEMS)
// ---------------------------------------------------------------------------

const RUNTIME_ITEMS: [string, string][] = [
  // Inline `style` rpx conversion (P0-5). The body is embedded verbatim into
  // every compiled template, so it runs in both service and render evaluation.
  ['__tinyRpx', convertRpx.toString()],
  // `animation="{{...}}"` is an object protocol, not a DOM attribute value.
  ['__tinyAnimation', "function(a){return typeof a==='string'?a:JSON.stringify(a)}"],
  ['X', "function(a){return a==null?Object.create(null):a}"],
  ['Y', "function(a){return a==null?'':String(a)}"],
  ['Z', "function(a,b){if(a===true)return true;if(a)return a[b]}"],
  ['P', "function(a){return typeof a==='function'?a:()=>{}}"],
]

const EXTRA_RUNTIME_ITEMS: [string, string][] = [
  ['a', "function(a){for(var i=0;i<a.length;i++)if(a[i])return a}"],
  ['b', "function(b){var a=Object.values(b);for(var i=0;i<a.length;i++)if(a[i])return a}"],
]

// Q.A / Q.B are the event-filter helpers used by `R.setFnFilter(...)` in the
// generated template code. They are not part of the WXS runtime itself.
const EVENT_FILTER_RUNTIME_ITEMS: [string, string][] = [
  ['A', "function(a){return a}"],
  ['B', "function(a){return a}"],
]

function runtimeFns(w: JsFunctionScopeWriter, needWxsRuntime: boolean): void {
  for (const [k, v] of RUNTIME_ITEMS) {
    w.exprStmt((ww) => { ww.write(`var ${k}=${v}`) })
  }
  w.exprStmt((ww) => {
    ww.write('var Q={')
    for (let i = 0; i < EXTRA_RUNTIME_ITEMS.length; i++) {
      const [k, v] = EXTRA_RUNTIME_ITEMS[i]!
      if (i > 0) ww.write(',')
      ww.write(`${k}:${v}`)
    }
    if (needWxsRuntime) {
      for (const [k, v] of EVENT_FILTER_RUNTIME_ITEMS) {
        ww.write(`,${k}:${v}`)
      }
    } else {
      // Dynamic event bindings call Q.B to let the service resolve the real
      // handler. Without a WXS runtime the template still needs a pass-through
      // so plain dynamic page-method bindings keep working.
      ww.write(',B:function(a,b,c){return c}')
    }
    ww.write('}')
  })
  if (needWxsRuntime) {
    w.customStmtStr(
      wxsAdapterSourceRaw
        .replaceAll('__TINY_WXS_RUNTIME_GLOBAL__', TINY_ENGINE_NAMING.wxsRuntimeGlobal)
        .replaceAll('__TINY_WXS_EVENT_HOST_GLOBAL__', TINY_ENGINE_NAMING.wxsEventHostGlobal)
        .replaceAll('__TINY_WXS_HANDLED_FIELD__', TINY_ENGINE_NAMING.wxsHandledField),
    )
  }
}

function runtimeVarList(): string[] {
  return [...RUNTIME_ITEMS.map(([k]) => k), 'Q']
}

// ---------------------------------------------------------------------------
// TmplGroup class
// ---------------------------------------------------------------------------

export type TmplGroupOptions = {
  /** Namespace before `:` in template directives, e.g. `tiny` for `tiny:if`. */
  directivePrefix: string
  /** Extension appended to extensionless import/include references. */
  templateExtension: string
  /** Extension appended to extensionless external template-script references. */
  templateScriptExtension: string
}

export class TmplGroup implements TmplGroupRef {
  private trees: Map<string, Template> = new Map()
  private tmplAliases: Map<string, string> = new Map()
  private scripts: Map<string, string> = new Map()
  private hasScripts: boolean = false
  private extraRuntimeString: string = ''
  private devMode: boolean = false
  /** Namespace before `:` in template directives, e.g. `tiny` for `tiny:if`. */
  readonly directivePrefix: string
  readonly templateExtension: string
  readonly templateScriptExtension: string

  constructor(devMode: boolean, options: TmplGroupOptions) {
    this.devMode = devMode
    this.directivePrefix = options.directivePrefix
    this.templateExtension = options.templateExtension
    this.templateScriptExtension = options.templateScriptExtension
  }

  static new(options: TmplGroupOptions): TmplGroup {
    return new TmplGroup(false, options)
  }

  static newDev(options: TmplGroupOptions): TmplGroup {
    return new TmplGroup(true, options)
  }

  dev(): boolean {
    return this.devMode
  }

  getTmpl(path: string): Template | null {
    return this.trees.get(path) ?? null
  }

  importGroup(other: TmplGroup): void {
    for (const [k, v] of other.trees) this.trees.set(k, v)
    for (const [k, v] of other.tmplAliases) this.tmplAliases.set(k, v)
    for (const [k, v] of other.scripts) this.scripts.set(k, v)
    this.hasScripts = this.hasScripts || other.hasScripts
    this.extraRuntimeString += other.extraRuntimeString
  }

  getTree(path: string): Template {
    const t = this.trees.get(path)
    if (!t) throw new TmplError(`no template "${path}" found`)
    return t
  }

  getTreeMut(path: string): Template {
    return this.getTree(path)
  }

  addTmpl(path: string, content: string): ParseError[] {
    const ps = new ParseState(path, content, positionDefault(), {
      directivePrefix: this.directivePrefix,
      templateExtension: this.templateExtension,
      templateScriptExtension: this.templateScriptExtension,
    })
    const tmpl = parseTemplate(ps)
    if (tmpl.globals.scripts.some((s) => s.kind === 'Inline')) {
      this.hasScripts = true
    }
    const warnings = ps.takeWarnings()
    this.trees.set(tmpl.path, tmpl)
    return warnings
  }

  /**
   * Register an additional key for an existing template. Used for WXML
   * import/include resolution, which resolves paths with their file extension.
   */
  addTmplAlias(alias: string, target: string): void {
    if (this.trees.has(alias)) return
    this.tmplAliases.set(alias, target)
  }

  removeTmpl(path: string): boolean {
    return this.trees.delete(path)
  }

  stringifyTmpl(path: string): string | null {
    const tmpl = this.trees.get(path)
    if (!tmpl) return null
    return stringifyTemplate(tmpl, { minimize: true, directivePrefix: this.directivePrefix })
  }

  getScript(path: string): string {
    const s = this.scripts.get(path)
    if (s === undefined) throw new TmplError(`no script "${path}" found`)
    return s
  }

  addScript(path: string, content: string): void {
    this.scripts.set(path, content)
    this.hasScripts = true
  }

  removeScript(path: string): boolean {
    return this.scripts.delete(path)
  }

  setExtraRuntimeScript(content: string): void {
    this.extraRuntimeString = content
  }

  getRuntimeString(): string {
    const w = new JsTopScopeWriter()
    w.functionScope((w) => {
      runtimeFns(w, this.hasScripts)
    })
    return w.finish() + this.extraRuntimeString
  }

  static getRuntimeVarList(): string[] {
    return runtimeVarList()
  }

  getDirectDependencies(path: string): string[] {
    const tmpl = this.getTree(path)
    return templateDirectDependencies(tmpl)
  }

  getScriptDependencies(path: string): string[] {
    const tmpl = this.getTree(path)
    return templateScriptDependencies(tmpl)
  }

  inlineScriptModuleNames(path: string): string[] {
    const tmpl = this.getTree(path)
    return tmpl.globals.scripts
      .filter((s) => s.kind === 'Inline')
      .map((s) => s.moduleName.name)
  }

  inlineScriptStartLine(path: string, moduleName: string): number {
    const tmpl = this.getTree(path)
    for (const s of tmpl.globals.scripts) {
      if (s.kind === 'Inline' && s.moduleName.name === moduleName) {
        return s.contentLocation.start.line
      }
    }
    throw new TmplError(`no inline script "${moduleName}" found in "${path}"`)
  }

  inlineScriptContent(path: string, moduleName: string): string {
    const tmpl = this.getTree(path)
    for (const s of tmpl.globals.scripts) {
      if (s.kind === 'Inline' && s.moduleName.name === moduleName) {
        return s.content
      }
    }
    throw new TmplError(`no inline script "${moduleName}" found in "${path}"`)
  }

  setInlineScriptContent(path: string, moduleName: string, newContent: string): void {
    const tmpl = this.getTree(path)
    for (const s of tmpl.globals.scripts) {
      if (s.kind === 'Inline' && s.moduleName.name === moduleName) {
        s.content = newContent
        return
      }
    }
    throw new TmplError(`no inline script "${moduleName}" found in "${path}"`)
  }

  getTmplGenObject(path: string): string {
    const tree = this.getTree(path)
    const w = new JsTopScopeWriter()
    w.exprScope((ww) => {
      templateToProcGen(tree, ww, this)
    })
    return w.finish()
  }

  private writeGroupGlobalContent(w: JsFunctionScopeWriter): void {
    runtimeFns(w, this.hasScripts)
    if (this.extraRuntimeString.length > 0) {
      w.customStmtStr(this.extraRuntimeString)
    }
    this.writeAllScripts(w)
  }

  private writeAllScripts(w: JsFunctionScopeWriter): void {
    for (const [p, script] of this.scripts) {
      const pathLit = genLitStr(p)
      const scriptLit = genLitStr(transformWxsSource(script, p).code)
      w.exprStmt((ww) => {
        ww.write(`W[${pathLit}]=Q.S(${pathLit},${scriptLit})`)
      })
    }
  }

  /** Transformed WXS modules for the render event runtime. */
  getWxsModuleTable(): WxsModuleTable {
    const modules = new Map<string, WxsModuleTableEntry>()

    for (const [path, script] of this.scripts) {
      if (modules.has(path)) continue
      const transformed = transformWxsSource(script, path)
      modules.set(path, { id: path, code: transformed.code, map: transformed.map })
    }

    for (const [path, tree] of this.trees) {
      for (const script of tree.globals.scripts) {
        if (script.kind !== 'Inline') continue
        const id = `${path}#${script.moduleName.name}`
        if (modules.has(id)) continue
        const transformed = transformWxsSource(script.content, id)
        modules.set(id, { id, code: transformed.code, map: transformed.map })
      }
    }

    return { modules: [...modules.values()] }
  }

  getTmplGenObjectGroups(): string {
    const w = new JsTopScopeWriter()
    w.exprScope((ww) => {
      ww.paren((ww) => {
        ww.function((w) => {
          w.exprStmt((ww) => { ww.write('var G={}') })
          w.exprStmt((ww) => { ww.write('var W={}') })
          this.writeGroupGlobalContent(w)
          for (const [path, tree] of this.trees) {
            const pathLit = genLitStr(path)
            w.exprStmt((ww) => {
              ww.write(`G[${pathLit}]=`)
              templateToProcGen(tree, ww, this)
            })
          }
          for (const [alias, target] of this.tmplAliases) {
            if (!this.trees.has(target)) continue
            w.exprStmt((ww) => {
              ww.write(`G[${genLitStr(alias)}]=G[${genLitStr(target)}]`)
            })
          }
          w.exprStmt((ww) => { ww.write('return G') })
        })
      })
      ww.paren((_) => {})
    })
    return w.finish()
  }

  getWxGenObjectGroups(): string {
    const w = new JsTopScopeWriter()
    w.exprScope((ww) => {
      ww.paren((ww) => {
        ww.function((w) => {
          w.exprStmt((ww) => { ww.write('var G={}') })
          w.exprStmt((ww) => { ww.write('var W={}') })
          this.writeGroupGlobalContent(w)
          for (const [path, tree] of this.trees) {
            const pathLit = genLitStr(path)
            w.exprStmt((ww) => {
              ww.write(`__wxCodeSpace__.addCompiledTemplate(${pathLit},{groupList:G,content:G[${pathLit}]=`)
              templateToProcGen(tree, ww, this)
              ww.write('})')
            })
          }
        })
      })
      ww.paren((_) => {})
    })
    return w.finish()
  }

  exportGlobals(): string {
    const w = new JsTopScopeWriter()
    w.functionScope((fw) => {
      runtimeFns(fw, this.hasScripts)
      if (this.extraRuntimeString.length > 0) {
        fw.customStmtStr(this.extraRuntimeString)
      }
    })
    return w.finish()
  }

  exportAllScripts(): string {
    const w = new JsTopScopeWriter()
    w.functionScope((fw) => {
      this.writeAllScripts(fw)
    })
    return w.finish()
  }

  len(): number {
    return this.trees.size
  }

  containsTemplate(path: string): boolean {
    return this.trees.has(path)
  }

  listTemplateTrees(): [string, Template][] {
    return [...this.trees.entries()]
  }

  free(): void {
    this.trees.clear()
    this.scripts.clear()
  }
}
