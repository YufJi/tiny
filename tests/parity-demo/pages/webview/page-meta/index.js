Page({
  data: { nbTitle: 'page-meta · WebView', nbLoading: false, toggled: false },
  onToggleTitle() {
    const toggled = !this.data.toggled
    this.setData({ toggled, nbTitle: toggled ? '动态标题已生效' : 'page-meta · WebView' })
  },
  onToggleLoading() { this.setData({ nbLoading: !this.data.nbLoading }) },
})
