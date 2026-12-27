import ts from 'typescript'

/**
 * Worklet AST transformer mirroring WeChat DevTools' `babel_plugin_worklet.js`.
 *
 * Scans functions whose body starts with the `'worklet'` directive and attaches:
 * - `_closure`: minimal captured free-variable object
 * - `asString`: compact executable source (`function _f(...){const{...}=jsThis._closure;{...}}`)
 * - `__workletHash`: deterministic 53-bit positive numeric hash of `asString`
 * - `__location`: `<file> (<line>:<col>)`
 * - `__worklet`: `true`
 *
 * For object methods / properties (`Page`/`Component` `methods`), also emits a
 * sibling `_<name>_worklet_factory_` method so `worklet-handler` can obtain
 * the bound worklet closure with `this.*` resolved cleanly.
 */

const WORKLET_GLOBALS = new Set([
  'this', 'console', '_setGlobalConsole', 'Date', 'Array', 'ArrayBuffer',
  'Int8Array', 'Int16Array', 'Int32Array', 'Uint8Array', 'Uint8ClampedArray',
  'Uint16Array', 'Uint32Array', 'Float32Array', 'Float64Array', 'JSON', 'Math',
  'Number', 'Object', 'String', 'Symbol', 'undefined', 'null', 'requestAnimationFrame',
  '_WORKLET', 'arguments', 'Boolean', 'parseInt', 'parseFloat', 'Map', 'Set',
  'RegExp', 'Error', 'global', 'globalThis', '_getCurrentTime', '_eventTimestamp',
  '_frameTimestamp', 'isNaN', 'isFinite', 'setTimeout', 'clearTimeout', 'workletUIModule',
  'jsThis',
])

const BLACKLISTED_PROPS = new Set([
  'value', 'toString', 'map', 'filter', 'forEach', 'valueOf', 'toFixed',
  'constructor', 'length', 'match', 'replace', 'slice', 'split', 'join',
  'push', 'pop', 'shift', 'unshift', 'splice', 'concat', 'indexOf', 'includes',
  'hasOwnProperty', 'bind', 'apply', 'call', '__callAsync',
])

