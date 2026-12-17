const probe = require('../../utils/probe')

Page(Object.assign({
  data: {
    names: [],
    log: '',
  },

  onLoad() {
    this.entries = [
      ['checkIsPictureInPictureActive', () => wx.checkIsPictureInPictureActive({})],
      ['setTabBarStyle', () => wx.setTabBarStyle({ color: '#333333', selectedColor: '#0a7aff' })],
      ['setTabBarItem', () => wx.setTabBarItem({ index: 0, text: 'Home' })],
      ['setTabBarBadge', () => wx.setTabBarBadge({ index: 0, text: '1' })],
      ['removeTabBarBadge', () => wx.removeTabBarBadge({ index: 0 })],
      ['showTabBarRedDot', () => wx.showTabBarRedDot({ index: 0 })],
      ['hideTabBarRedDot', () => wx.hideTabBarRedDot({ index: 0 })],
      ['showTabBar', () => wx.showTabBar({})],
      ['hideTabBar', () => wx.hideTabBar({})],
      ['showToast', () => wx.showToast({ title: 'Tiny gallery', icon: 'none' })],
      ['hideToast', () => wx.hideToast()],
      ['showLoading', () => wx.showLoading({ title: 'Loading' })],
      ['hideLoading', () => wx.hideLoading()],
      ['showModal', () => wx.showModal({ title: 'Tiny', content: 'Confirm?', showCancel: true })],
      ['showActionSheet', () => wx.showActionSheet({ itemList: ['A', 'B', 'C'] })],
      ['setNavigationBarTitle', () => wx.setNavigationBarTitle({ title: '画廊' })],
      ['setNavigationBarColor', () => wx.setNavigationBarColor({
        frontColor: '#ffffff',
        backgroundColor: '#0a7aff',
      })],
      ['showNavigationBarLoading', () => wx.showNavigationBarLoading()],
      ['hideNavigationBarLoading', () => wx.hideNavigationBarLoading()],
      ['setTopBarText', () => wx.setTopBarText({ text: 'top bar' })],
      ['setBackgroundColor', () => wx.setBackgroundColor({ backgroundColor: '#f2f2f2' })],
      ['setBackgroundTextStyle', () => wx.setBackgroundTextStyle({ textStyle: 'dark' })],
      ['setWindowSize 320x568', () => wx.setWindowSize({ width: 320, height: 568 })],
      ['hideHomeButton', () => wx.hideHomeButton()],
      ['enableAlertBeforeUnload', () => wx.enableAlertBeforeUnload({ message: '离开？' })],
      ['disableAlertBeforeUnload', () => wx.disableAlertBeforeUnload()],
      ['pageScrollTo top', () => wx.pageScrollTo({ scrollTop: 0, duration: 300 })],
      ['startPullDownRefresh', () => wx.startPullDownRefresh()],
      ['stopPullDownRefresh', () => wx.stopPullDownRefresh()],
      ['showShareMenu', () => wx.showShareMenu({ withShareTicket: false })],
      ['hideShareMenu', () => wx.hideShareMenu()],
      ['updateShareMenu', () => wx.updateShareMenu({ withShareTicket: false })],
      ['showKeyboard', () => wx.showKeyboard({ defaultValue: 'tiny' })],
      ['updateKeyboard', () => wx.updateKeyboard({ value: 'tiny gallery' })],
      ['hideKeyboard', () => wx.hideKeyboard()],
      ['watch keyboard height', () => {
        wx.onKeyboardHeightChange((payload) => this.report('keyboardHeightChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch keyboard height', () => wx.offKeyboardHeightChange()],
      ['getSelectedTextRange', () => wx.getSelectedTextRange({})],
      ['watch window resize', () => {
        wx.onWindowResize((payload) => this.report('windowResize', 'event', payload))
        return 'listening'
      }],
      ['unwatch window resize', () => wx.offWindowResize()],
      ['watch theme change', () => {
        wx.onThemeChange((payload) => this.report('themeChange', 'event', payload))
        return 'listening'
      }],
      ['unwatch theme change', () => wx.offThemeChange()],
      ['watch app show/hide', () => {
        wx.onAppShow((payload) => this.report('appShow', 'event', payload))
        wx.onAppHide((payload) => this.report('appHide', 'event', payload))
        return 'listening'
      }],
      ['unwatch app show/hide', () => {
        wx.offAppShow()
        wx.offAppHide()
        return 'removed'
      }],
      ['watch key down/up', () => {
        wx.onKeyDown((payload) => this.report('keyDown', 'event', payload))
        wx.onKeyUp((payload) => this.report('keyUp', 'event', payload))
        return 'listening'
      }],
      ['unwatch key down/up', () => {
        wx.offKeyDown()
        wx.offKeyUp()
        return 'removed'
      }],
    ]
    this.setData({ names: this.entries.map((entry) => entry[0]) })
  },
}, probe.methods))
