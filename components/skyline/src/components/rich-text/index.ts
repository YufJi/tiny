import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag, type SkylineRenderCtx } from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'
import { parseRichTextNodes, type RichRenderItem } from './render-tree'

function renderRichItems(ctx: SkylineRenderCtx, items: RichRenderItem[]): void {
  ctx.forEach(items, (itemCtx, item) => {
    const branch = item.kind === 'box' ? 1 : (item.kind === 'paragraph' ? 2 : (item.kind === 'image' ? 3 : 0))
    itemCtx.if(branch, (bc) => {
      if (branch === 1 && item.kind === 'box') {
        bc.el('view', { style: item.style }, (inner) => {
          renderRichItems(inner, item.children)
        })
      } else if (branch === 2 && item.kind === 'paragraph') {
        bc.el('text', { style: item.style }, (t) => {
          t.forEach(item.spans, (sc, span) => {
            sc.el('text', { style: span.style }, (st) => st.text(span.text))
          })
        })
      } else if (branch === 3 && item.kind === 'image') {
        bc.el('image', {
          attrs: { src: item.src, mode: 'widthFix' },
          style: item.style || 'width: 100%;',
        })
      }
    })
  })
}

export function registerSkylineRichTextComponent(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  register(
    'rich-text',
    space
      .defineWithMethodCaller(skylineBuiltinTag('rich-text'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const blocks = (d._blocks as RichRenderItem[] | undefined) ?? []
          ctx.el('view', { style: 'display: flex; flex-direction: column; width: 100%;' }, (wrap) => {
            renderRichItems(wrap, blocks)
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _blocks: [] as RichRenderItem[] }))
      .property('nodes', {
        type: null,
        value: '',
        observer(this: glassEasel.GeneralComponent, nextVal: unknown) {
          this.setData({ _blocks: parseRichTextNodes(nextVal) })
        },
      })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        this.setData({ _blocks: parseRichTextNodes((this.data as Record<string, unknown>).nodes) })
      })
      .registerComponent(),
  )
}