function hashWorkletString(input: string): number {
  // Deterministic 53-bit FNV-1a-style hash fitting safely in JS IEEE-754 integer range.
  let h1 = 0xdeadbeef ^ input.length
  let h2 = 0x41c6ce57 ^ input.length
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

function hasWorkletDirective(body: ts.ConciseBody | undefined): body is ts.Block {
  if (!body || !ts.isBlock(body) || body.statements.length === 0) return false
  for (const stmt of body.statements) {
    if (ts.isExpressionStatement(stmt) && ts.isStringLiteral(stmt.expression)) {
      if (stmt.expression.text === 'worklet') return true
      continue
    }
    break
  }
  return false
}

function stripWorkletDirective(block: ts.Block, factory: ts.NodeFactory): ts.Block {
  const statements = block.statements.filter((stmt) => !(
    ts.isExpressionStatement(stmt)
    && ts.isStringLiteral(stmt.expression)
    && stmt.expression.text === 'worklet'
  ))
  return factory.updateBlock(block, statements)
}

function collectDeclaredNames(node: ts.Node, out: Set<string>): void {
  const visitBinding = (name: ts.BindingName): void => {
    if (ts.isIdentifier(name)) {
      out.add(name.text)
    } else if (ts.isObjectBindingPattern(name)) {
      for (const el of name.elements) visitBinding(el.name)
    } else if (ts.isArrayBindingPattern(name)) {
      for (const el of name.elements) {
        if (ts.isBindingElement(el)) visitBinding(el.name)
      }
    }
  }

  const walk = (current: ts.Node): void => {
    if (ts.isVariableDeclaration(current)) visitBinding(current.name)
    else if (ts.isParameter(current)) visitBinding(current.name)
    else if (ts.isFunctionDeclaration(current) && current.name) out.add(current.name.text)
    else if (ts.isClassDeclaration(current) && current.name) out.add(current.name.text)
    else if (ts.isCatchClause(current) && current.variableDeclaration) {
      visitBinding(current.variableDeclaration.name)
    }
    ts.forEachChild(current, walk)
  }
  walk(node)
}

function collectFreeIdentifiers(
  params: readonly ts.ParameterDeclaration[],
  body: ts.Block,
  selfName?: string,
): string[] {
  const locals = new Set<string>()
  if (selfName) locals.add(selfName)
  for (const param of params) collectDeclaredNames(param, locals)
  collectDeclaredNames(body, locals)

  const free: string[] = []
  const seen = new Set<string>()

  const walk = (node: ts.Node, parent?: ts.Node): void => {
    if (ts.isIdentifier(node)) {
      const name = node.text
      const isPropertyName = parent && (
        (ts.isPropertyAccessExpression(parent) && parent.name === node)
        || (ts.isPropertyAssignment(parent) && parent.name === node)
        || (ts.isMethodDeclaration(parent) && parent.name === node)
        || (ts.isLabeledStatement(parent) && parent.label === node)
        || (ts.isBreakOrContinueStatement(parent) && parent.label === node)
      )
      const isTypePos = parent && (
        ts.isTypeReferenceNode(parent)
        || ts.isTypeAliasDeclaration(parent)
        || ts.isInterfaceDeclaration(parent)
      )
      if (
        !isPropertyName
        && !isTypePos
        && !WORKLET_GLOBALS.has(name)
        && !locals.has(name)
        && !BLACKLISTED_PROPS.has(name)
        && !seen.has(name)
      ) {
        seen.add(name)
        free.push(name)
      }
      return
    }
    if (ts.isTypeNode(node)) return
    ts.forEachChild(node, (child) => walk(child, node))
  }
  walk(body)
  return free
}

function buildWorkletMetadata(
  factory: ts.NodeFactory,
  printer: ts.Printer,
  sourceFile: ts.SourceFile,
  fileName: string,
  fnNode: ts.FunctionLikeDeclarationBase,
  strippedBody: ts.Block,
  fnName: string,
): {
  closureExpr: ts.ObjectLiteralExpression
  asString: string
  workletHash: number
  location: string
} {
  const freeVars = collectFreeIdentifiers(fnNode.parameters, strippedBody, fnName === '_f' ? undefined : fnName)
  const closureExpr = factory.createObjectLiteralExpression(
    freeVars.map((name) => factory.createShorthandPropertyAssignment(factory.createIdentifier(name))),
    false,
  )

  const bodyStatements: ts.Statement[] = []
  if (freeVars.length > 0) {
    bodyStatements.push(
      factory.createVariableStatement(
        undefined,
        factory.createVariableDeclarationList(
          [
            factory.createVariableDeclaration(
              factory.createObjectBindingPattern(
                freeVars.map((name) => factory.createBindingElement(undefined, undefined, name)),
              ),
              undefined,
              undefined,
              factory.createPropertyAccessExpression(
                factory.createIdentifier('jsThis'),
                factory.createIdentifier('_closure'),
              ),
            ),
          ],
          ts.NodeFlags.Const,
        ),
      ),
    )
  }
  bodyStatements.push(strippedBody)

  const cleanParams = fnNode.parameters.map((param) => factory.createParameterDeclaration(
    undefined,
    param.dotDotDotToken,
    param.name,
    undefined,
    undefined,
    param.initializer,
  ))

  const printableFn = factory.createFunctionExpression(
    undefined,
    undefined,
    factory.createIdentifier(fnName),
    undefined,
    cleanParams,
    undefined,
    factory.createBlock(bodyStatements, false),
  )

  const asString = printer
    .printNode(ts.EmitHint.Expression, printableFn, sourceFile)
    .replace(/\s*\n\s*/g, ' ')
    .trim()

  let location = fileName
  if (fnNode.pos >= 0 && fnNode.pos < sourceFile.text.length) {
    const lc = sourceFile.getLineAndCharacterOfPosition(fnNode.getStart(sourceFile))
    location = `${fileName} (${lc.line + 1}:${lc.character})`
  }

  return {
    closureExpr,
    asString,
    workletHash: hashWorkletString(asString),
    location,
  }
}

function createMetadataObject(
  factory: ts.NodeFactory,
  meta: ReturnType<typeof buildWorkletMetadata>,
): ts.ObjectLiteralExpression {
  return factory.createObjectLiteralExpression([
    factory.createPropertyAssignment('_closure', meta.closureExpr),
    factory.createPropertyAssignment('asString', factory.createStringLiteral(meta.asString)),
    factory.createPropertyAssignment('__workletHash', factory.createNumericLiteral(meta.workletHash)),
    factory.createPropertyAssignment('__location', factory.createStringLiteral(meta.location)),
    factory.createPropertyAssignment('__worklet', factory.createTrue()),
  ], false)
}

function wrapWorkletExpression(
  factory: ts.NodeFactory,
  fnExpr: ts.Expression,
  meta: ReturnType<typeof buildWorkletMetadata>,
): ts.CallExpression {
  const id = factory.createIdentifier('_wf')
  return factory.createCallExpression(
    factory.createParenthesizedExpression(
      factory.createFunctionExpression(
        undefined,
        undefined,
        undefined,
        undefined,
        [],
        undefined,
        factory.createBlock([
          factory.createVariableStatement(
            undefined,
            factory.createVariableDeclarationList(
              [factory.createVariableDeclaration(id, undefined, undefined, fnExpr)],
              ts.NodeFlags.Const,
            ),
          ),
          factory.createExpressionStatement(
            factory.createCallExpression(
              factory.createPropertyAccessExpression(
                factory.createIdentifier('Object'),
                factory.createIdentifier('assign'),
              ),
              undefined,
              [id, createMetadataObject(factory, meta)],
            ),
          ),
          factory.createReturnStatement(id),
        ], false),
      ),
    ),
    undefined,
    [],
  )
}

/**
 * Transform an object method (`foo() { 'worklet'; ... }`) into a worklet factory
 * `_foo_worklet_factory_` that binds `this.bar.bind(this)` and delegates `this.baz()`
 * to sibling worklet factories when needed.
 */
function buildObjectMethodWorkletFactory(
  context: ts.TransformationContext,
  factory: ts.NodeFactory,
  printer: ts.Printer,
  sourceFile: ts.SourceFile,
  fileName: string,
  methodName: string,
  fnNode: ts.FunctionLikeDeclarationBase,
  strippedBody: ts.Block,
): ts.PropertyAssignment {
  const boundCalls = new Map<string, 'bind' | 'worklet'>()

  const rewriteThisCalls: ts.Transformer<ts.Block> = (block) => {
    const visit = (node: ts.Node): ts.Node => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const outer = node.expression
        // Pattern: `this.bar.bind(this)` -> `_bar_`
        if (
          outer.name.text === 'bind'
          && ts.isPropertyAccessExpression(outer.expression)
          && outer.expression.expression.kind === ts.SyntaxKind.ThisKeyword
        ) {
          const targetName = outer.expression.name.text
          boundCalls.set(targetName, 'bind')
          return factory.createIdentifier(`_${targetName}_`)
        }
        // Pattern: `this.other(...)` -> `other(...)`
        if (outer.expression.kind === ts.SyntaxKind.ThisKeyword) {
          const targetName = outer.name.text
          boundCalls.set(targetName, 'worklet')
          return factory.updateCallExpression(
            node,
            factory.createIdentifier(targetName),
            node.typeArguments,
            node.arguments.map((arg) => ts.visitNode(arg, visit) as ts.Expression),
          )
        }
      }
      return ts.visitEachChild(node, visit, context)
    }
    return ts.visitNode(block, visit) as ts.Block
  }

  const rewrittenBody = rewriteThisCalls(strippedBody)
  const meta = buildWorkletMetadata(
    factory,
    printer,
    sourceFile,
    fileName,
    fnNode,
    rewrittenBody,
    methodName,
  )

  const prelude: ts.Statement[] = []
  for (const [name, kind] of boundCalls) {
    if (kind === 'bind') {
      const local = factory.createIdentifier(`_${name}_`)
      prelude.push(
        factory.createVariableStatement(
          undefined,
          factory.createVariableDeclarationList(
            [
              factory.createVariableDeclaration(
                local,
                undefined,
                undefined,
                factory.createCallExpression(
                  factory.createPropertyAccessExpression(
                    factory.createPropertyAccessExpression(factory.createThis(), name),
                    'bind',
                  ),
                  undefined,
                  [factory.createThis()],
                ),
              ),
            ],
            ts.NodeFlags.Const,
          ),
        ),
        factory.createExpressionStatement(
          factory.createBinaryExpression(
            factory.createPropertyAccessExpression(local, '__boundThis'),
            ts.SyntaxKind.EqualsToken,
            factory.createThis(),
          ),
        ),
      )
    } else {
      prelude.push(
        factory.createVariableStatement(
          undefined,
          factory.createVariableDeclarationList(
            [
              factory.createVariableDeclaration(
                factory.createIdentifier(name),
                undefined,
                undefined,
                factory.createCallExpression(
                  factory.createPropertyAccessExpression(
                    factory.createThis(),
                    `_${name}_worklet_factory_`,
                  ),
                  undefined,
                  [],
                ),
              ),
            ],
            ts.NodeFlags.Const,
          ),
        ),
      )
    }
  }

  const innerFn = factory.createArrowFunction(
    undefined,
    undefined,
    fnNode.parameters,
    undefined,
    factory.createToken(ts.SyntaxKind.EqualsGreaterThanToken),
    rewrittenBody,
  )
  const wrapped = wrapWorkletExpression(factory, innerFn, meta)

  return factory.createPropertyAssignment(
    factory.createIdentifier(`_${methodName}_worklet_factory_`),
    factory.createFunctionExpression(
      undefined,
      undefined,
      undefined,
      undefined,
      [],
      undefined,
      factory.createBlock([...prelude, factory.createReturnStatement(wrapped)], false),
    ),
  )
}

