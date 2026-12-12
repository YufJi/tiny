const probe = require('../../utils/probe')

let socket

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.entries = [
      ['sendSocketMessage (global)', () => wx.sendSocketMessage({ data: 'global-ping' })],
      ['closeSocket (global)', () => wx.closeSocket({ code: 1000, reason: 'global' })],
      ['watch socket open', () => {
        wx.onSocketOpen((payload) => this.report('socketOpen', 'event', payload))
        return 'listening'
      }],
      ['unwatch socket open', () => wx.offSocketOpen()],
      ['watch socket message', () => {
        wx.onSocketMessage((payload) => this.report('socketMessage', 'event', payload))
        return 'listening'
      }],
      ['unwatch socket message', () => wx.offSocketMessage()],
      ['watch socket close', () => {
        wx.onSocketClose((payload) => this.report('socketClose', 'event', payload))
        return 'listening'
      }],
      ['unwatch socket close', () => wx.offSocketClose()],
      ['watch socket error', () => {
        wx.onSocketError((payload) => this.report('socketError', 'event', payload))
        return 'listening'
      }],
      ['unwatch socket error', () => wx.offSocketError()],
      ['request GET example.com', () => wx.request({ url: 'https://example.com' })],
      ['request with header', () => wx.request({
        url: 'https://example.com',
        header: { 'X-Tiny-Probe': 'gallery' },
        timeout: 10000,
      })],
      ['request responseType text', () => wx.request({
        url: 'https://example.com',
        responseType: 'text',
        dataType: 'text',
      })],
      ['downloadFile example.com', () => wx.downloadFile({ url: 'https://example.com' })],
      ['prepare upload file', () => {
        const manager = wx.getFileSystemManager()
        manager.mkdirSync('wxfile://usr/gallery', true)
        manager.writeFileSync('wxfile://usr/gallery/upload.txt', 'tiny gallery', 'utf8')
        return 'wxfile://usr/gallery/upload.txt'
      }],
      ['uploadFile httpbin', () => wx.uploadFile({
        url: 'https://httpbin.org/post',
        filePath: 'wxfile://usr/gallery/upload.txt',
        name: 'file',
        formData: { from: 'tiny' },
      })],
      ['connectSocket echo', () => {
        if (socket) return Promise.resolve('already connected')
        socket = wx.connectSocket({ url: 'wss://ws.postman-echo.com/raw' })
        socket.onOpen(() => this.report('socketOpen', 'event', {}))
        socket.onMessage((payload) => this.report('socketMessage', 'event', payload))
        socket.onError((error) => this.report('socketError', 'event', error))
        socket.onClose((payload) => this.report('socketClose', 'event', payload))
        return 'connecting'
      }],
      ['send ping', () => {
        if (!socket) return Promise.reject({ errMsg: 'connect first' })
        return socket.send({ data: 'ping' })
      }],
      ['closeSocket', () => {
        if (!socket) return Promise.reject({ errMsg: 'connect first' })
        const closing = socket
        socket = undefined
        return closing.close({ code: 1000, reason: 'gallery' })
      }],
      ['watch network status', () => {
        wx.onNetworkStatusChange((payload) => this.report('networkStatusChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch network status', () => wx.offNetworkStatusChange()],
      ['watch network weak', () => {
        wx.onNetworkWeakChange((payload) => this.report('networkWeakChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch network weak', () => wx.offNetworkWeakChange()],
      ['getNetworkType', () => wx.getNetworkType()],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
