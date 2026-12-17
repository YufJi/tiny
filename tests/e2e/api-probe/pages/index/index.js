const WAV_DATA_URL = (function buildWav() {
  const rate = 8000
  const samples = 1600
  const buffer = new ArrayBuffer(44 + samples * 2)
  const view = new DataView(buffer)
  function write(offset, text) {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i))
  }
  write(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  write(36, 'data')
  view.setUint32(40, samples * 2, true)
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return 'data:audio/wav;base64,' + btoa(binary)
})()

function errorText(err) {
  if (!err) return 'unknown'
  return err.errMsg || err.message || String(err)
}

Page({
  data: {
    log: '',
    baseUrl: '',
    latitude: 30.5,
    longitude: 114.3,
    scale: 18,
  },

  onLoad() {
    this.lines = []
    this.pending = 2
    this.runDeterministic()
  },

  append(line) {
    this.lines.push(line)
    this.setData({ log: this.lines.join('\n') })
  },

  finishDeterministic() {
    this.pending -= 1
    if (this.pending === 0) this.append('ready')
  },

  runDeterministic() {
    try {
      wx.setStorageSync('probe-storage', 'value')
      const stored = wx.getStorageSync('probe-storage')
      this.append('storage:' + (stored === 'value' ? 'ok' : 'bad:' + String(stored)))
    } catch (error) {
      this.append('storage:fail:' + errorText(error))
    }

    try {
      wx.batchSetStorageSync([{ key: 'probe-a', value: 1 }, { key: 'probe-b', value: 2 }])
      const batch = wx.batchGetStorageSync(['probe-a', 'probe-b'])
      this.append('batch:' + (JSON.stringify(batch) === '[1,2]' ? 'ok' : 'bad:' + JSON.stringify(batch)))
    } catch (error) {
      this.append('batch:fail:' + errorText(error))
    }

    try {
      const fs = wx.getFileSystemManager()
      try {
        fs.mkdirSync('wxfile://usr/probe', true)
      } catch (error) {
        // Already exists on a warm run.
      }
      fs.writeFileSync('wxfile://usr/probe/a.txt', 'hello', 'utf8')
      const text = fs.readFileSync('wxfile://usr/probe/a.txt', 'utf8')
      const names = fs.readdirSync('wxfile://usr/probe')
      const ok = text === 'hello' && names.indexOf('a.txt') >= 0
      this.append('fs:' + (ok ? 'ok' : 'bad:' + text + ':' + names.join(',')))
    } catch (error) {
      this.append('fs:fail:' + errorText(error))
    }

    this.runWorker()
    this.runOffscreen()
  },

  runWorker() {
    try {
      const worker = wx.createWorker('workers/echo.js')
      worker.onMessage((message) => {
        const echoed = message && message.echo
        this.append('worker:' + (echoed === 42 ? 'ok' : 'bad:' + JSON.stringify(message)))
        worker.terminate()
        this.finishDeterministic()
      })
      worker.postMessage({ value: 42 })
    } catch (error) {
      this.append('worker:fail:' + errorText(error))
      this.finishDeterministic()
    }
  },

  runOffscreen() {
    try {
      const canvas = wx.createOffscreenCanvas({ type: '2d', width: 8, height: 8 })
      const context = canvas.getContext('2d')
      context.fillStyle = '#ff0000'
      context.fillRect(0, 0, 8, 8)
      wx.canvasGetImageData({
        canvas,
        x: 0,
        y: 0,
        width: 1,
        height: 1,
        success: (result) => {
          const data = result.data || []
          const ok = data[0] === 255 && data[1] === 0 && data[2] === 0 && data[3] === 255
          this.append('offscreen:' + (ok ? 'ok' : 'bad:' + Array.prototype.slice.call(data, 0, 4).join(',')))
          this.finishDeterministic()
        },
        fail: (error) => {
          this.append('offscreen:fail:' + errorText(error))
          this.finishDeterministic()
        },
      })
    } catch (error) {
      this.append('offscreen:fail:' + errorText(error))
      this.finishDeterministic()
    }
  },

  chooseImage() {
    wx.chooseImage({
      count: 1,
      sizeType: ['original'],
      sourceType: ['album'],
      success: (result) => {
        const paths = result.tempFilePaths || []
        this.append('chooseImage:' + (paths.length === 1 ? 'ok' : 'bad:' + paths.length))
      },
      fail: (error) => this.append('chooseImage:fail:' + errorText(error)),
    })
  },

  chooseMedia() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: ['album'],
      success: (result) => {
        const files = result.tempFiles || []
        this.append('chooseMedia:' + (files.length === 1 ? 'ok' : 'bad:' + files.length))
      },
      fail: (error) => this.append('chooseMedia:fail:' + errorText(error)),
    })
  },

  chooseVideo() {
    wx.chooseVideo({
      sourceType: ['album'],
      success: (result) => {
        this.append('chooseVideo:' + (result.tempFilePath ? 'ok' : 'bad:no-path'))
      },
      fail: (error) => this.append('chooseVideo:fail:' + errorText(error)),
    })
  },

  playAudio() {
    const audio = wx.createInnerAudioContext()
    audio.src = WAV_DATA_URL
    audio.onEnded(() => {
      this.append('audio:ok')
      audio.destroy()
    })
    audio.onError((error) => {
      this.append('audio:fail:' + errorText(error))
      audio.destroy()
    })
    audio.play()
  },

  scanCode() {
    wx.scanCode({
      success: (result) => this.append('scan:ok:' + result.result),
      fail: (error) => this.append('scan:fail:' + errorText(error)),
    })
  },

  runNetwork() {
    const base = this.data.baseUrl
    if (!base) {
      this.append('network:fail:no-base-url')
      return
    }
    wx.request({
      url: base + '/probe-response.json',
      success: (result) => {
        const body = typeof result.data === 'string' ? result.data : JSON.stringify(result.data || {})
        this.append('request:' + (result.statusCode === 200 && body.indexOf('"ok": true') >= 0 || body.indexOf('"ok":true') >= 0 ? 'ok' : 'bad:' + result.statusCode + ':' + body))
      },
      fail: (error) => this.append('request:fail:' + errorText(error)),
    })
    wx.downloadFile({
      url: base + '/probe-response.json',
      success: (result) => {
        this.append('download:' + (result.statusCode === 200 && result.tempFilePath ? 'ok' : 'bad:' + result.statusCode))
      },
      fail: (error) => this.append('download:fail:' + errorText(error)),
    })
  },

  openDevice() {
    wx.navigateTo({ url: '/pages/device/device' })
  },

  openStorage() {
    wx.navigateTo({ url: '/pages/storage/storage' })
  },

  openNetwork() {
    wx.navigateTo({ url: '/pages/network/network' })
  },

  openMedia() {
    wx.navigateTo({ url: '/pages/media/media' })
  },

  openUI() {
    wx.navigateTo({ url: '/pages/ui/ui' })
  },

  openBluetooth() {
    wx.navigateTo({ url: '/pages/bluetooth/bluetooth' })
  },

  openBeacon() {
    wx.navigateTo({ url: '/pages/beacon/beacon' })
  },

  openNative() {
    wx.navigateTo({ url: '/pages/native/native' })
  },

  openSockets() {
    wx.navigateTo({ url: '/pages/sockets/sockets' })
  },

  openMediaEdit() {
    wx.navigateTo({ url: '/pages/media-edit/media-edit' })
  },

  openSensors() {
    wx.navigateTo({ url: '/pages/sensors/sensors' })
  },

  openMisc() {
    wx.navigateTo({ url: '/pages/misc/misc' })
  },

  openLifecycle() {
    wx.navigateTo({ url: '/pages/lifecycle/lifecycle' })
  },

  runMap() {
    const context = wx.createMapContext('map')
    context.getScale({
      success: (result) => this.append('map:scale:' + result.scale),
      fail: (error) => this.append('map:scale:fail:' + errorText(error)),
    })
    context.moveToLocation({
      latitude: 31.23,
      longitude: 121.47,
      success: () => {
        context.getCenterLocation({
          success: (result) => this.append('map:moved:' + result.latitude + ',' + result.longitude),
          fail: (error) => this.append('map:fail:' + errorText(error)),
        })
      },
      fail: (error) => this.append('map:move:fail:' + errorText(error)),
    })
  },
})
