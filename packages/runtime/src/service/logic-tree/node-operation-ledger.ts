import type { NodeOperation } from '../../tree-protocol/protocol'

/**
 * Per-page buffer for the service-owned tree operations.
 *
 * The prototype backend sink is a single stream; production needs operations
 * attributed to the page that produced them so the bridge can put the initial
 * batch on `tree.flow` and each update batch on `tree.patch`. Callers mark the
 * synchronous period in which glass-easel re-evaluates a page's template
 * (mount, page setData, component setData) with `begin`/`end`.
 */
export class NodeOperationLedger {
  private readonly pages = new Map<string, NodeOperation[]>()
  private readonly stack: string[] = []
  private unattributed = 0

  begin(pageId: string): void {
    this.stack.push(pageId)
  }

  end(pageId: string): void {
    if (this.stack[this.stack.length - 1] === pageId) {
      this.stack.pop()
      return
    }
    const at = this.stack.lastIndexOf(pageId)
    if (at >= 0) this.stack.splice(at, 1)
  }

  get hasActivePage(): boolean {
    return this.stack.length > 0
  }

  hasPending(pageId: string): boolean {
    const operations = this.pages.get(pageId)
    return Boolean(operations && operations.length > 0)
  }

  recordFor(pageId: string, operation: NodeOperation): void {
    let operations = this.pages.get(pageId)
    if (!operations) {
      operations = []
      this.pages.set(pageId, operations)
    }
    operations.push(operation)
  }

  record(operation: NodeOperation): void {
    const pageId = this.stack[this.stack.length - 1]
    if (!pageId) {
      this.unattributed += 1
      return
    }
    this.recordFor(pageId, operation)
  }

  take(pageId: string): NodeOperation[] | undefined {
    const operations = this.pages.get(pageId)
    if (!operations || operations.length === 0) return undefined
    this.pages.delete(pageId)
    return operations
  }

  get unattributedCount(): number {
    return this.unattributed
  }

  drop(pageId: string): void {
    this.pages.delete(pageId)
  }
}
