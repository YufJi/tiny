// node_modules/.pnpm/@weapp-core+shared@3.6.0/node_modules/@weapp-core/shared/dist/platforms/runtime/globalKeys.js
var SWAN_RUNTIME_GLOBAL_KEY = "swan";
Object.freeze([
	"wx",
	"my",
	SWAN_RUNTIME_GLOBAL_KEY,
	"tt",
	"jd",
	"xhs"
]);
// node_modules/.pnpm/@weapp-core+shared@3.6.0/node_modules/@weapp-core/shared/dist/platforms/runtime/descriptors.js
var DEFAULT_RUNTIME_HOST_CONFIG_KEY = "__wxConfig";
var DEFAULT_RUNTIME_CAPABILITIES = Object.freeze({
	globalPageStack: true,
	globalCreateSelectorQuery: true,
	selectorQueryScopeByIn: true,
	globalCreateIntersectionObserver: true,
	intersectionObserverScopeByParameter: true,
	pageShareMenu: true,
	shareTimelineRequiresShareAppMessage: true,
	pageScrollApi: true,
	pullDownRefreshApi: true,
	globalRouterApi: true,
	appErrorListener: true,
	appPageNotFoundListener: true,
	appUnhandledRejectionListener: true,
	appThemeChangeListener: true,
	appMemoryWarningListener: true
});
var DEFAULT_PAGE_IDENTITY_RULES = [{
	prefix: "route",
	source: "route"
}];
var MINI_PROGRAM_RUNTIME_DESCRIPTORS = [
	{
		id: "weapp",
		aliases: [
			"weapp",
			"wechat",
			"weixin",
			"wx"
		],
		runtime: {
			globalObjectKey: "wx",
			hostConfigKey: DEFAULT_RUNTIME_HOST_CONFIG_KEY,
			globalResolvePriority: 1,
			routeGlobalResolvePriority: 0,
			capabilities: DEFAULT_RUNTIME_CAPABILITIES,
			pageIdentityRules: [
				{
					prefix: "webview",
					source: "field",
					field: "__wxWebviewId__"
				},
				{
					prefix: "exparser",
					source: "field",
					field: "__wxExparserNodeId__"
				},
				...DEFAULT_PAGE_IDENTITY_RULES
			]
		}
	},
	{
		id: "alipay",
		aliases: [
			"alipay",
			"ali",
			"my"
		],
		runtime: {
			globalObjectKey: "my",
			hostConfigKey: DEFAULT_RUNTIME_HOST_CONFIG_KEY,
			globalResolvePriority: 0,
			routeGlobalResolvePriority: 2,
			capabilities: {
				...DEFAULT_RUNTIME_CAPABILITIES,
				pageShareMenu: false,
				appThemeChangeListener: false
			},
			pageIdentityRules: DEFAULT_PAGE_IDENTITY_RULES
		}
	},
	{
		id: "swan",
		aliases: [
			"swan",
			"baidu",
			"bd"
		],
		runtime: {
			globalObjectKey: SWAN_RUNTIME_GLOBAL_KEY,
			hostConfigKey: DEFAULT_RUNTIME_HOST_CONFIG_KEY,
			capabilities: DEFAULT_RUNTIME_CAPABILITIES,
			pageIdentityRules: DEFAULT_PAGE_IDENTITY_RULES
		}
	},
	{
		id: "tt",
		aliases: [
			"tt",
			"toutiao",
			"bytedance",
			"douyin"
		],
		runtime: {
			globalObjectKey: "tt",
			hostConfigKey: DEFAULT_RUNTIME_HOST_CONFIG_KEY,
			globalResolvePriority: 2,
			routeGlobalResolvePriority: 1,
			capabilities: {
				...DEFAULT_RUNTIME_CAPABILITIES,
				appThemeChangeListener: false
			},
			pageIdentityRules: DEFAULT_PAGE_IDENTITY_RULES
		}
	},
	{
		id: "jd",
		aliases: ["jd", "jingdong"],
		runtime: {
			globalObjectKey: "jd",
			hostConfigKey: DEFAULT_RUNTIME_HOST_CONFIG_KEY,
			capabilities: DEFAULT_RUNTIME_CAPABILITIES,
			pageIdentityRules: DEFAULT_PAGE_IDENTITY_RULES
		}
	},
	{
		id: "xhs",
		aliases: [
			"xhs",
			"xiaohongshu",
			"little-red-book",
			"red"
		],
		runtime: {
			globalObjectKey: "xhs",
			hostConfigKey: DEFAULT_RUNTIME_HOST_CONFIG_KEY,
			capabilities: DEFAULT_RUNTIME_CAPABILITIES,
			pageIdentityRules: DEFAULT_PAGE_IDENTITY_RULES
		}
	}
];
// node_modules/.pnpm/@weapp-core+shared@3.6.0/node_modules/@weapp-core/shared/dist/platforms/runtime/helpers.js
function createMiniProgramPlatformRegistry(descriptors) {
	const descriptorById = /* @__PURE__ */ new Map();
	const aliasToId = /* @__PURE__ */ new Map();
	const runtimeGlobalKeyToId = /* @__PURE__ */ new Map();
	for (const descriptor of descriptors) {
		descriptorById.set(descriptor.id, descriptor);
		runtimeGlobalKeyToId.set(descriptor.runtime.globalObjectKey, descriptor.id);
		aliasToId.set(descriptor.id, descriptor.id);
		for (const alias of descriptor.aliases) {
			const normalized = alias.trim().toLowerCase();
			if (!normalized) continue;
			aliasToId.set(normalized, descriptor.id);
		}
	}
	return {
		aliasToId,
		descriptorById,
		runtimeGlobalKeyToId
	};
}
var { aliasToId: MINI_PROGRAM_PLATFORM_ALIAS_TO_ID, descriptorById: MINI_PROGRAM_PLATFORM_DESCRIPTOR_BY_ID, runtimeGlobalKeyToId: MINI_PROGRAM_RUNTIME_GLOBAL_KEY_TO_ID } = createMiniProgramPlatformRegistry(MINI_PROGRAM_RUNTIME_DESCRIPTORS);
Object.freeze(MINI_PROGRAM_RUNTIME_DESCRIPTORS.map((descriptor) => descriptor.id));
Object.freeze(Array.from(new Set(MINI_PROGRAM_RUNTIME_DESCRIPTORS.map((descriptor) => descriptor.runtime.globalObjectKey))));
var MAX_RUNTIME_RESOLVE_PRIORITY = Number.MAX_SAFE_INTEGER;
function getOrderedRuntimeGlobalKeysByPriority(priorityKey) {
	const ordered = [...MINI_PROGRAM_RUNTIME_DESCRIPTORS].sort((left, right) => {
		const leftPriority = left.runtime[priorityKey] ?? MAX_RUNTIME_RESOLVE_PRIORITY;
		const rightPriority = right.runtime[priorityKey] ?? MAX_RUNTIME_RESOLVE_PRIORITY;
		if (leftPriority !== rightPriority) return leftPriority - rightPriority;
		return MINI_PROGRAM_RUNTIME_DESCRIPTORS.indexOf(left) - MINI_PROGRAM_RUNTIME_DESCRIPTORS.indexOf(right);
	});
	return Object.freeze(Array.from(new Set(ordered.map((descriptor) => descriptor.runtime.globalObjectKey))));
}
getOrderedRuntimeGlobalKeysByPriority("globalResolvePriority");
getOrderedRuntimeGlobalKeysByPriority("routeGlobalResolvePriority");
/**
* @description 小程序平台别名映射表。
*/
var MINI_PROGRAM_PLATFORM_ALIAS_RECORD = {};
for (const [alias, platform] of MINI_PROGRAM_PLATFORM_ALIAS_TO_ID) MINI_PROGRAM_PLATFORM_ALIAS_RECORD[alias] = platform;
Object.freeze(MINI_PROGRAM_PLATFORM_ALIAS_RECORD);
/**
* @description 标准化平台输入。
*/
function normalizeMiniProgramPlatform(input) {
	return input?.trim().toLowerCase() || void 0;
}
/**
* @description 解析平台输入到标准平台标识。
*/
function resolveMiniProgramPlatform(input) {
	const normalized = normalizeMiniProgramPlatform(input);
	if (!normalized) return;
	return MINI_PROGRAM_PLATFORM_ALIAS_TO_ID.get(normalized);
}
/**
* @description 获取平台描述。
*/
function getMiniProgramRuntimeDescriptor(platform) {
	const descriptor = MINI_PROGRAM_PLATFORM_DESCRIPTOR_BY_ID.get(platform);
	if (!descriptor) throw new Error(`不支持的小程序平台 "${platform}"。`);
	return descriptor;
}
/**
* @description 获取平台 runtime 能力描述。
*/
function getMiniProgramRuntimeCapabilities(platform) {
	if (!platform) return DEFAULT_RUNTIME_CAPABILITIES;
	return getMiniProgramRuntimeDescriptor(platform).runtime.capabilities;
}
/**
* @description 判断平台是否支持指定 runtime 能力。
*/
function supportsMiniProgramRuntimeCapability(platform, capabilityName) {
	return getMiniProgramRuntimeCapabilities(platform)[capabilityName] === true;
}
// node_modules/.pnpm/@weapp-core+constants@0.6.4/node_modules/@weapp-core/constants/dist/index.js
var WEVU_PAGE_LAYOUT_SETTER_KEY = "__wevuSetPageLayout";
Object.defineProperty(exports, "WEVU_PAGE_LAYOUT_SETTER_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_PAGE_LAYOUT_SETTER_KEY;
	}
});
Object.defineProperty(exports, "resolveMiniProgramPlatform", {
	enumerable: true,
	get: function() {
		return resolveMiniProgramPlatform;
	}
});
Object.defineProperty(exports, "supportsMiniProgramRuntimeCapability", {
	enumerable: true,
	get: function() {
		return supportsMiniProgramRuntimeCapability;
	}
});
