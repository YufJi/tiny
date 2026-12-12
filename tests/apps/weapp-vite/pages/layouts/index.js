const require_common = require("../../weapp-vendors/wevu-runtime.js");
const require_scopedSlots = require("../../weapp-vendors/wevu-runtime2.js");
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/features/publicLayout.mjs
function k(n, r$1) {
	require_common.f();
	let i = require_common.s$3(), a = require_common.s$2(), o = a && typeof a.route == `string` && a.route ? a : require_common.l() ?? i[i.length - 1];
	o && require_common.r.layout?.attachPageSetter(o), n === !1 ? require_common.h$1(!1) : require_common.h$1(n, r$1);
}
// src/pages/layouts/index.vue
require_common.a();
require_scopedSlots.i();
require_scopedSlots.C();
require_common.f();
var __wevuOptions = {
	setData: { pick: [
		"currentLayout",
		"cards",
		"__wvSlotOwnerId",
		"__wvOwnerId",
		"__wv_page_layout_name",
		"__wv_page_layout_props",
		"vueSlots",
		"__wvSlotScope"
	] },
	data() {
		return {
			currentLayout: "default",
			cards: [
				{
					title: "default 布局",
					desc: "当前页面默认命中 src/layouts/default.vue，适合作为轻量通用外壳。"
				},
				{
					title: "admin 布局",
					desc: "点击按钮后会调用 setPageLayout('admin') 切到命名布局，同时传入标题与说明。"
				},
				{
					title: "关闭布局",
					desc: "也可以通过 setPageLayout(false) 临时移除页面壳，让页面恢复为原始根结构。"
				}
			]
		};
	},
	allowNullPropInput: true,
	__wevu_isPage: true,
	setup(__props, { expose }) {
		expose();
		const currentLayout = require_common.l$1("default");
		const cards = [
			{
				title: "default 布局",
				desc: "当前页面默认命中 src/layouts/default.vue，适合作为轻量通用外壳。"
			},
			{
				title: "admin 布局",
				desc: "点击按钮后会调用 setPageLayout('admin') 切到命名布局，同时传入标题与说明。"
			},
			{
				title: "关闭布局",
				desc: "也可以通过 setPageLayout(false) 临时移除页面壳，让页面恢复为原始根结构。"
			}
		];
		function applyDefaultLayout() {
			currentLayout.value = "default";
			k("default");
		}
		function applyAdminLayout() {
			currentLayout.value = "admin";
			k("admin", {
				title: "业务后台布局",
				subtitle: "这个标题来自 setPageLayout() 传入的 props。"
			});
		}
		function clearLayout() {
			currentLayout.value = "none";
			k(false);
		}
		return {
			currentLayout,
			cards,
			applyDefaultLayout,
			applyAdminLayout,
			clearLayout
		};
	},
	__wevuScopedSlotOwnerRequired: true,
	"__wevuBindingManifest": Object.freeze({
		version: 1,
		sourceFile: "src/pages/layouts/index.vue",
		bindings: [
			{
				id: "b0",
				outputPath: "currentLayout"
			},
			{
				id: "b1",
				outputPath: "cards"
			},
			{
				id: "b2",
				outputPath: "cards"
			},
			{
				id: "b3",
				outputPath: "cards"
			},
			{
				id: "b4",
				outputPath: "__wvSlotOwnerId"
			},
			{
				id: "b5",
				outputPath: "__wvOwnerId"
			},
			{
				id: "b6",
				outputPath: "__wv_page_layout_name"
			},
			{
				id: "b7",
				outputPath: "__wv_page_layout_props"
			}
		],
		features: { scopedSlots: true }
	}),
	methods: { __weapp_vite_inline_map: {
		"i0": {
			keys: [],
			fn: (_ctx, _scope, _event) => _ctx.applyDefaultLayout(_event)
		},
		"i1": {
			keys: [],
			fn: (_ctx, _scope, _event) => _ctx.applyAdminLayout(_event)
		},
		"i2": {
			keys: [],
			fn: (_ctx, _scope, _event) => _ctx.clearLayout(_event)
		}
	} }
};
require_common.P(__wevuOptions);
module.exports = __wevuOptions;
