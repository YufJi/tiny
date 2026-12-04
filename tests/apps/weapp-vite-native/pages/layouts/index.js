const require_weapp_vendors_weapp_vite_runtime = require("../../weapp-vendors/weapp-vite-runtime.js");
const require_dist = require("../../dist.js");
// src/pages/layouts/index.ts
Page({
	data: {
		__wv_page_layout_name: "default",
		currentLayout: "default",
		cards: [
			{
				title: "default 布局",
				desc: "页面默认命中 src/layouts/default 作为轻量外壳。"
			},
			{
				title: "admin 布局",
				desc: "调用 setPageLayout(\"admin\", props) 后会切换到命名布局。"
			},
			{
				title: "关闭布局",
				desc: "调用 setPageLayout(false) 可恢复为无布局状态。"
			}
		],
		__wv_page_layout_props: {}
	},
	onLoad() {
		require_weapp_vendors_weapp_vite_runtime.setPageLayout("default");
	},
	applyDefaultLayout() {
		this.setData({ currentLayout: "default" });
		require_weapp_vendors_weapp_vite_runtime.setPageLayout("default");
	},
	applyAdminLayout() {
		this.setData({ currentLayout: "admin" });
		require_weapp_vendors_weapp_vite_runtime.setPageLayout("admin", {
			title: "Native Console",
			subtitle: "这个标题来自原生 Page 调用 setPageLayout()。"
		});
	},
	clearLayout() {
		this.setData({ currentLayout: "none" });
		require_weapp_vendors_weapp_vite_runtime.setPageLayout(false);
	},
	async backHome() {
		await require_dist.wpi.navigateTo({ url: "/pages/index/index" });
	},
	__wevuSetPageLayout(layout, props) {
		const __wv_next_layout_name = layout === false ? "__wv_no_layout" : layout;
		const __wv_next_layout_props = layout === false ? {} : props || {};
		const __wv_current_layout_name = this.data.__wv_page_layout_name;
		const __wv_current_layout_props = this.data.__wv_page_layout_props || {};
		if (__wv_current_layout_name === __wv_next_layout_name && Object.keys(__wv_current_layout_props).every((__wv_key) => Object.prototype.hasOwnProperty.call(__wv_next_layout_props, __wv_key) && Object.is(__wv_current_layout_props[__wv_key], __wv_next_layout_props[__wv_key]))) {
			if (Object.keys(__wv_current_layout_props).length === Object.keys(__wv_next_layout_props).length) return;
		}
		this.setData({
			__wv_page_layout_name: __wv_next_layout_name,
			__wv_page_layout_props: __wv_next_layout_props
		});
	}
});
