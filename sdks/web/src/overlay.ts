const OVERLAY_CLASS = 'tiny-web-sdk-overlay'
const STYLE_ID = 'tiny-web-sdk-overlay-style'

const OVERLAY_STYLE = `
.${OVERLAY_CLASS}{position:absolute;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;pointer-events:none;font-family:system-ui,sans-serif}
.${OVERLAY_CLASS} .tiny-web-sdk-mask{position:absolute;inset:0;background:rgba(0,0,0,.45);pointer-events:auto}
.${OVERLAY_CLASS} .tiny-web-sdk-panel{position:relative;pointer-events:auto;min-width:260px;max-width:82%;border-radius:12px;background:#fff;color:#111;padding:20px;box-shadow:0 16px 48px rgba(0,0,0,.28)}
.${OVERLAY_CLASS} .tiny-web-sdk-title{font-size:16px;font-weight:600;margin-bottom:8px;text-align:center}
.${OVERLAY_CLASS} .tiny-web-sdk-content{font-size:14px;line-height:1.5;color:#555;text-align:center;white-space:pre-wrap}
.${OVERLAY_CLASS} .tiny-web-sdk-actions{display:flex;gap:12px;margin-top:20px}
.${OVERLAY_CLASS} .tiny-web-sdk-column{flex-direction:column}
.${OVERLAY_CLASS} button{flex:1;border:0;border-radius:8px;padding:10px 14px;font-size:14px;cursor:pointer;background:#f2f2f2;color:#333}
.${OVERLAY_CLASS} button.tiny-web-sdk-primary{background:#07c160;color:#fff}
.${OVERLAY_CLASS} .tiny-web-sdk-loading{position:relative;pointer-events:auto;background:rgba(0,0,0,.72);color:#fff;border-radius:10px;padding:18px 24px;font-size:14px}
.${OVERLAY_CLASS} .tiny-web-sdk-toast{position:absolute;left:50%;bottom:12%;transform:translateX(-50%);background:rgba(0,0,0,.75);color:#fff;border-radius:8px;padding:10px 16px;font-size:14px;pointer-events:none;max-width:80%}
`

export type TinyWebOverlay = {
  showToast(params: Record<string, unknown>): { errMsg: string }
  hideToast(): { errMsg: string }
  showLoading(params: Record<string, unknown>): { errMsg: string }
  hideLoading(): { errMsg: string }
  showModal(params: Record<string, unknown>): Promise<Record<string, unknown>>
  showActionSheet(params: Record<string, unknown>): Promise<Record<string, unknown>>
  dispose(): void
}

/**
 * DOM overlay for host-owned UI APIs.
 *
 * The overlay lives inside the program container, not at the end of the host
 * page, so a mini-program embedded in a phone frame or a card covers its own
 * surface and nothing else.
 */
