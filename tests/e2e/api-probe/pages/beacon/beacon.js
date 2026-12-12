const probe = require('../../utils/probe')

// AirLocate demo UUID: a common iBeacon fixture used by Apple's sample.
const BEACON_UUIDS = ['E2C56DB5-DFFB-48D2-B060-D0F5A71096E0']

Page(Object.assign({
  data: {
    names: [],
    log: '',
    uuids: BEACON_UUIDS.join(','),
  },

  onLoad() {
    this.entries = [
      ['startBeaconDiscovery', () => wx.startBeaconDiscovery({ uuids: BEACON_UUIDS })],
      ['getBeacons', () => wx.getBeacons().then((result) => ({
        count: (result.beacons || []).length,
        first: (result.beacons || [])[0],
      }))],
      ['stopBeaconDiscovery', () => wx.stopBeaconDiscovery()],
      ['watch beacon update', () => {
        wx.onBeaconUpdate((payload) => this.report('beaconUpdate', 'event', {
          count: (payload.beacons || []).length,
        }))
        return 'listening'
      }],
      ['unwatch beacon update', () => wx.offBeaconUpdate()],
      ['watch service change', () => {
        wx.onBeaconServiceChange((payload) => this.report('beaconServiceChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch service change', () => wx.offBeaconServiceChange()],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
