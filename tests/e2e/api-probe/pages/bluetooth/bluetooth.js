const probe = require('../../utils/probe')

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.devices = []
    this.entries = [
      ['openBluetoothAdapter', () => wx.openBluetoothAdapter()],
      ['getBluetoothAdapterState', () => wx.getBluetoothAdapterState()],
      ['startBluetoothDevicesDiscovery', () => {
        this.devices = []
        return wx.startBluetoothDevicesDiscovery({ allowDuplicatesKey: true })
      }],
      ['stopBluetoothDevicesDiscovery', () => wx.stopBluetoothDevicesDiscovery()],
      ['getBluetoothDevices', () => wx.getBluetoothDevices().then((result) => {
        this.devices = result.devices || []
        return { count: this.devices.length, first: this.devices[0] }
      })],
      ['getConnectedBluetoothDevices', () => wx.getConnectedBluetoothDevices({ services: [] })],
      ['watch adapter state', () => {
        wx.onBluetoothAdapterStateChange((payload) => this.report('adapterStateChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch adapter state', () => wx.offBluetoothAdapterStateChange()],
      ['watch device found', () => {
        wx.onBluetoothDeviceFound((payload) => {
          const found = payload.devices || []
          this.devices = this.devices.concat(found)
          this.report('deviceFound', 'event', { count: found.length, first: found[0] })
        })
        return 'listening'
      }],
      ['unwatch device found', () => wx.offBluetoothDeviceFound()],

      ['connect first discovered device', () => {
        const device = this.devices[0]
        if (!device) return Promise.reject({ errMsg: 'discover a device first' })
        this.deviceId = device.deviceId
        return wx.createBLEConnection({ deviceId: device.deviceId, timeout: 10000 })
      }],
      ['getBLEDeviceServices', () => {
        if (!this.deviceId) return Promise.reject({ errMsg: 'connect first' })
        return wx.getBLEDeviceServices({ deviceId: this.deviceId }).then((result) => {
          const services = result.services || []
          this.serviceId = (services[0] || {}).uuid
          return { count: services.length, serviceId: this.serviceId }
        })
      }],
      ['getBLEDeviceCharacteristics', () => {
        if (!this.deviceId || !this.serviceId) return Promise.reject({ errMsg: 'list services first' })
        return wx.getBLEDeviceCharacteristics({
          deviceId: this.deviceId,
          serviceId: this.serviceId,
        }).then((result) => {
          const list = result.characteristics || []
          const target = list.find((item) => item.properties && (item.properties.notify || item.properties.read))
          this.characteristicId = (target || list[0] || {}).uuid
          return { count: list.length, characteristicId: this.characteristicId }
        })
      }],
      ['readBLECharacteristicValue', () => {
        if (!this.characteristicId) return Promise.reject({ errMsg: 'list characteristics first' })
        return wx.readBLECharacteristicValue({
          deviceId: this.deviceId,
          serviceId: this.serviceId,
          characteristicId: this.characteristicId,
        })
      }],
      ['writeBLECharacteristicValue hello', () => {
        if (!this.characteristicId) return Promise.reject({ errMsg: 'list characteristics first' })
        const bytes = new Uint8Array([104, 105])
        return wx.writeBLECharacteristicValue({
          deviceId: this.deviceId,
          serviceId: this.serviceId,
          characteristicId: this.characteristicId,
          value: bytes.buffer,
        })
      }],
      ['notifyBLECharacteristicValueChange on', () => {
        if (!this.characteristicId) return Promise.reject({ errMsg: 'list characteristics first' })
        return wx.notifyBLECharacteristicValueChange({
          deviceId: this.deviceId,
          serviceId: this.serviceId,
          characteristicId: this.characteristicId,
          state: true,
        })
      }],
      ['watch characteristic value', () => {
        wx.onBLECharacteristicValueChange((payload) => this.report('characteristicValueChange', 'event', {
          deviceId: payload.deviceId,
          characteristicId: payload.characteristicId,
          bytes: payload.value ? new Uint8Array(payload.value).length : 0,
        }))
        return 'listening'
      }],
      ['unwatch characteristic value', () => wx.offBLECharacteristicValueChange()],
      ['watch MTU change', () => {
        wx.onBLEMTUChange((payload) => this.report('bleMTUChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch MTU change', () => wx.offBLEMTUChange()],
      ['getBLEDeviceRSSI', () => wx.getBLEDeviceRSSI({ deviceId: this.deviceId })],
      ['getBLEDeviceRSSI', () => wx.getBLEDeviceRSSI({ deviceId: this.deviceId })],
      ['getBLEMTU', () => wx.getBLEMTU({ deviceId: this.deviceId })],
      ['watch connection state', () => {
        wx.onBLEConnectionStateChange((payload) => this.report('connectionStateChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch connection state', () => wx.offBLEConnectionStateChange()],
      ['closeBLEConnection', () => wx.closeBLEConnection({ deviceId: this.deviceId })],
      ['closeBluetoothAdapter', () => wx.closeBluetoothAdapter()],
      ['openSystemBluetoothSetting', () => wx.openSystemBluetoothSetting()],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
