const require_common = require("../weapp-vendors/wevu-runtime.js");
// src/layouts/admin.vue
var __wevuOptions = {
	properties: {
		vueSlots: {
			type: null,
			value: null
		},
		__wvSlotOwnerId: {
			type: String,
			value: ""
		},
		__wvSlotScope: {
			type: null,
			value: null
		}
	},
	allowNullPropInput: true,
	__wevu_isPage: false,
	props: {
		subtitle: {
			type: String,
			required: false
		},
		title: {
			type: String,
			required: false
		}
	},
	setup(__props, { expose }) {
		expose();
		return { props: __props };
	},
	__wevuPropsDerivedKeys: ["subtitle", "title"],
	"__wevuBindingManifest": Object.freeze({
		version: 1,
		sourceFile: "src/layouts/admin.vue",
		bindings: [{
			id: "b0",
			outputPath: "props.title"
		}, {
			id: "b1",
			outputPath: "props.subtitle"
		}]
	})
};
require_common.P(__wevuOptions);
exports.default = __wevuOptions;
