const probe = require('../../utils/probe')
const media = require('../../utils/media')

Page(Object.assign({
  data: {
    names: [],
    log: '',
    videoUrl: media.VIDEO_URL,
    latitude: 31.23,
    longitude: 121.47,
    scale: 15,
  },

  onLoad() {
    this.entries = [
      ['saveVideoToPhotosAlbum', () => wx.saveVideoToPhotosAlbum({ filePath: media.VIDEO_URL })],
      ['saveMediaToPhotosAlbum', () => wx.saveMediaToPhotosAlbum({ filePath: media.IMAGE_DATA_URL, mediaType: 'image' })],
      ['playBackgroundAudio', () => wx.playBackgroundAudio({
        dataUrl: media.WAV_DATA_URL,
        title: 'Tiny gallery',
      })],
      ['pauseBackgroundAudio', () => wx.pauseBackgroundAudio()],
      ['stopBackgroundAudio', () => wx.stopBackgroundAudio()],
      ['seekBackgroundAudio', () => wx.seekBackgroundAudio({ position: 0 })],
      ['getBackgroundAudioPlayerState', () => wx.getBackgroundAudioPlayerState()],
      ['startRecord', () => wx.startRecord({ duration: 3000 })],
      ['stopRecord', () => wx.stopRecord()],
      ['watch background audio', () => {
        wx.onBackgroundAudioPlay((payload) => this.report('backgroundAudioPlay', 'event', payload))
        wx.onBackgroundAudioPause((payload) => this.report('backgroundAudioPause', 'event', payload))
        wx.onBackgroundAudioStop((payload) => this.report('backgroundAudioStop', 'event', payload))
        return 'listening'
      }],
      ['unwatch background audio', () => {
        wx.offBackgroundAudioPlay()
        wx.offBackgroundAudioPause()
        wx.offBackgroundAudioStop()
        return 'removed'
      }],
      ['chooseImage', () => wx.chooseImage({ count: 1, sourceType: ['album'] })],
      ['chooseMedia', () => wx.chooseMedia({ count: 1, mediaType: ['image'], sourceType: ['album'] })],
      ['chooseVideo', () => wx.chooseVideo({ sourceType: ['album'] })],
      ['chooseMessageFile', () => wx.chooseMessageFile({ count: 1 })],
      ['previewImage(data url)', () => wx.previewImage({ urls: [media.IMAGE_DATA_URL] })],
      ['previewMedia(data url)', () => wx.previewMedia({
        sources: [{ url: media.IMAGE_DATA_URL, type: 'image' }],
      })],
      ['getImageInfo(data url)', () => wx.getImageInfo({ src: media.IMAGE_DATA_URL })],
      ['getVideoInfo(sample)', () => wx.getVideoInfo({ src: media.VIDEO_URL })],
      ['compressImage', () => wx.compressImage({ src: media.IMAGE_DATA_URL, quality: 50 })],
      ['cropImage', () => wx.cropImage({
        src: media.IMAGE_DATA_URL,
        cropScale: '1:1',
        cropOffset: 'center',
      })],
      ['saveImageToPhotosAlbum', () => wx.saveImageToPhotosAlbum({ filePath: media.IMAGE_DATA_URL })],

      ['createInnerAudioContext', () => {
        if (!this.audio) {
          this.audio = wx.createInnerAudioContext()
          this.audio.onEnded(() => this.report('innerAudio ended', 'event', {}))
          this.audio.onError((error) => this.report('innerAudio error', 'event', error))
        }
        return typeof this.audio.play
      }],
      ['innerAudio play', () => {
        if (!this.audio) return Promise.reject({ errMsg: 'create the context first' })
        this.audio.src = media.WAV_DATA_URL
        return this.audio.play()
      }],
      ['innerAudio pause', () => this.audio && this.audio.pause()],
      ['innerAudio seek(0.1)', () => this.audio && this.audio.seek(0.1)],
      ['innerAudio stop', () => this.audio && this.audio.stop()],
      ['innerAudio destroy', () => {
        if (this.audio) this.audio.destroy()
        this.audio = undefined
        return 'destroyed'
      }],

      ['backgroundAudio play', () => {
        const manager = wx.getBackgroundAudioManager()
        manager.title = 'Tiny gallery'
        manager.src = media.WAV_DATA_URL
        return manager.play()
      }],
      ['backgroundAudio pause', () => wx.getBackgroundAudioManager().pause()],
      ['backgroundAudio stop', () => wx.getBackgroundAudioManager().stop()],

      ['recorder start', () => {
        if (!this.recorder) {
          this.recorder = wx.getRecorderManager()
          this.recorder.onStop((result) => this.report('recorder stop', 'event', result))
          this.recorder.onError((error) => this.report('recorder error', 'event', error))
        }
        const manager = this.recorder
        const started = new Promise((resolve) => {
          manager.onStart(() => resolve('recording'))
        })
        manager.start({ duration: 5000, format: 'mp3' })
        return started
      }],
      ['recorder stop', () => this.recorder && this.recorder.stop()],

      ['playVoice', () => wx.playVoice({ filePath: media.WAV_DATA_URL })],
      ['pauseVoice', () => wx.pauseVoice()],
      ['stopVoice', () => wx.stopVoice()],

      ['videoContext play', () => wx.createVideoContext('gallery-video').play()],
      ['videoContext pause', () => wx.createVideoContext('gallery-video').pause()],
      ['videoContext seek(0.5)', () => wx.createVideoContext('gallery-video').seek(0.5)],
      ['videoContext playbackRate(1.5)', () => wx.createVideoContext('gallery-video').playbackRate(1.5)],
      ['videoContext requestFullScreen', () => wx.createVideoContext('gallery-video').requestFullScreen({ direction: 90 })],
      ['videoContext exitFullScreen', () => wx.createVideoContext('gallery-video').exitFullScreen()],

      ['mapContext getScale', () => wx.createMapContext('gallery-map').getScale()],
      ['mapContext getCenter', () => wx.createMapContext('gallery-map').getCenterLocation()],
      ['mapContext moveToLocation', () => wx.createMapContext('gallery-map').moveToLocation({
        latitude: 31.23,
        longitude: 121.47,
      })],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
