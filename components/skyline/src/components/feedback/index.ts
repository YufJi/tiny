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
          const pct = Math.max(0, Math.min(100, Number(d.percent ?? 0)))
          const stroke = Math.max(1, Number(d.strokeWidth ?? 6))
          const radius = Math.max(0, Number(d.borderRadius ?? 0))
          const activeColor = String(d.activeColor || d.color || '#09bb07')
          const bgColor = String(d.backgroundColor || '#ebebeb')
          const fontSize = Math.max(10, Number(d.fontSize ?? 16))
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
      .property('percent', { type: Number, value: 0 })
      .property('showInfo', { type: Boolean, value: false })
      .property('borderRadius', { type: Number, value: 0 })
      .property('fontSize', { type: Number, value: 16 })
      .property('strokeWidth', { type: Number, value: 6 })
      .property('color', { type: String, value: '#09bb07' })
      .property('activeColor', { type: String, value: '' })
      .property('backgroundColor', { type: String, value: '#ebebeb' })
      .property('active', { type: Boolean, value: false })
      .registerComponent(),
  )
}
