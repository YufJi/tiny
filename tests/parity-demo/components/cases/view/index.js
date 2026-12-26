Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    tapCount: 0,
    parentCount: 0,
    statusText: '点击绿色区域测试 hover-class / 冒泡拦截',
  },
  methods: {
    onTapBox() {
      const next = this.data.tapCount + 1
      this.setData({ tapCount: next, statusText: `child tap #${next}` })
    },
    onTapParent() {
      const next = this.data.parentCount + 1
      this.setData({ parentCount: next, statusText: `parent tap #${next}` })
    },
  },
})
