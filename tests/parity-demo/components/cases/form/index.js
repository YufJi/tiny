
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    statusText: '点击 Submit / Reset 或测试 label 联动',
  },
  methods: {
    onSubmit(e) {
      this.setData({ statusText: `submit: ${JSON.stringify(e.detail.value)}` })
    },
    onReset() {
      this.setData({ statusText: 'form reset triggered' })
    },
    onLabelRadio(e) {
      this.setData({ statusText: `label-for radio=${e.detail.value}` })
    },
    onLabelMulti(e) {
      this.setData({ statusText: `label-multi=${JSON.stringify(e.detail.value)}` })
    },
  },
})
