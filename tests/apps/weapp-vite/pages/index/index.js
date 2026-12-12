const require_common = require("../../weapp-vendors/wevu-runtime.js");
const require_scopedSlots = require("../../weapp-vendors/wevu-runtime2.js");
// src/pages/index/index.vue
require_common.a();
require_scopedSlots.i();
require_scopedSlots.C();
require_common.f();
var __wevuOptions = {
	setData: { pick: [
		"count",
		"doubled",
		"__wvSlotOwnerId",
		"__wvOwnerId",
		"vueSlots",
		"__wvSlotScope"
	] },
	data() {
		return { count: 0 };
	},
	allowNullPropInput: true,
	__wevu_isPage: true,
	setup(__props, { expose }) {
		expose();
		const count = require_common.l$1(0);
		return {
			count,
			doubled: require_common.s(() => count.value * 2)
		};
	},
	__wevuScopedSlotOwnerRequired: true,
	"__wevuBindingManifest": Object.freeze({
		version: 1,
		sourceFile: "src/pages/index/index.vue",
		bindings: [
			{
				id: "b0",
				outputPath: "count"
			},
			{
				id: "b1",
				outputPath: "doubled"
			},
			{
				id: "b2",
				outputPath: "__wvSlotOwnerId"
			},
			{
				id: "b3",
				outputPath: "__wvOwnerId"
			}
		],
		features: { scopedSlots: true }
	}),
	methods: { __weapp_vite_inline_map: { "i0": {
		keys: [],
		fn: (_ctx, _scope, _event) => _ctx.count.value += 1
	} } }
};
require_common.P(__wevuOptions);
module.exports = __wevuOptions;
