import type * as glassEasel from '@tiny-devkit/runtime/glass-easel'
import { createSkylineTemplate, skylineBuiltinTag } from '../../runtime/template'
import type { RegisterFn } from '../../runtime/types'

/**
 * Visual placeholder components for native platform-view tags (`audio`,
 * `video`, `map`, `web-view`), isolated from core layout/form components so
 * host-native platform views can replace them cleanly.
 */
export function registerSkylineMediaPlaceholders(
  space: glassEasel.ComponentSpace,
  register: RegisterFn,
): void {
  register(
    'audio',
    space
      .defineWithMethodCaller(skylineBuiltinTag('audio'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const playing = Boolean(d._playing)
          const controls = d.controls !== false
          const poster = String(d.poster ?? '')
          const name = String(d.name || '未知音频')
          const author = String(d.author || '未知作者')
          ctx.el(
            'view',
            {
              style:
                'display: flex; flex-direction: row; align-items: center; width: 100%; height: 66px; ' +
                'background-color: #ffffff; border: 1px solid #e5e6eb; border-radius: 6px; overflow: hidden; box-sizing: border-box;',
              on: { tap: '_onTogglePlay' },
            },
            (row) => {
              row.el(
                'view',
                {
                  style:
                    'position: relative; width: 64px; height: 64px; flex-shrink: 0; ' +
                    'background-color: #1f2329; display: flex; flex-direction: row; align-items: center; justify-content: center;',
                },
                (thumb) => {
                  thumb.if(poster ? 1 : 0, (pc) => {
                    if (poster) {
                      pc.el('image', {
                        attrs: { src: poster, mode: 'aspectFill' },
                        style: 'position: absolute; left: 0; top: 0; width: 64px; height: 64px;',
                      })
                    }
                  })
                  thumb.if(controls ? 1 : 0, (cc) => {
                    if (controls) {
                      cc.el(
                        'view',
                        {
                          style:
                            'width: 28px; height: 28px; border-radius: 14px; background-color: rgba(0, 0, 0, 0.55); ' +
                            'display: flex; flex-direction: row; align-items: center; justify-content: center;',
                        },
                        (btn) =>
                          btn.el(
                            'text',
                            { style: 'font-size: 12px; color: #ffffff; line-height: 16px;' },
                            (t) => t.text(playing ? '❚❚' : '▶'),
                          ),
                      )
                    }
                  })
                },
              )
              row.el(
                'view',
                {
                  style:
                    'flex: 1; min-width: 0; padding: 0 12px; display: flex; flex-direction: column; justify-content: center;',
                },
                (meta) => {
                  meta.el(
                    'text',
                    { style: 'font-size: 14px; font-weight: 600; color: #1f2329; line-height: 20px;' },
                    (t) => t.text(name),
                  )
                  meta.el(
                    'text',
                    { style: 'font-size: 12px; color: #8f959e; line-height: 18px; margin-top: 2px;' },
                    (t) => t.text(author),
                  )
                },
              )
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _playing: false }))
      .property('src', { type: String, value: '' })
      .property('poster', { type: String, value: '' })
      .property('name', { type: String, value: '' })
      .property('author', { type: String, value: '' })
      .property('controls', { type: Boolean, value: true })
      .property('loop', { type: Boolean, value: false })
      .methods({
        _onTogglePlay(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          const next = !Boolean(d._playing)
          this.setData({ _playing: next })
          this.triggerEvent(next ? 'play' : 'pause', {})
        },
      })
      .registerComponent(),
  )

  register(
    'video',
    space
      .defineWithMethodCaller(skylineBuiltinTag('video'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const poster = String(d.poster ?? '')
          const controls = d.controls !== false
          const muted = Boolean(d.muted)
          const playing = Boolean(d._playing)
          const fit = String(d.objectFit || 'contain')
          const imgMode = fit === 'fill' ? 'scaleToFill' : fit === 'cover' ? 'aspectFill' : 'aspectFit'
          ctx.el(
            'view',
            {
              style:
                'position: relative; width: 100%; height: 100%; min-height: 180px; ' +
                'background-color: #000000; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end;',
              on: { tap: '_onTogglePlay' },
            },
            (box) => {
              box.if(poster ? 1 : 0, (pc) => {
                if (poster) {
                  pc.el('image', {
                    attrs: { src: poster, mode: imgMode },
                    style: 'position: absolute; left: 0; top: 0; width: 100%; height: 100%;',
                  })
                }
              })
              box.el(
                'view',
                {
                  style:
                    'position: absolute; left: 0; top: 0; right: 0; bottom: 0; ' +
                    'display: flex; flex-direction: row; align-items: center; justify-content: center; pointer-events: none;',
                },
                (center) => {
                  center.if(!playing ? 1 : 0, (ic) => {
                    if (!playing) {
                      ic.el(
                        'view',
                        {
                          style:
                            'width: 44px; height: 44px; border-radius: 22px; background-color: rgba(0, 0, 0, 0.55); ' +
                            'display: flex; flex-direction: row; align-items: center; justify-content: center;',
                        },
                        (btn) =>
                          btn.el(
                            'text',
                            { style: 'font-size: 18px; color: #ffffff; line-height: 22px;' },
                            (t) => t.text('▶'),
                          ),
                      )
                    }
                  })
                },
              )
              box.if(controls ? 1 : 0, (cc) => {
                if (controls) {
                  cc.el(
                    'view',
                    {
                      style:
                        'width: 100%; height: 32px; padding: 0 10px; box-sizing: border-box; ' +
                        'background-color: rgba(0, 0, 0, 0.55); display: flex; flex-direction: row; ' +
                        'align-items: center; justify-content: space-between;',
                    },
                    (bar) => {
                      bar.el(
                        'text',
                        { style: 'font-size: 12px; color: #ffffff; line-height: 18px;' },
                        (t) => t.text(playing ? '❚❚ Playing' : '▶ 00:00 / 00:00'),
                      )
                      bar.el(
                        'text',
                        { style: 'font-size: 11px; color: #e5e6eb; line-height: 16px;' },
                        (t) => t.text(`${muted ? 'Muted' : 'Audio'} · ${fit}`),
                      )
                    },
                  )
                }
              })
              box.slot()
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .data(() => ({ _playing: false }))
      .property('src', { type: String, value: '' })
      .property('poster', { type: String, value: '' })
      .property('controls', { type: Boolean, value: true })
      .property('muted', { type: Boolean, value: false })
      .property('showMuteBtn', { type: Boolean, value: false })
      .property('enableDanmu', { type: Boolean, value: false })
      .property('danmuBtn', { type: Boolean, value: false })
      .property('objectFit', { type: String, value: 'contain' })
      .property('autoplay', { type: Boolean, value: false })
      .property('loop', { type: Boolean, value: false })
      .methods({
        _onTogglePlay(this: glassEasel.GeneralComponent) {
          const d = this.data as Record<string, unknown>
          const next = !Boolean(d._playing)
          this.setData({ _playing: next })
          this.triggerEvent(next ? 'play' : 'pause', {})
        },
      })
      .registerComponent(),
  )

  register(
    'map',
    space
      .defineWithMethodCaller(skylineBuiltinTag('map'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const lat = Number(d.latitude ?? 39.9042).toFixed(4)
          const lng = Number(d.longitude ?? 116.4074).toFixed(4)
          const scale = Math.round(Number(d.scale ?? 16))
          const showCompass = Boolean(d.showCompass)
          const satellite = Boolean(d.enableSatellite)
          const markers = Array.isArray(d.markers)
            ? (d.markers as Array<{ id?: unknown; title?: unknown }>)
            : []
          const bg = satellite ? '#1d354d' : '#e6f2e6'
          const fg = satellite ? '#e5f0ff' : '#1f2329'
          ctx.el(
            'view',
            {
              style:
                `position: relative; width: 100%; height: 100%; min-height: 160px; background-color: ${bg}; ` +
                'overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; padding: 10px; box-sizing: border-box;',
            },
            (box) => {
              box.el(
                'view',
                { style: 'display: flex; flex-direction: row; align-items: center; justify-content: space-between;' },
                (top) => {
                  top.el(
                    'text',
                    { style: `font-size: 11px; color: ${fg}; line-height: 16px;` },
                    (t) => t.text(`Map · z${scale}${satellite ? ' · Satellite' : ''}`),
                  )
                  top.if(showCompass ? 1 : 0, (cc) => {
                    if (showCompass) {
                      cc.el(
                        'view',
                        {
                          style:
                            'width: 24px; height: 24px; border-radius: 12px; background-color: rgba(255,255,255,0.9); ' +
                            'display: flex; flex-direction: row; align-items: center; justify-content: center;',
                        },
                        (c) => c.el('text', { style: 'font-size: 11px; font-weight: 700; color: #fa5151;' }, (t) => t.text('N')),
                      )
                    }
                  })
                },
              )
              box.el(
                'view',
                { style: 'display: flex; flex-direction: row; align-items: center; justify-content: center; gap: 6px;' },
                (mid) => {
                  mid.forEach(markers.slice(0, 4), (mc, item) => {
                    const label = String(item?.title || 'Pin')
                    mc.el(
                      'view',
                      {
                        style:
                          'padding: 3px 8px; border-radius: 999px; background-color: #ffffff; ' +
                          'border: 1px solid #07c160; display: flex; flex-direction: row; align-items: center;',
                      },
                      (pin) =>
                        pin.el(
                          'text',
                          { style: 'font-size: 11px; font-weight: 600; color: #07c160; line-height: 16px;' },
                          (t) => t.text(`📍 ${label}`),
                        ),
                    )
                  })
                },
              )
              box.el(
                'text',
                { style: `font-size: 11px; color: ${fg}; line-height: 16px;` },
                (t) => t.text(`${lat}, ${lng}`),
              )
              box.slot()
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('latitude', { type: Number, value: 39.9042 })
      .property('longitude', { type: Number, value: 116.4074 })
      .property('scale', { type: Number, value: 16 })
      .property('markers', { type: Array, value: [] })
      .property('showCompass', { type: Boolean, value: false })
      .property('enableZoom', { type: Boolean, value: true })
      .property('enableSatellite', { type: Boolean, value: false })
      .property('enableTraffic', { type: Boolean, value: false })
      .registerComponent(),
  )

  register(
    'web-view',
    space
      .defineWithMethodCaller(skylineBuiltinTag('web-view'))
      .template(
        createSkylineTemplate((ctx, d) => {
          const src = String(d.src ?? '')
          ctx.el(
            'view',
            {
              style:
                'width: 100%; min-height: 48px; padding: 10px 12px; box-sizing: border-box; ' +
                'background-color: #f0f5ff; border: 1px solid #adc6ff; border-radius: 6px; ' +
                'display: flex; flex-direction: column;',
            },
            (box) => {
              box.el(
                'text',
                { style: 'font-size: 12px; font-weight: 600; color: #1677ff; line-height: 18px;' },
                (t) => t.text('web-view'),
              )
              box.el(
                'text',
                { style: 'font-size: 11px; color: #4e5969; line-height: 16px; margin-top: 2px;' },
                (t) => t.text(src || '(empty src)'),
              )
            },
          )
        }) as never,
      )
      .options({ multipleSlots: false, writeIdToDOM: true })
      .property('src', { type: String, value: '' })
      .registerComponent(),
  )
}
