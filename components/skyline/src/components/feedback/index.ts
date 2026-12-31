import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'

const ICON_PRESETS: Record<string, { glyph: string; color: string }> = {
  success: { glyph: '\uEA06', color: '#09bb07' },
  info: { glyph: '\uEA03', color: '#10aeff' },
  warn: { glyph: '\uEA0B', color: '#f76260' },
  waiting: { glyph: '\uEA09', color: '#10aeff' },
  safe_success: { glyph: '\uEA04', color: '#09bb07' },
  safe_warn: { glyph: '\uEA05', color: '#ffbe00' },
  success_circle: { glyph: '\uEA07', color: '#09bb07' },
  success_no_circle: { glyph: '\uEA08', color: '#09bb07' },
  waiting_circle: { glyph: '\uEA0A', color: '#10aeff' },
  circle: { glyph: '\uEA01', color: '#c9c9c9' },
  download: { glyph: '\uEA02', color: '#09bb07' },
  info_circle: { glyph: '\uEA0C', color: '#09bb07' },
  cancel: { glyph: '\uEA0D', color: '#f43530' },
  search: { glyph: '\uEA0E', color: '#b2b2b2' },
  clear: { glyph: '\uEA0F', color: '#b2b2b2' },
}

type ProgressRuntime = {
  _timerId?: ReturnType<typeof setInterval>
  _lastPercent?: number
  _attached?: boolean
}

function clampPercent(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(100, n))
}

function stopProgressTimer(comp: glassEasel.GeneralComponent): void {
  const rt = comp as unknown as ProgressRuntime
  if (rt._timerId !== undefined) {
    clearInterval(rt._timerId)
    rt._timerId = undefined
  }
}

function startProgressAnimation(
  comp: glassEasel.GeneralComponent,
  fromPrevious: boolean,
): void {
  stopProgressTimer(comp)
  const d = comp.data as Record<string, unknown>
  const rt = comp as unknown as ProgressRuntime
  const target = clampPercent(d.percent)
  const active = Boolean(d.active)
  if (!active) {
    rt._lastPercent = target
    comp.setData({ _curPercent: target, _animInitialized: true })
    return
  }

  const mode = String(d.activeMode || 'backwards')
  const prevDisplayed = d._animInitialized
    ? clampPercent(d._curPercent)
    : clampPercent(rt._lastPercent ?? 0)
  const start = (fromPrevious && mode === 'forwards') ? prevDisplayed : 0
  const rawDuration = Number(d.duration)
  const stepMs = Number.isFinite(rawDuration) ? rawDuration : 30

  if (stepMs <= 0 || Math.abs(target - start) < 0.001) {
    rt._lastPercent = target
    comp.setData({ _curPercent: target, _animInitialized: true })
    comp.triggerEvent('activeend', { curPercent: target }, { bubbles: true, composed: true })
    return
  }

  let current = start
  comp.setData({ _curPercent: current, _animInitialized: true })
  const dir = target > start ? 1 : -1

  const tick = (): void => {
    const liveTarget = clampPercent((comp.data as Record<string, unknown>).percent)
    if (
      (dir > 0 && current + 1 >= liveTarget)
      || (dir < 0 && current - 1 <= liveTarget)
      || current === liveTarget
    ) {
      current = liveTarget
      rt._lastPercent = liveTarget
      stopProgressTimer(comp)
      comp.setData({ _curPercent: liveTarget, _animInitialized: true })
      comp.triggerEvent('activeend', { curPercent: liveTarget }, { bubbles: true, composed: true })
      return
    }
    current += dir
    rt._lastPercent = current
    comp.setData({ _curPercent: current, _animInitialized: true })
  }

  rt._timerId = setInterval(tick, Math.max(1, stepMs))
}

