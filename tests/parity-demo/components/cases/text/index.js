const SAMPLE_LINES = [
  '2011年1月，微信1.0发布',
  '同年5月，微信2.0语音对讲发布',
  '10月，微信3.0新增摇一摇功能',
  '2012年3月，微信用户突破1亿',
  '4月份，微信4.0朋友圈发布',
  '2017年1月，小程序发布',
]

Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    extraLine: [SAMPLE_LINES[0], SAMPLE_LINES[1]],
    canAdd: true,
    canRemove: true,
    scrollTop: 0,
    newlineSample: '第一行文本（\\n 显式换行）\n第二行文本 · Agy 123',
    linkTapCount: 0,
    statusText: '对照红线检查文字垂直居中，并测试增删行',
  },
  methods: {
    onAddLine() {
      const next = this.data.extraLine.slice()
      if (next.length >= SAMPLE_LINES.length) return
      next.push(SAMPLE_LINES[next.length])
      this.setData({
        extraLine: next,
        canAdd: next.length < SAMPLE_LINES.length,
        canRemove: next.length > 0,
        scrollTop: next.length * 40,
        statusText: `lines=${next.length}`,
      })
    },
    onRemoveLine() {
      const next = this.data.extraLine.slice()
      if (next.length === 0) return
      next.pop()
      this.setData({
        extraLine: next,
        canAdd: next.length < SAMPLE_LINES.length,
        canRemove: next.length > 0,
        statusText: `lines=${next.length}`,
      })
    },
    onTapLink() {
      const next = this.data.linkTapCount + 1
      this.setData({ linkTapCount: next, statusText: `inline link tap #${next}` })
    },
  },
})
