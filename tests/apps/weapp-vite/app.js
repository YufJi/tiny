const require_common = require("./weapp-vendors/wevu-runtime.js");
// src/app.vue
require_common.o({ component: { allowNullPropInput: true } });
require_common._$2({
	data() {
		return { autoRoutes: {
			"pages": ["pages/index/index", "pages/layouts/index"],
			"entries": ["pages/index/index", "pages/layouts/index"],
			"subPackages": []
		} };
	},
	setup(__props, { expose }) {
		expose();
		return { autoRoutes: {
			"pages": ["pages/index/index", "pages/layouts/index"],
			"entries": ["pages/index/index", "pages/layouts/index"],
			"subPackages": []
		} };
	}
});
