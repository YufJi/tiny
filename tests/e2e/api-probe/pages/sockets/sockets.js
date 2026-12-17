const probe = require('../../utils/probe')

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.entries = [
      ['getLocalIPAddress', () => wx.getLocalIPAddress()],

      ['createTCPSocket', () => {
        if (this.tcp) return 'already created'
        this.tcp = wx.createTCPSocket()
        this.tcp.onConnect(() => this.report('tcp connect', 'event', {}))
        this.tcp.onMessage((payload) => this.report('tcp message', 'event', {
          bytes: payload.message && payload.message.byteLength
            ? payload.message.byteLength
            : String(payload.message || '').length,
        }))
        this.tcp.onError((error) => this.report('tcp error', 'event', error))
        this.tcp.onClose(() => this.report('tcp close', 'event', {}))
        return typeof this.tcp.connect
      }],
      ['tcp connect example.com:80', () => {
        if (!this.tcp) return Promise.reject({ errMsg: 'create the socket first' })
        return this.tcp.connect({ address: 'example.com', port: 80, timeout: 10 })
      }],
      ['tcp send HTTP GET', () => {
        if (!this.tcp) return Promise.reject({ errMsg: 'create the socket first' })
        return this.tcp.write('GET / HTTP/1.1\r\nHost: example.com\r\nConnection: close\r\n\r\n')
      }],
      ['tcp close', () => this.tcp && this.tcp.close()],

      ['createUDPSocket', () => {
        if (this.udp) return 'already created'
        this.udp = wx.createUDPSocket()
        this.udp.onMessage((payload) => this.report('udp message', 'event', payload.remoteInfo || {}))
        this.udp.onError((error) => this.report('udp error', 'event', error))
        this.udp.onClose(() => this.report('udp close', 'event', {}))
        return typeof this.udp.send
      }],
      ['udp bind 0.0.0.0:0', () => {
        if (!this.udp) return Promise.reject({ errMsg: 'create the socket first' })
        return this.udp.bind({ address: '0.0.0.0', port: 0 })
      }],
      ['udp send 127.0.0.1:9', () => {
        if (!this.udp) return Promise.reject({ errMsg: 'create the socket first' })
        return this.udp.send({ address: '127.0.0.1', port: 9, message: 'ping' })
      }],
      ['udp send ArrayBuffer', () => {
        if (!this.udp) return Promise.reject({ errMsg: 'create the socket first' })
        return this.udp.send({
          address: '127.0.0.1',
          port: 9,
          message: new Uint8Array([1, 2, 3]).buffer,
        })
      }],
      ['udp close', () => this.udp && this.udp.close()],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
