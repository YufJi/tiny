
const HTML_A = '<div style="line-height:22px;color:#1f2329;"><h3 style="margin:0 0 6px;font-size:16px;">RichText 标题</h3><p style="margin:0 0 6px;">支持 <strong>加粗</strong>、<em>斜体</em>、<span style="color:#07c160;">绿色高亮</span> 与 <span style="color:#fa5151;text-decoration:underline;">下划线警告</span>。</p></div>'
const HTML_B = '<div style="line-height:22px;color:#1f2329;"><p style="margin:0;">已切换为第二段 HTML：<span style="color:#1677ff;font-weight:700;">动态更新成功</span>。</p></div>'

const NODES_A = [
  {
    name: 'div',
    attrs: { style: 'padding: 10px; background: #f5f6f8; border-radius: 6px; line-height: 22px;' },
    children: [
      { type: 'text', text: '节点数组模式：' },
      {
        name: 'span',
        attrs: { style: 'color: #1677ff; font-weight: 700;' },
        children: [{ type: 'text', text: 'Hello World!' }],
      },
    ],
  },
]
const NODES_B = [
  {
    name: 'div',
    attrs: { style: 'padding: 10px; background: #e8fff1; border-radius: 6px; line-height: 22px;' },
    children: [
      { type: 'text', text: '已更新节点数组：' },
      {
        name: 'span',
        attrs: { style: 'color: #07c160; font-weight: 700;' },
        children: [{ type: 'text', text: 'Tiny RichText Updated' }],
      },
    ],
  },
]

Component({
  properties: { renderer: { type: String, value: 'webview' } },
  data: {
    htmlAlt: false,
    nodesAlt: false,
    htmlNodes: HTML_A,
    arrayNodes: NODES_A,
    statusText: '初始渲染 HTML + Node 两种模式',
  },
  methods: {
    onToggleHtml() {
      const next = !this.data.htmlAlt
      this.setData({ htmlAlt: next, htmlNodes: next ? HTML_B : HTML_A, statusText: `html=${next ? 'B' : 'A'}` })
    },
    onToggleNodes() {
      const next = !this.data.nodesAlt
      this.setData({ nodesAlt: next, arrayNodes: next ? NODES_B : NODES_A, statusText: `nodes=${next ? 'B' : 'A'}` })
    },
  },
})