export function registerSkylineFeedbackComponents(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  register(
    'icon',
    space
      .defineWithMethodCaller(skylineBuiltinTag('icon'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const type = String(d.type || 'info')
          const size = Math.max(10, Number(d.size ?? 23))
          const preset = ICON_PRESETS[type] ?? ICON_PRESETS.info!
          const color = String(d.color || preset.color)
          ctx.el(
            'view',
            {
              style: `display: flex; flex-direction: row; align-items: center; justify-content: center; width: ${size}px; height: ${size}px;`,
            },
            (c) => {
              c.el(
                'text',
                { style: `font-family: weui; font-size: ${size}px; line-height: 1; color: ${color};` },
                (t) => t.text(preset.glyph),
              )
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('type', { type: String, value: 'info' })
      .property('size', { type: Number, value: 23 })
      .property('color', { type: String, value: '' })
      .registerComponent(),
  )

  register(
    'progress',
    space
      .defineWithMethodCaller(skylineBuiltinTag('progress'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const pct = d._animInitialized
            ? clampPercent(d._curPercent)
            : (d.active ? 0 : clampPercent(d.percent))
          const stroke = Math.max(1, Number.parseFloat(String(d.strokeWidth ?? 6)) || 6)
          const radius = Math.max(0, Number.parseFloat(String(d.borderRadius ?? 0)) || 0)
          const activeColor = String(d.activeColor || d.color || '#09bb07')
          const bgColor = String(d.backgroundColor || '#ebebeb')
          const fontSize = Math.max(10, Number.parseFloat(String(d.fontSize ?? 16)) || 16)
          ctx.el('view', { class: 'sky-progress-wrap' }, (wrap) => {
            wrap.el(
              'view',
              {
                class: 'sky-progress-track',
                style: `height: ${stroke}px; border-radius: ${radius}px; background-color: ${bgColor};`,
              },
              (track) => {
                track.el('view', {
                  style: `width: ${pct}%; height: ${stroke}px; border-radius: ${radius}px; background-color: ${activeColor};`,
                })
              },
            )
            wrap.if(d.showInfo ? 1 : 0, (ic) => {
              if (d.showInfo) {
                ic.el('text', { style: `font-size: ${fontSize}px; color: #353535;` }, (t) => {
                  t.text(`${Math.round(pct)}%`)
                })
              }
            })
          })
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _curPercent: 0, _animInitialized: false }))
      .property('percent', {
        type: Number,
        value: 0,
        observer(this: glassEasel.GeneralComponent, _next: number, prev: number) {
          const rt = this as unknown as ProgressRuntime
          if (!rt._attached) return
          if (!(this.data as Record<string, unknown>)._animInitialized) {
            rt._lastPercent = clampPercent(prev)
          }
          startProgressAnimation(this, true)
        },
      })
      .property('showInfo', { type: Boolean, value: false })
      .property('borderRadius', { type: Number, value: 0 })
      .property('fontSize', { type: Number, value: 16 })
      .property('strokeWidth', { type: Number, value: 6 })
      .property('color', { type: String, value: '#09bb07' })
      .property('activeColor', { type: String, value: '' })
      .property('backgroundColor', { type: String, value: '#ebebeb' })
      .property('active', {
        type: Boolean,
        value: false,
        observer(this: glassEasel.GeneralComponent) {
          const rt = this as unknown as ProgressRuntime
          if (!rt._attached) return
          startProgressAnimation(this, true)
        },
      })
      .property('activeMode', { type: String, value: 'backwards' })
      .property('duration', { type: Number, value: 30 })
      .lifetime('attached', function (this: glassEasel.GeneralComponent) {
        const rt = this as unknown as ProgressRuntime
        rt._attached = true
        const d = this.data as Record<string, unknown>
        if (d.active) {
          rt._lastPercent = 0
          startProgressAnimation(this, false)
        } else {
          const pct = clampPercent(d.percent)
          rt._lastPercent = pct
          this.setData({ _curPercent: pct, _animInitialized: true })
        }
      })
      .lifetime('detached', function (this: glassEasel.GeneralComponent) {
        ;(this as unknown as ProgressRuntime)._attached = false
        stopProgressTimer(this)
      })
      .registerComponent(),
  )
}
