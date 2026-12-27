const CASE_GROUPS = [
  {
    priority: 'P0',
    title: 'P0 · 核心布局与高频交互',
    subtitle: 'WebView / Skyline 首轮像素与交互对齐基线',
    items: [
      { id: 'view', name: 'view', tags: ['view'], desc: 'Flex 布局、盒模型、边框圆角阴影、定位、hover-class' },
      { id: 'text', name: 'text', tags: ['text'], desc: '字号字重、行高标尺、嵌套 text、多行省略、space' },
      { id: 'scroll-view', name: 'scroll-view', tags: ['scroll-view'], desc: '纵横滚动、弹性回弹、默认/自定义下拉刷新、滚动驱动动画' },
      { id: 'button', name: 'button', tags: ['button'], desc: 'type / plain / disabled / loading / size=mini / 行高居中' },
      { id: 'image', name: 'image', tags: ['image'], desc: 'scaleToFill / aspectFit / aspectFill / widthFix、圆角裁剪' },
    ],
  },
  {
    priority: 'P1',
    title: 'P1 · 表单控件与基础内容',
    subtitle: '业务表单、内容展示与状态反馈组件',
    items: [
      { id: 'input', name: 'input', tags: ['input'], desc: '文本/数字/密码输入、placeholder、disabled、事件回显' },
      { id: 'textarea', name: 'textarea', tags: ['textarea'], desc: '多行输入、auto-height、maxlength、禁用态' },
      { id: 'switch', name: 'switch', tags: ['switch'], desc: 'switch / checkbox 形态、checked、自定义色值、禁用态' },
      { id: 'checkbox', name: 'checkbox', tags: ['checkbox', 'checkbox-group'], desc: '多选组、勾选态、禁用态、自定义颜色、change 事件' },
      { id: 'radio', name: 'radio', tags: ['radio', 'radio-group'], desc: '单选组、选中态、禁用态、自定义颜色、change 事件' },
      { id: 'slider', name: 'slider', tags: ['slider'], desc: '步进、show-value、轨道与滑块色值、changing/change' },
      { id: 'form', name: 'form & label', tags: ['form', 'label'], desc: 'form 提交/重置与 label 点击聚焦联动' },
      { id: 'icon', name: 'icon', tags: ['icon'], desc: '全量内置图标类型、尺寸阶梯、自定义颜色' },
      { id: 'progress', name: 'progress', tags: ['progress'], desc: '进度百分比、show-info、线宽圆角、动态步进' },
      { id: 'rich-text', name: 'rich-text', tags: ['rich-text'], desc: 'HTML 字符串与节点数组富文本渲染' },
    ],
  },
  {
    priority: 'P2',
    title: 'P2 · 交互容器与导航',
    subtitle: '轮播、选择器、拖拽、弹层与响应式容器',
    items: [
      { id: 'swiper', name: 'swiper', tags: ['swiper', 'swiper-item'], desc: '横纵轮播、指示点、循环衔接、前后边距' },
      { id: 'navigator', name: 'navigator', tags: ['navigator'], desc: 'navigate / redirect / navigateBack 路由跳转与 hover' },
      { id: 'picker', name: 'picker', tags: ['picker'], desc: 'selector / multiSelector / time / date 选择器' },
      { id: 'picker-view', name: 'picker-view', tags: ['picker-view', 'picker-view-column'], desc: '内嵌滚轮选择器与选中指示条' },
      { id: 'movable-view', name: 'movable-view', tags: ['movable-area', 'movable-view'], desc: '自由拖拽、惯性、越界回弹与坐标重置' },
      { id: 'page-container', name: 'page-container', tags: ['page-container'], desc: '底部/顶部/居中弹出层、圆角、遮罩与关闭回调' },
      { id: 'root-portal', name: 'root-portal', tags: ['root-portal'], desc: '穿透父级 overflow:hidden 的全局挂载层' },
      { id: 'match-media', name: 'match-media', tags: ['match-media'], desc: '视口宽度与横竖屏媒体查询条件渲染' },
      { id: 'grid-view', name: 'grid-view', tags: ['grid-view'], desc: '等高多列网格容器（WebView 与 Skyline 对照）' },
    ],
  },
  {
    priority: 'P3',
    title: 'P3 · 画布、媒体与宿主能力',
    subtitle: '2D Canvas、音视频、覆盖层、页面元信息与地图/网页',
    items: [
      { id: 'canvas', name: 'canvas', tags: ['canvas'], desc: 'Canvas 2D 基础矩形、圆形与文字绘制' },
      { id: 'video', name: 'video', tags: ['video'], desc: '播放器容器尺寸、封面、控制条与属性占位' },
      { id: 'audio', name: 'audio', tags: ['audio'], desc: '音频组件布局与基础属性展示' },
      { id: 'cover-view', name: 'cover-view', tags: ['cover-view', 'cover-image'], desc: '原生层上方覆盖文本与图标布局' },
      { id: 'page-meta', name: 'page-meta', tags: ['page-meta', 'navigation-bar'], desc: '声明式页面元信息与导航栏标题联动' },
      { id: 'map-webview', name: 'map & web-view', tags: ['map', 'web-view'], desc: '地图标记点占位与按需挂载 web-view' },
    ],
  },
]

module.exports = {
  CASE_GROUPS,
}
