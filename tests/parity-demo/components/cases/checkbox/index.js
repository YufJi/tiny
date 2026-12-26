
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    items: [
      { value: 'USA', name: '美国（默认未选）', checked: false, disabled: false, color: '#07c160' },
      { value: 'CHN', name: '中国（默认选中）', checked: true, disabled: false, color: '#07c160' },
      { value: 'BRA', name: '巴西（自定义蓝色）', checked: true, disabled: false, color: '#1677ff' },
      { value: 'LOCK', name: '禁用选项（disabled）', checked: true, disabled: true, color: '#07c160' },
    ],
    statusText: 'selected: ["CHN","BRA","LOCK"]',
  },
  methods: {
    onGroupChange(e) {
      const value = (e.detail && e.detail.value) || []
      this.setData({ statusText: `selected: ${JSON.stringify(value)}` })
    },
  },
})