export function createTinyWebOverlay(container: HTMLElement): TinyWebOverlay {
  const doc = container.ownerDocument
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let root: HTMLElement | undefined
  let loadingNodes: HTMLElement[] = []

  const installStyle = (): void => {
    if (doc.getElementById(STYLE_ID)) return
    const style = doc.createElement('style')
    style.id = STYLE_ID
    style.textContent = OVERLAY_STYLE
    doc.head?.appendChild(style)
  }

  const ensureRoot = (): HTMLElement => {
    if (!root) {
      const view = doc.defaultView
      if (view && view.getComputedStyle(container).position === 'static') {
        container.style.position = 'relative'
      }
      installStyle()
      root = doc.createElement('div')
      root.className = OVERLAY_CLASS
      container.appendChild(root)
    }
    return root
  }

  const showToast = (params: Record<string, unknown>): { errMsg: string } => {
    const host = ensureRoot()
    const toast = doc.createElement('div')
    toast.className = 'tiny-web-sdk-toast'
    toast.textContent = String(params.title ?? '')
    host.appendChild(toast)
    const duration = Math.max(500, Number(params.duration ?? 1500))
    const timer = setTimeout(() => {
      timers.delete(timer)
      toast.remove()
    }, duration)
    timers.add(timer)
    return { errMsg: 'showToast:ok' }
  }

  const hideToast = (): { errMsg: string } => {
    for (const toast of root?.querySelectorAll<HTMLElement>('.tiny-web-sdk-toast') ?? []) {
      toast.remove()
    }
    return { errMsg: 'hideToast:ok' }
  }

  const hideLoading = (): { errMsg: string } => {
    for (const node of loadingNodes) node.remove()
    loadingNodes = []
    return { errMsg: 'hideLoading:ok' }
  }

  const showLoading = (params: Record<string, unknown>): { errMsg: string } => {
    hideLoading()
    const host = ensureRoot()
    const mask = doc.createElement('div')
    mask.className = 'tiny-web-sdk-mask'
    const panel = doc.createElement('div')
    panel.className = 'tiny-web-sdk-loading'
    panel.textContent = String(params.title ?? '')
    host.append(mask, panel)
    loadingNodes = [mask, panel]
    return { errMsg: 'showLoading:ok' }
  }

  const showModal = (params: Record<string, unknown>): Promise<Record<string, unknown>> => {
    return new Promise((resolve) => {
      const host = ensureRoot()
      const mask = doc.createElement('div')
      mask.className = 'tiny-web-sdk-mask'
      const panel = doc.createElement('div')
      panel.className = 'tiny-web-sdk-panel'
      const title = doc.createElement('div')
      title.className = 'tiny-web-sdk-title'
      title.textContent = String(params.title ?? '')
      const content = doc.createElement('div')
      content.className = 'tiny-web-sdk-content'
      content.textContent = String(params.content ?? '')
      const actions = doc.createElement('div')
      actions.className = 'tiny-web-sdk-actions'
      let closed = false
      const close = (confirm: boolean): void => {
        if (closed) return
        closed = true
        mask.remove()
        panel.remove()
        resolve({ confirm, cancel: !confirm, errMsg: 'showModal:ok' })
      }
      if (params.showCancel !== false) {
        const cancel = doc.createElement('button')
        cancel.textContent = String(params.cancelText ?? '取消')
        cancel.onclick = () => close(false)
        actions.appendChild(cancel)
      }
      const confirm = doc.createElement('button')
      confirm.className = 'tiny-web-sdk-primary'
      confirm.textContent = String(params.confirmText ?? '确定')
      confirm.onclick = () => close(true)
      actions.appendChild(confirm)
      panel.append(title, content, actions)
      host.append(mask, panel)
    })
  }

  const showActionSheet = (params: Record<string, unknown>): Promise<Record<string, unknown>> => {
    return new Promise((resolve) => {
      const host = ensureRoot()
      const mask = doc.createElement('div')
      mask.className = 'tiny-web-sdk-mask'
      const panel = doc.createElement('div')
      panel.className = 'tiny-web-sdk-panel'
      const title = doc.createElement('div')
      title.className = 'tiny-web-sdk-title'
      title.textContent = String(params.title ?? '')
      panel.appendChild(title)
      const actions = doc.createElement('div')
      actions.className = 'tiny-web-sdk-actions tiny-web-sdk-column'
      const items = Array.isArray(params.itemList) ? params.itemList : []
      let closed = false
      const close = (tapIndex: number, errMsg: string): void => {
        if (closed) return
        closed = true
        mask.remove()
        panel.remove()
        resolve({ tapIndex, errMsg })
      }
      items.forEach((item, index) => {
        const button = doc.createElement('button')
        button.textContent = String(item)
        button.onclick = () => close(index, 'showActionSheet:ok')
        actions.appendChild(button)
      })
      const cancel = doc.createElement('button')
      cancel.textContent = String(params.cancelText ?? '取消')
      cancel.onclick = () => close(-1, 'showActionSheet:fail cancel')
      actions.appendChild(cancel)
      panel.appendChild(actions)
      host.append(mask, panel)
    })
  }

  return {
    showToast,
    hideToast,
    showLoading,
    hideLoading,
    showModal,
    showActionSheet,
    dispose() {
      for (const timer of timers) clearTimeout(timer)
      timers.clear()
      loadingNodes = []
      root?.remove()
      root = undefined
    },
  }
}
