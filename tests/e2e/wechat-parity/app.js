const frameworkProbe = {
  componentFramework: null,
  renderer: null,
  path: null,
  beforePageLoad: 0,
  afterPageLoad: 0,
  appRoute: 0,
}

function recordFrameworkProbe(event) {
  if (!event || typeof event !== 'object') return
  if (typeof event.componentFramework === 'string') {
    frameworkProbe.componentFramework = event.componentFramework
  }
  if (typeof event.renderer === 'string') {
    frameworkProbe.renderer = event.renderer
  }
  if (typeof event.path === 'string') {
    frameworkProbe.path = event.path
  }
}

// Keep this probe optional so the same fixture still runs on Tiny and on
// WeChat versions that do not expose the internal framework event fields.
if (typeof wx.onBeforePageLoad === 'function') {
  wx.onBeforePageLoad((event) => {
    frameworkProbe.beforePageLoad += 1
    recordFrameworkProbe(event)
  })
}

if (typeof wx.onAfterPageLoad === 'function') {
  wx.onAfterPageLoad((event) => {
    frameworkProbe.afterPageLoad += 1
    recordFrameworkProbe(event)
  })
}

if (typeof wx.onAppRoute === 'function') {
  wx.onAppRoute((event) => {
    frameworkProbe.appRoute += 1
    recordFrameworkProbe(event)
  })
}

App({
  globalData: {
    lifecycle: [],
    frameworkProbe,
  },

  recordLifecycle(entry) {
    this.globalData.lifecycle.push(entry)
    const pages = getCurrentPages()
    const page = pages[pages.length - 1]
    if (page && typeof page.flushLifecycle === 'function') {
      page.flushLifecycle()
    }
  }
})
