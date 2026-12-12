const probe = require('../../utils/probe')

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.entries = [
      // Worker.
      ['createWorker + round trip', () => {
        if (this.worker) return 'already created'
        this.worker = wx.createWorker('workers/echo.js')
        return new Promise((resolve, reject) => {
          this.worker.onMessage((message) => {
            resolve(message)
            this.worker.terminate()
            this.worker = undefined
          })
          this.worker.postMessage({ value: 42 })
          setTimeout(() => reject({ errMsg: 'worker reply timeout' }), 8000)
        })
      }],

      // Offscreen canvas + pixels.
      ['offscreen canvas + imageData', () => {
        const canvas = wx.createOffscreenCanvas({ type: '2d', width: 8, height: 8 })
        const context = canvas.getContext('2d')
        context.fillStyle = '#ff0000'
        context.fillRect(0, 0, 8, 8)
        return wx.canvasGetImageData({
          canvas,
          x: 0,
          y: 0,
          width: 1,
          height: 1,
        }).then((result) => ({ bytes: Array.prototype.slice.call(result.data, 0, 4) }))
      }],
      ['canvasPutImageData', () => {
        const canvas = wx.createOffscreenCanvas({ type: '2d', width: 4, height: 4 })
        const context = canvas.getContext('2d')
        const data = new Uint8ClampedArray(4 * 4 * 4)
        data[0] = 0
        data[1] = 255
        data[2] = 0
        data[3] = 255
        return wx.canvasPutImageData({ canvas, data, x: 0, y: 0, width: 4, height: 4 })
      }],
      ['canvasToTempFilePath', () => {
        const canvas = wx.createOffscreenCanvas({ type: '2d', width: 4, height: 4 })
        const context = canvas.getContext('2d')
        context.fillStyle = '#00ff00'
        context.fillRect(0, 0, 4, 4)
        return wx.canvasToTempFilePath({ canvas, width: 4, height: 4 })
      }],

      // Identity (host mock).
      ['login', () => wx.login()],
      ['checkSession', () => wx.checkSession()],
      ['authorize scope.userInfo', () => wx.authorize({ scope: 'scope.userInfo' })],
      ['getSetting', () => wx.getSetting()],
      ['openSetting', () => wx.openSetting()],
      ['getUserProfile', () => wx.getUserProfile({ desc: 'gallery' })],

      // Clipboard.
      ['setClipboardData', () => wx.setClipboardData({ data: 'tiny gallery' })],
      ['getClipboardData', () => wx.getClipboardData()],

      // Env / config.
      ['getExtConfig', () => wx.getExtConfig()],
      ['getExtConfigSync', () => wx.getExtConfigSync()],
      ['getLaunchOptionsSync', () => wx.getLaunchOptionsSync()],
      ['getEnterOptionsSync', () => wx.getEnterOptionsSync()],
      ['canIUse wx.request', () => wx.canIUse('wx.request')],
      ['canIUse unknown', () => wx.canIUse('wx.notARealApi')],
      ['loadFontFace (remote)', () => wx.loadFontFace({
        global: true,
        family: 'Tiny Gallery',
        source: 'url("https://fonts.gstatic.com/s/roboto/v30/KFOmCnqEu92Fr1Mu4mxK.woff2")',
      })],
      ['getUserCryptoManager random', () => {
        const manager = wx.getUserCryptoManager()
        return manager.getRandomValues({ length: 8 }).then((result) => ({
          bytes: Array.prototype.slice.call(new Uint8Array(result.randomValues), 0, 8),
        }))
      }],

      // Runtime error subscriptions.
      ['watch error / notFound / rejection', () => {
        wx.onError((payload) => this.report('error', 'event', payload))
        wx.onPageNotFound((payload) => this.report('pageNotFound', 'event', payload))
        wx.onUnhandledRejection((payload) => this.report('unhandledRejection', 'event', payload))
        return 'listening'
      }],
      ['unwatch error / notFound / rejection', () => {
        wx.offError()
        wx.offPageNotFound()
        wx.offUnhandledRejection()
        return 'removed'
      }],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
