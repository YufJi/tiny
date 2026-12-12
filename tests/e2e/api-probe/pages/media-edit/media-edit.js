const probe = require('../../utils/probe')

const SAMPLE_VIDEO = 'https://www.w3schools.com/html/mov_bbb.mp4'

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.entries = [
      ['openLocation (Shanghai)', () => wx.openLocation({
        latitude: 31.23,
        longitude: 121.47,
        name: 'Shanghai',
        address: 'People Square',
        scale: 16,
      })],
      ['download sample video', () => wx.downloadFile({ url: SAMPLE_VIDEO }).then((result) => {
        this.videoPath = result.tempFilePath
        return result
      })],
      ['compressVideo (low)', () => {
        const src = this.videoPath || 'wxfile://usr/downloads/missing.mp4'
        return wx.compressVideo({ src, quality: 'low' })
      }],
      ['openVideoEditor', () => {
        const filePath = this.videoPath || 'wxfile://usr/downloads/missing.mp4'
        return wx.openVideoEditor({ filePath })
      }],
      ['write dummy mp4 then compress', () => {
        const manager = wx.getFileSystemManager()
        manager.mkdirSync('wxfile://usr/gallery', true)
        manager.writeFileSync('wxfile://usr/gallery/dummy.mp4', 'not a video', 'utf8')
        return wx.compressVideo({ src: 'wxfile://usr/gallery/dummy.mp4', quality: 'medium' })
      }],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
