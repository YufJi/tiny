
Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    items: [
      { value: 'CHN', name: '中国（默认选中）', checked: true, disabled: false, color: '#07c160' },
      { value: 'USA', name: '美国（自定义蓝色）', checked: false, disabled: false, color: '#1677ff' },
      { value: 'JPN', name: '日本（自定义橙色）', checked: false, disabled: false, color: '#f59f00' },
      { value: 'LOCK', name: '禁用选项（disabled）', checked: false, disabled: true, color: '#07c160' },
    ],
    statusText: 'value: "CHN"',
  },
  methods: {
    onGroupChange(e) {
      const value = (e.detail && e.detail.value) || ''
      this.setData({ statusText: `value: "${value}"` })
    },
  },
})
