const require_common = require("../common.js");
function resolveCurrentPageInstance() {
	const compiledPlatform = require_common.resolveMiniProgramPlatform("weapp");
	if (!require_common.supportsMiniProgramRuntimeCapability(compiledPlatform, "globalPageStack")) return;
	const getCurrentPagesFn = globalThis.getCurrentPages;
	if (typeof getCurrentPagesFn !== "function") return;
	try {
		const pages = getCurrentPagesFn();
		return pages[pages.length - 1];
	} catch {
		return;
	}
}
/**
* 为原生 Page() 页面切换 layout。
*/
function setPageLayout(layout, props) {
	const pageSetter = resolveCurrentPageInstance()?.[require_common.WEVU_PAGE_LAYOUT_SETTER_KEY];
	if (typeof pageSetter === "function") {
		pageSetter(layout, props);
		return;
	}
	throw new Error("setPageLayout() 未找到当前页面实例。请在页面生命周期、事件回调或当前页面上下文中调用。");
}
Object.defineProperty(exports, "setPageLayout", {
	enumerable: true,
	get: function() {
		return setPageLayout;
	}
});