/** Fast check to skip parsing overhead for files that never declare a `'worklet'` directive. */
export function sourceMayContainWorklet(source: string): boolean {
  return source.includes('worklet')
}

/** Create a TypeScript `before` transformer that compiles `'worklet'` functions. */
export function createWorkletTransformer(
  relativeFileName: string,
): ts.TransformerFactory<ts.SourceFile> {
  const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })

  return (context) => {
    const { factory } = context
    return (sourceFile) => {
      const visitStatements = (statements: ts.NodeArray<ts.Statement>): ts.Statement[] => {
        const result: ts.Statement[] = []
        for (const stmt of statements) {
          if (ts.isFunctionDeclaration(stmt) && stmt.name && hasWorkletDirective(stmt.body)) {
            const strippedBody = stripWorkletDirective(stmt.body, factory)
            const visitedBody = ts.visitNode(strippedBody, visit) as ts.Block
            const meta = buildWorkletMetadata(
              factory,
              printer,
              sourceFile,
              relativeFileName,
              stmt,
              visitedBody,
              stmt.name.text,
            )
            result.push(factory.updateFunctionDeclaration(
              stmt,
              stmt.modifiers,
              stmt.asteriskToken,
              stmt.name,
              stmt.typeParameters,
              stmt.parameters,
              stmt.type,
              visitedBody,
            ))
            result.push(
              factory.createExpressionStatement(
                factory.createCallExpression(
                  factory.createPropertyAccessExpression(
                    factory.createIdentifier('Object'),
                    factory.createIdentifier('assign'),
                  ),
                  undefined,
                  [factory.createIdentifier(stmt.name.text), createMetadataObject(factory, meta)],
                ),
              ),
            )
            continue
          }
          result.push(ts.visitNode(stmt, visit) as ts.Statement)
        }
        return result
      }

      const visit = (node: ts.Node): ts.Node => {
        if (ts.isBlock(node)) {
          return factory.updateBlock(node, visitStatements(node.statements))
        }

        if (ts.isObjectLiteralExpression(node)) {
          let changed = false
          const nextProps: ts.ObjectLiteralElementLike[] = []
          for (const prop of node.properties) {
            if (
              ts.isMethodDeclaration(prop)
              && ts.isIdentifier(prop.name)
              && hasWorkletDirective(prop.body)
            ) {
              changed = true
              const strippedBody = stripWorkletDirective(prop.body, factory)
              const visitedBody = ts.visitNode(strippedBody, visit) as ts.Block
              const methodName = prop.name.text
              const cleanMethod = factory.updateMethodDeclaration(
                prop,
                prop.modifiers,
                prop.asteriskToken,
                prop.name,
                prop.questionToken,
                prop.typeParameters,
                prop.parameters,
                prop.type,
                visitedBody,
              )
              const factoryProp = buildObjectMethodWorkletFactory(
                context,
                factory,
                printer,
                sourceFile,
                relativeFileName,
                methodName,
                prop,
                visitedBody,
              )
              nextProps.push(cleanMethod, factoryProp)
              continue
            }
            if (
              ts.isPropertyAssignment(prop)
              && ts.isIdentifier(prop.name)
              && (ts.isFunctionExpression(prop.initializer) || ts.isArrowFunction(prop.initializer))
              && hasWorkletDirective(prop.initializer.body)
            ) {
              changed = true
              const fnInit = prop.initializer
              const strippedBody = stripWorkletDirective(prop.initializer.body, factory)
              const visitedBody = ts.visitNode(strippedBody, visit) as ts.Block
              const methodName = prop.name.text
              const cleanInit = ts.isFunctionExpression(fnInit)
                ? factory.updateFunctionExpression(
                  fnInit,
                  fnInit.modifiers,
                  fnInit.asteriskToken,
                  fnInit.name,
                  fnInit.typeParameters,
                  fnInit.parameters,
                  fnInit.type,
                  visitedBody,
                )
                : factory.updateArrowFunction(
                  fnInit,
                  fnInit.modifiers,
                  fnInit.typeParameters,
                  fnInit.parameters,
                  fnInit.type,
                  fnInit.equalsGreaterThanToken,
                  visitedBody,
                )
              const factoryProp = buildObjectMethodWorkletFactory(
                context,
                factory,
                printer,
                sourceFile,
                relativeFileName,
                methodName,
                fnInit,
                visitedBody,
              )
              nextProps.push(factory.updatePropertyAssignment(prop, prop.name, cleanInit), factoryProp)
              continue
            }
            nextProps.push(ts.visitNode(prop, visit) as ts.ObjectLiteralElementLike)
          }
          return changed ? factory.updateObjectLiteralExpression(node, nextProps) : node
        }

        if (ts.isArrowFunction(node) && hasWorkletDirective(node.body)) {
          const strippedBody = stripWorkletDirective(node.body, factory)
          const visitedBody = ts.visitNode(strippedBody, visit) as ts.Block
          const meta = buildWorkletMetadata(
            factory,
            printer,
            sourceFile,
            relativeFileName,
            node,
            visitedBody,
            '_f',
          )
          const updated = factory.updateArrowFunction(
            node,
            node.modifiers,
            node.typeParameters,
            node.parameters,
            node.type,
            node.equalsGreaterThanToken,
            visitedBody,
          )
          return wrapWorkletExpression(factory, updated, meta)
        }

        if (ts.isFunctionExpression(node) && hasWorkletDirective(node.body)) {
          const strippedBody = stripWorkletDirective(node.body, factory)
          const visitedBody = ts.visitNode(strippedBody, visit) as ts.Block
          const fnName = node.name?.text ?? '_f'
          const meta = buildWorkletMetadata(
            factory,
            printer,
            sourceFile,
            relativeFileName,
            node,
            visitedBody,
            fnName,
          )
          const updated = factory.updateFunctionExpression(
            node,
            node.modifiers,
            node.asteriskToken,
            node.name,
            node.typeParameters,
            node.parameters,
            node.type,
            visitedBody,
          )
          return wrapWorkletExpression(factory, updated, meta)
        }

        return ts.visitEachChild(node, visit, context)
      }

      return factory.updateSourceFile(sourceFile, visitStatements(sourceFile.statements))
    }
  }
}
