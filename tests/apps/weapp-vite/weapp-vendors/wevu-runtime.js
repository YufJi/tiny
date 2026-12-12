// node_modules/.pnpm/@weapp-core+constants@0.6.4/node_modules/@weapp-core/constants/dist/index.js
var WEAPP_VITE_STATEFUL_HMR_BRIDGE_KEY = "__WEAPP_VITE_STATEFUL_HMR_BRIDGE__";
var WEAPP_VITE_STATEFUL_HMR_UNSUPPORTED_REGISTRATION_CODE = "WEAPP_VITE_STATEFUL_HMR_UNSUPPORTED_REGISTRATION";
var WEVU_BINDING_MANIFEST_KEY = "__wevuBindingManifest";
var WEVU_PAGE_LAYOUT_SETTER_KEY = "__wevuSetPageLayout";
var WEVU_PAGE_LAYOUT_NONE = "__wv_no_layout";
var WEVU_PAGE_LAYOUT_NAME_KEY = "__wv_page_layout_name";
var WEVU_PAGE_LAYOUT_PROPS_KEY = "__wv_page_layout_props";
var WEVU_INLINE_HANDLER = "__weapp_vite_inline";
var WEVU_OWNER_HANDLER = "__weapp_vite_owner";
var WEVU_INLINE_MAP_KEY = "__weapp_vite_inline_map";
var WEVU_SCOPED_SLOT_CREATOR_KEY = "__weapp_vite_createScopedSlotComponent";
var WEVU_SLOT_OWNER_ID_KEY = "__wvOwnerId";
var WEVU_SLOT_OWNER_ID_PROP = "__wvSlotOwnerId";
var WEVU_SLOT_PROPS_KEY = "__wvSlotProps";
var WEVU_SLOT_SCOPE_KEY = "__wvSlotScope";
var WEVU_SLOT_OWNER_KEY = "__wvOwner";
var WEVU_SLOT_OWNER_PROXY_KEY = "__wvOwnerProxy";
var WEVU_SLOT_PROPS_DATA_KEY = "__wvSlotPropsData";
var WEVU_SLOT_FUNCTION_TOKEN = "__wv_slot_function__";
var WEVU_SLOT_NAMES_PROP = "vueSlots";
var WEVU_SCOPED_SLOT_OWNER_STORE_KEY = "__wevuScopedSlotOwnerStore";
var WEVU_SCOPED_SLOT_OWNER_SEED_KEY = "__wevuScopedSlotOwnerSeed";
var WEVU_SCOPED_SLOT_OWNER_REQUIRED_KEY = "__wevuScopedSlotOwnerRequired";
var WEVU_PROPS_KEY = "__wevuProps";
var WEVU_SETUP_STATE_KEY = "__wevuSetupState";
var WEVU_CSS_MODULES_KEY = "__wevuCssModules";
var WEVU_PROPS_ALIASES_KEY = "__wevuPropsAliases";
var WEVU_PROPS_DERIVED_KEYS_KEY = "__wevuPropsDerivedKeys";
var WEVU_ATTRS_KEY = "__wevuAttrs";
var WEVU_NATIVE_INSTANCE_KEY = "__wevuNativeInstance";
var WEVU_RUNTIME_KEY = "__wevuRuntime";
var WEVU_RUNTIME_OWNER_ID_KEY = "__wevuRuntimeOwnerId";
var WEVU_RESOLVE_PUBLIC_INSTANCE_METHOD = "__weapp_vite_resolvePublicInstance";
var WEVU_HOST_COMMIT_PROMISE_KEY = "__wevuHostCommitPromise";
var WEVU_TEMPLATE_REFS_KEY = "__wevuTemplateRefs";
var WEVU_LAYOUT_HOSTS_KEY = "__wevuLayoutHosts";
var WEVU_FUNCTION_PROP_PATHS_KEY = "__wevuFunctionPropPaths";
/** 编译模板等待首份 setup 快照的内部标记。 */
var WEVU_SETUP_READY_KEY = "__wevuSetupReady";
var WEVU_SETUP_CONTEXT_INSTANCE_KEY = "__wevuSetupContextInstance";
var WEVU_PROP_KEYS_KEY = "__wevuPropKeys";
var WEVU_READY_CALLED_KEY = "__wevuReadyCalled";
var WEVU_TEMPLATE_REFS_PENDING_KEY = "__wevuTemplateRefsPending";
var WEVU_PENDING_PROP_VALUES_KEY = "__wevuPendingPropValues";
var WEVU_ON_LOAD_CALLED_KEY = "__wevuOnLoadCalled";
var WEVU_PAGE_SCROLL_HOOK_DEPTH_KEY = "__wevuPageScrollHookDepth";
var WEVU_ON_BEFORE_UNMOUNT_HOOK = "__wevuOnBeforeUnmount";
var WEVU_HOOKS_KEY = "__wevuHooks";
var WEVU_EXPOSED_KEY = "__wevuExposed";
var WEVU_PUBLIC_RUNTIME_KEY = "$wevu";
/** 宿主整体替换运行时方法快照，空快照清除旧方法，不写入同名输入属性。 */
var WEVU_HOST_INSTALL_METHOD_KEY = "__wevuHostInstallMethod";
var WEVU_RUNTIME_APP_KEY = "__wevuRuntimeApp";
var WEVU_IS_APP_INSTANCE_KEY = "__wevuIsAppInstance";
var WEVU_APP_PROVIDES_KEY = "__wevuAppProvides";
var WEVU_PROVIDES_KEY = "__wevuProvides";
var WEVU_PARENT_INSTANCE_KEY = "__wevuParentInstance";
/** 微信原生插槽在 setup 前同步关联逻辑父级的编译标记与内部事件。 */
var WEVU_NATIVE_SLOT_CONTEXT_KEY = "__wevuNativeSlotContext";
var WEVU_NATIVE_SLOT_PARENT_EVENT = "__wevu_native_slot_parent";
/** 未投影的原生子节点通过声明地址关联同一模板内的真实宿主实例。 */
var WEVU_NATIVE_DECLARATION_ADDRESS_PROP = "__wv_nativeDeclaration";
var WEVU_NATIVE_DECLARATION_EVENT = "__wevu_native_declaration";
var WEVU_NATIVE_SLOT_PARENT_DATASET_KEY = "wevuNativeSlotParent";
var WEVU_WATCH_STOPS_KEY = "__wevuWatchStops";
var WEVU_EFFECT_SCOPE_KEY = "__wevuEffectScope";
var WEVU_TEMPLATE_REF_MAP_KEY = "__wevuTemplateRefMap";
var WEVU_LAYOUT_HOST_BRIDGE_KEY = "__wevuLayoutHostBridge";
var WEVU_LAYOUT_BRIDGE_PAGE_KEYS = "__wevuLayoutBridgePageKeys";
/** Wevu 原生编译结果携带的注册委托。 */
var WEVU_NATIVE_DOM_COMPONENT_KEY = "__wevuNativeDomComponent";
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/version.mjs
var t$24 = `7.13.0`;
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/scheduler.mjs
var e$26 = Promise.resolve();
var t$23 = /* @__PURE__ */ new Set();
var n$23 = /* @__PURE__ */ new Set();
var r$17 = !1;
var i$24 = !1;
var a$23;
var o$26;
function s$24() {
	i$24 = !1, r$17 = !0, a$23 = /* @__PURE__ */ new Set();
	let e = !1, o = !1, c, l = [];
	try {
		t$23.forEach((e) => {
			a$23?.add(e);
			try {
				let t = e();
				t && typeof t.then == `function` && l.push(t);
			} catch (e) {
				o || (o = !0, c = e);
			}
		});
	} finally {
		t$23.clear(), a$23 = void 0, r$17 = !1, n$23.size && (n$23.forEach((e) => t$23.add(e)), n$23.clear(), i$24 = !0, e = !0);
	}
	if (l.length || e) return Promise.all(l).then(() => e ? s$24() : void 0).then(() => {
		if (o) throw c;
	}, (e) => {
		throw o ? c : e;
	});
	if (o) throw c;
}
function c$23() {
	let t = e$26.then(s$24);
	o$26 = t;
	let n = () => {
		o$26 === t && (o$26 = void 0);
	};
	t.then(n, n);
}
function l$21(e) {
	r$17 && a$23?.has(e) ? n$23.add(e) : (t$23.add(e), !r$17 && !i$24 && (i$24 = !0, c$23()));
}
function u$23(t) {
	let n = o$26 ?? e$26;
	return t ? n.then(t) : n;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/_virtual/_@oxc-project_runtime@0.160.0/helpers/esm/typeof.mjs
function e$25(t) {
	"@babel/helpers - typeof";
	return e$25 = typeof Symbol == `function` && typeof Symbol.iterator == `symbol` ? function(e) {
		return typeof e;
	} : function(e) {
		return e && typeof Symbol == `function` && e.constructor === Symbol && e !== Symbol.prototype ? `symbol` : typeof e;
	}, e$25(t);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/_virtual/_@oxc-project_runtime@0.160.0/helpers/esm/toPrimitive.mjs
function t$22(t, n) {
	if (e$25(t) != `object` || !t) return t;
	var r;
	if (typeof Symbol < `u` && (r = t[Symbol.toPrimitive]) !== void 0) {
		var i = r.call(t, n || `default`);
		if (e$25(i) != `object`) return i;
		throw TypeError(`@@toPrimitive must return a primitive value.`);
	}
	return (n === `string` ? String : Number)(t);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/_virtual/_@oxc-project_runtime@0.160.0/helpers/esm/toPropertyKey.mjs
function n$22(n) {
	var r = t$22(n, `string`);
	return e$25(r) == `symbol` ? r : r + ``;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/_virtual/_@oxc-project_runtime@0.160.0/helpers/esm/defineProperty.mjs
function t$21(t, n, r) {
	return (n = n$22(n)) in t ? Object.defineProperty(t, n, {
		value: r,
		enumerable: !0,
		configurable: !0,
		writable: !0
	}) : t[n] = r, t;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/core.mjs
var n$21 = /* @__PURE__ */ new WeakMap();
var r$16 = null;
var i$23 = [];
var a$22 = !0;
var o$25;
var s$23 = 0;
var c$22 = !1;
var l$20 = /* @__PURE__ */ new Set();
var u$22 = /* @__PURE__ */ new Set();
function d$17(e) {
	if (e.active) {
		if (e.scheduler) {
			let t = o$25;
			o$25 = e._scope;
			try {
				e.scheduler();
			} finally {
				o$25 = t;
			}
		} else e();
	}
}
function p$19() {
	s$23++;
}
function m$17(e) {
	let t = e.values().next();
	if (!t.done) return e.delete(t.value), t.value;
}
function h$13() {
	let e, t = !1;
	c$22 = !0;
	try {
		for (; l$20.size;) {
			let n = m$17(l$20);
			if (n) try {
				d$17(n);
			} catch (n) {
				t || (e = n, t = !0);
			}
		}
	} finally {
		c$22 = !1;
	}
	for (; u$22.size;) {
		let n = u$22.values().next().value;
		u$22.delete(n);
		try {
			n();
		} catch (n) {
			t || (e = n, t = !0);
		}
	}
	if (t) throw e;
}
function g$13() {
	s$23 !== 0 && (s$23--, s$23 === 0 && !c$22 && h$13());
}
function _$11(e) {
	p$19();
	try {
		return e();
	} finally {
		g$13();
	}
}
function v$8(e) {
	let { deps: t } = e;
	for (let n = 0; n < t.length; n++) t[n].delete(e);
	t.length = 0;
}
function y$8(e) {
	e.active && (e.active = !1, v$8(e), e.onStop?.());
}
var b$7 = class {
	constructor(e = !1) {
		if (this.detached = e, t$21(this, `active`, !0), t$21(this, `effects`, []), t$21(this, `cleanups`, []), t$21(this, `parent`, void 0), t$21(this, `scopes`, void 0), !e && o$25) {
			var n;
			if (!o$25.active) {
				this.active = !1;
				return;
			}
			this.parent = o$25, ((n = o$25).scopes || (n.scopes = [])).push(this);
		}
	}
	run(e) {
		if (!this.active) return;
		let t = o$25;
		o$25 = this;
		try {
			return e();
		} finally {
			o$25 = t;
		}
	}
	stop() {
		if (!this.active) return;
		this.active = !1;
		let e = o$25;
		o$25 = this;
		let t, n = !1, r = (e) => {
			n || (t = e, n = !0);
		};
		try {
			let e = this.effects.splice(0);
			for (let t of e) try {
				y$8(t);
			} catch (e) {
				r(e);
			}
			let t = this.cleanups.splice(0);
			for (let e of t) try {
				e();
			} catch (e) {
				r(e);
			}
			let n = this.scopes;
			if (this.scopes = void 0, n) {
				for (let e of n) try {
					e.stop();
				} catch (e) {
					r(e);
				}
				n.length = 0;
			}
		} finally {
			if (this.parent?.scopes) {
				let e = this.parent.scopes.indexOf(this);
				e >= 0 && this.parent.scopes.splice(e, 1);
			}
			this.parent = void 0, o$25 = e;
		}
		if (n) throw t;
	}
};
function x$6(e = !1) {
	return new b$7(e);
}
function C$6(e) {
	o$25?.active && o$25.cleanups.push(e);
}
function T$1(e) {
	o$25 && (o$25.active ? o$25.effects.push(e) : y$8(e));
}
function E$1(e, t = {}) {
	let n = function() {
		if (!n.active || n._running) return e();
		v$8(n);
		let t = o$25;
		o$25 = n._scope;
		let s = a$22;
		try {
			return a$22 = !0, n._running = !0, i$23.push(n), r$16 = n, e();
		} finally {
			i$23.pop(), r$16 = i$23[i$23.length - 1] ?? null, n._running = !1, o$25 = t, a$22 = s;
		}
	};
	return n.deps = [], n.scheduler = t.scheduler, n.onStop = t.onStop, n.active = !0, n._running = !1, n._fn = e, n._scope = o$25, n;
}
function D$1(e, t, n) {
	let r = E$1(e, t);
	return r._computed = n, T$1(r), t.lazy || r(), r;
}
function O$2(e, t = {}) {
	return D$1(e, t, !1);
}
function k$3(e, t = {}) {
	return D$1(e, t, !0);
}
function A$3(e, t) {
	if (!a$22 || !r$16) return;
	let i = n$21.get(e);
	i || (i = /* @__PURE__ */ new Map(), n$21.set(e, i));
	let o = i.get(t);
	o || (o = /* @__PURE__ */ new Set(), i.set(t, o)), o.has(r$16) || (o.add(r$16), r$16.deps.push(o));
}
function j$2(e) {
	e._running || (e._computed ? d$17(e) : s$23 > 0 || c$22 ? l$20.add(e) : d$17(e));
}
function M$2(e, t) {
	let i = n$21.get(e);
	if (!i) return;
	let a = i.get(t);
	if (!a) return;
	let o = /* @__PURE__ */ new Set();
	a.forEach((e) => {
		e !== r$16 && o.add(e);
	}), o.forEach(j$2);
}
function N$2(e) {
	a$22 && r$16 && (e.has(r$16) || (e.add(r$16), r$16.deps.push(e)));
}
function P$3(e) {
	new Set(e).forEach(j$2);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/reactive/mutation.mjs
var e$24 = /* @__PURE__ */ new Set();
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/reactive/patchState.mjs
var t$20 = /* @__PURE__ */ new WeakMap();
var n$20 = /* @__PURE__ */ new WeakMap();
var r$15 = /* @__PURE__ */ new WeakMap();
var i$22 = /* @__PURE__ */ new WeakMap();
var a$21 = /* @__PURE__ */ new WeakSet();
var o$24 = /* @__PURE__ */ new WeakMap();
var s$22 = /* @__PURE__ */ new WeakMap();
function c$21(e) {
	let t = s$22.get(e);
	return t || (t = /* @__PURE__ */ new Set(), s$22.set(e, t)), t;
}
function l$19(e, t) {
	c$21(e).add(t);
}
function u$21(e) {
	n$20.set(e, (n$20.get(e) ?? 0) + 1);
}
function d$16(e) {
	return n$20.get(e) ?? 0;
}
function f$17(e, n) {
	let r = t$20.get(n) ?? n, i = t$20.get(e);
	i && i !== e && i !== n || t$20.set(e, r);
}
function p$18(e) {
	let t = /* @__PURE__ */ new Set(), n = [e];
	for (let e = 0; e < 2e3 && n.length; e++) {
		let e = n.pop(), r = i$22.get(e);
		if (r) for (let e of r.keys()) t.has(e) || (t.add(e), u$21(e), n.push(e));
	}
}
function m$16(e) {
	let t = i$22.get(e);
	if (!t) {
		a$21.delete(e), r$15.delete(e);
		return;
	}
	let n, o, s = 0;
	for (let [e, r] of t) {
		for (let t of r) {
			if (s += 1, s > 1) break;
			n = e, o = t;
		}
		if (s > 1) break;
	}
	s === 1 && n && o ? (a$21.delete(e), r$15.set(e, {
		parent: n,
		key: o
	})) : (a$21.add(e), r$15.delete(e));
}
function h$12(n, o, s) {
	if (typeof s != `string`) {
		a$21.add(n), r$15.delete(n);
		return;
	}
	if (e$24.size) {
		let e = t$20.get(o) ?? o;
		l$19(e, o), l$19(e, n);
	}
	let c = i$22.get(n);
	c || (c = /* @__PURE__ */ new Map(), i$22.set(n, c));
	let u = c.get(o);
	u || (u = /* @__PURE__ */ new Set(), c.set(o, u)), u.add(s), m$16(n);
}
function g$12(e, t, n) {
	let r = i$22.get(e);
	if (!r) return;
	let a = r.get(t);
	a && (a.delete(n), a.size || r.delete(t), r.size || i$22.delete(e), m$16(e));
}
function _$10(e, t) {
	if (t === e) return [];
	if (a$21.has(t)) return;
	let n = [], i = t;
	for (let t = 0; t < 2e3; t++) {
		if (i === e) return n.reverse();
		if (a$21.has(i)) return;
		let t = r$15.get(i);
		if (!t || typeof t.key != `string`) return;
		n.push(t.key), i = t.parent;
	}
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/reactive/shared.mjs
function e$23(e) {
	return typeof e == `object` && !!e;
}
function t$19(e, t) {
	return Object.prototype.hasOwnProperty.call(e, t);
}
function n$19(e) {
	return Object.prototype.toString.call(e).slice(8, -1);
}
function r$14(e) {
	switch (e) {
		case `Object`:
		case `Array`: return 1;
		default: return 0;
	}
}
function i$21(e) {
	return e.__r_skip ? 0 : r$14(n$19(e));
}
var a$20 = Symbol(`wevu.version`);
function o$23(e) {
	if (!e) return !1;
	let t = e.charCodeAt(0);
	if (t < 48 || t > 57) return !1;
	let n = Number(e);
	return Number.isInteger(n) && n >= 0 && String(n) === e;
}
function s$21(e) {
	return e?.__r_raw ?? e;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/reactive/state.mjs
var e$22 = /* @__PURE__ */ new WeakMap();
var t$18 = /* @__PURE__ */ new WeakMap();
var n$18 = /* @__PURE__ */ new WeakMap();
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/reactive/patch.mjs
function g$11(t) {
	A$3(s$21(t), a$20);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/reactive/shallow.mjs
var d$15 = {
	get(t, n, r) {
		if (n === `__r_isReactive`) return !0;
		if (n === `__r_raw`) return t;
		let i = Reflect.get(t, n, r);
		return A$3(t, n), i;
	},
	set(e, r, a, o) {
		let s = Reflect.get(e, r, o), c = Reflect.set(e, r, a, o);
		return Object.is(s, a) || (M$2(e, r), M$2(e, a$20), u$21(e)), c;
	},
	deleteProperty(e, r) {
		let a = t$19(e, r), s = Reflect.deleteProperty(e, r);
		return a && s && (M$2(e, r), M$2(e, a$20), u$21(e)), s;
	},
	ownKeys(t) {
		return A$3(t, Symbol.iterator), A$3(t, a$20), Reflect.ownKeys(t);
	}
};
function f$16(e) {
	if (!e$23(e) || e.__r_isReactive) return e;
	let t = n$18.get(e);
	if (t) return t;
	if (i$21(e) === 0) return e;
	let n = new Proxy(e, d$15);
	return n$18.set(e, n), t$18.set(n, e), n$20.has(e) || n$20.set(e, 0), n;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/reactive.mjs
function j$1(e) {
	return d$16(s$21(e));
}
function M$1(e, t, n) {
	if (!e$24.size || typeof t != `string` || t.startsWith(`__r_`)) return;
	let r = t$20.get(e) ?? e, a = Array.isArray(e) && (t === `length` || o$23(t)) ? `array` : `property`, o = _$10(r, e);
	if (!o) {
		let o = /* @__PURE__ */ new Set(), s = i$22.get(e);
		if (s) for (let [e, t] of s) {
			let n = o$24.get(e), i = n ? n.split(`.`, 1)[0] : void 0, a = i ? void 0 : _$10(r, e)?.[0];
			for (let e of t) typeof e == `string` && o.add(i ?? a ?? e);
		}
		else o.add(t);
		for (let e of e$24) e({
			root: r,
			kind: a,
			op: n,
			path: void 0,
			fallbackTopKeys: o.size ? [...o] : void 0
		});
		return;
	}
	let s = o.findIndex((e) => o$23(e));
	if (s !== -1) {
		let e = o.slice(0, s).join(`.`) || void 0;
		for (let t of e$24) t({
			root: r,
			kind: `array`,
			op: n,
			path: e
		});
		return;
	}
	let c = o.length ? o.join(`.`) : ``, l = a === `array` ? c || void 0 : c ? `${c}.${t}` : t;
	for (let e of e$24) e({
		root: r,
		kind: a,
		op: n,
		path: l
	});
}
var N$1 = {
	get(e, n, r) {
		if (n === `__r_isReactive`) return !0;
		if (n === `__r_raw`) return e;
		let a = Reflect.get(e, n, r);
		if (A$3(e, n), e$23(a)) {
			if (a.__r_skip) return a;
			let t = a?.__r_raw ?? a;
			f$17(t, e), h$12(t, e, n);
			let r = o$24.get(e);
			if (e$24.size && typeof n == `string` && r != null && !a$21.has(t)) {
				let e = r ? `${r}.${n}` : n;
				o$24.set(t, e);
			}
			return P$2(a);
		}
		return a;
	},
	set(t, r, a, l) {
		let d = t$19(t, r), m = Array.isArray(t), _ = m ? t.length : 0, y = Reflect.get(t, r, l), w = e$23(y) ? s$21(y) : y, T = e$23(a) ? s$21(a) : a;
		if (Object.is(w, T)) return !0;
		let E = Reflect.set(t, r, a, l);
		if (E) {
			let a = e$23(w) ? w : void 0;
			if (a && g$12(a, t, r), e$23(T) && !T.__r_skip) {
				let e = T;
				f$17(e, t), h$12(e, t, r);
				let n = o$24.get(t);
				if (e$24.size && typeof r == `string` && n != null && !a$21.has(e)) {
					let t = n ? `${n}.${r}` : r;
					o$24.set(e, t);
				}
			}
			_$11(() => {
				M$2(t, r), m && typeof r == `string` && o$23(r) && Number(r) >= _ && M$2(t, `length`), M$2(t, a$20), u$21(t), p$18(t);
				let e = t$20.get(t);
				e && e !== t && (M$2(e, a$20), u$21(e)), d || M$2(t, Symbol.iterator);
			}), M$1(t, r, `set`);
		}
		return E;
	},
	deleteProperty(t, r) {
		let i = t$19(t, r), a = i ? t[r] : void 0, o = Reflect.deleteProperty(t, r);
		if (i && o) {
			let i = e$23(a) ? a?.__r_raw ?? a : void 0;
			i && g$12(i, t, r), _$11(() => {
				M$2(t, r), M$2(t, a$20), u$21(t), p$18(t);
				let e = t$20.get(t);
				e && e !== t && (M$2(e, a$20), u$21(e)), M$2(t, Symbol.iterator);
			}), M$1(t, r, `delete`);
		}
		return o;
	},
	ownKeys(e) {
		return A$3(e, Symbol.iterator), A$3(e, a$20), Reflect.ownKeys(e);
	}
};
function P$2(e) {
	if (!e$23(e) || e.__r_isReactive) return e;
	let t = e$22.get(e);
	if (t) return t;
	if (i$21(e) === 0) return e;
	let n = new Proxy(e, N$1);
	return e$22.set(e, n), t$18.set(n, e), n$20.has(e) || n$20.set(e, 0), t$20.has(e) || t$20.set(e, e), n;
}
function F$1(e) {
	return !!(e && e.__r_isReactive);
}
function I$1(e) {
	return e$23(e) ? P$2(e) : e;
}
function L$1(e) {
	return e$23(e) && Object.defineProperty(e, "__r_skip", {
		value: !0,
		configurable: !0,
		enumerable: !1,
		writable: !0
	}), e;
}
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
({ ...DEFAULT_RUNTIME_CAPABILITIES });
({ ...DEFAULT_RUNTIME_CAPABILITIES });
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/platform/globals.mjs
function e$21() {
	return typeof globalThis > `u` ? void 0 : globalThis;
}
function t$17() {
	return e$21()?.wx ?? (typeof wx > `u` ? void 0 : wx);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/platform/current.mjs
var f$15 = t$17;
var m$15 = () => DEFAULT_RUNTIME_CAPABILITIES;
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/platform.mjs
function o$22(e) {
	return m$15()[e] === !0;
}
function s$20() {
	if (!o$22(`globalPageStack`)) return [];
	let e = e$21(), n = f$15(), r = n?.getCurrentPages ?? e?.getCurrentPages ?? (typeof getCurrentPages < `u` ? getCurrentPages : void 0);
	if (typeof r != `function`) return [];
	try {
		let e = r.call(n);
		return Array.isArray(e) ? e : [];
	} catch {
		return [];
	}
}
function l$18() {
	return f$15() ?? e$21();
}
function u$20() {
	return l$18()?.console?.warn;
}
function p$17() {
	return f$15() ?? e$21();
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/hooks/base.mjs
var o$21 = (() => {
	let e = typeof globalThis < `u` ? globalThis : l$18();
	return e ? e["__wevuCurrentSetupState__"] ?? (e["__wevuCurrentSetupState__"] = {}) : {};
})();
function s$19() {
	return o$21.instance;
}
function c$20(e) {
	o$21.instance = e;
}
function l$17() {
	return o$21.context;
}
function u$19(e) {
	o$21.context = e;
}
function v$7(e, t, n = []) {
	let i = e[WEVU_HOOKS_KEY];
	if (!i) return;
	let a = i[t];
	if (!a) return;
	let o = e.__wevu?.proxy ?? e;
	if (Array.isArray(a)) for (let e of a) try {
		e.apply(o, n);
	} catch {}
	else if (typeof a == `function`) try {
		a.apply(o, n);
	} catch {}
}
function y$7(e, t, n = []) {
	let i = e[WEVU_HOOKS_KEY];
	if (!i) return;
	let a = i[t];
	if (!a) return;
	let o = e.__wevu?.proxy ?? e;
	if (typeof a == `function`) try {
		return a.apply(o, n);
	} catch {
		return;
	}
	if (Array.isArray(a)) {
		let e;
		for (let t of a) try {
			e = t.apply(o, n);
		} catch {}
		return e;
	}
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/watch/types.mjs
var e$20 = `version`;
function n$17() {
	return e$20;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/ref.mjs
var a$19 = `__v_isRef`;
function o$20(e) {
	try {
		Object.defineProperty(e, a$19, {
			value: !0,
			configurable: !0
		});
	} catch {
		e[a$19] = !0;
	}
	return e;
}
function s$18(e) {
	return !!(e && typeof e == `object` && e.__v_isRef === !0);
}
var c$19 = class {
	constructor(e) {
		t$21(this, `_value`, void 0), t$21(this, `_rawValue`, void 0), t$21(this, `dep`, void 0), o$20(this), this._rawValue = e, this._value = I$1(e);
	}
	get value() {
		return this.dep || (this.dep = /* @__PURE__ */ new Set()), N$2(this.dep), this._value;
	}
	set value(e) {
		Object.is(e, this._rawValue) || (this._rawValue = e, this._value = I$1(e), this.dep && P$3(this.dep));
	}
};
function l$16(e) {
	return s$18(e) ? e : L$1(new c$19(e));
}
function u$18(e) {
	return s$18(e) ? e.value : e;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/shallowRef.mjs
var r$13 = `__v_isShallow`;
function o$19(e) {
	return s$18(e) && e[r$13] === !0;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/traverse.mjs
function i$20(a, o = 1 / 0, s = /* @__PURE__ */ new Map()) {
	if (o <= 0 || !e$23(a)) return a;
	if (s$18(a)) return i$20(a.value, o - 1, s), a;
	if (a.__r_skip) return a;
	let c = s.get(a);
	if (c !== void 0 && c >= o) return a;
	s.set(a, o);
	let l = o - 1;
	if (Array.isArray(a) || a instanceof Map || a instanceof Set) return a.forEach((e) => i$20(e, l, s)), a;
	let u = F$1(a) && o !== 1 / 0 ? s$21(a) : a;
	for (let e in u) i$20(a[e], l, s);
	return a;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/watch/helpers.mjs
function c$18(e) {
	if (typeof e == `function`) return e();
	if (s$18(e)) return e.value;
	if (F$1(e)) return e;
	throw Error(`无效的 watch 源`);
}
function l$15(e) {
	let t = Array.isArray(e), n = !t && F$1(e), o = t ? e.some((e) => F$1(e)) : n, s = t ? e.some((e) => o$19(e)) : o$19(e), l;
	if (t) {
		let t = e;
		l = () => t.map((e) => c$18(e));
	} else if (typeof e == `function`) l = e;
	else if (s$18(e)) l = () => e.value;
	else if (n) l = () => e;
	else throw Error(`无效的 watch 源`);
	return {
		getter: l,
		hasReactiveSource: o,
		hasShallowSource: s,
		isMultiSource: t,
		isReactiveSource: n
	};
}
function u$17(e, t, i, a, c) {
	let l = i ? t.some((e) => F$1(e)) : a, u = c ?? l;
	if (u !== !0 && typeof u != `number`) return e;
	let d = typeof u == `number` ? u : u ? 1 / 0 : 0;
	return () => {
		let t = e(), a = n$17();
		return i && Array.isArray(t) ? t.map((e) => a === `version` && F$1(e) ? (g$11(e), e) : i$20(e, d)) : a === `version` && F$1(t) ? (g$11(t), t) : i$20(t, d);
	};
}
function d$14(n, r, i, a) {
	a ? a(n, i) : r === `sync` ? n() : r === `post` ? u$23(() => l$21(n)) : i ? n() : l$21(n);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/watch.mjs
function u$16(a, o, u = {}) {
	let d = s$19(), f = l$15(a), p = u$17(f.getter, a, f.isMultiSource, f.isReactiveSource, u.deep), m = u.deep === !0 || typeof u.deep == `number` || u.deep === void 0 && f.hasReactiveSource || f.hasShallowSource, h, g = (e) => {
		h = e;
	}, _ = f.isMultiSource ? [] : void 0, v, y = !1, b = 0, x = b, S, C = u.once ? (e, t, n) => {
		o(e, t, n), S();
	} : o, w = u.flush ?? `pre`, T = (e, t) => !f.isMultiSource || !Array.isArray(e) || !Array.isArray(t) ? !Object.is(e, t) : e.length !== t.length || e.some((e, n) => !Object.is(e, t[n])), E = (n, r = !1) => {
		if (!v.active || y || n !== b) return;
		let i = v();
		if (!r && !m && !T(i, _)) return;
		h?.();
		let a = s$19();
		c$20(d);
		try {
			C(i, _, g);
		} finally {
			c$20(a);
		}
		_ = i;
	}, D = () => E(x), O = (e) => {
		x = b, d$14(D, w, e, u.scheduler);
	};
	v = O$2(() => p(), {
		scheduler: () => {
			y || O(!1);
		},
		lazy: !0
	});
	let k = () => {
		h?.(), h = void 0, y$8(v);
	};
	return S = k, S.stop = k, S.pause = () => {
		y || (y = !0, b += 1);
	}, S.resume = () => {
		y && v.active && (y = !1, _ = v());
	}, u.immediate ? E(b, !0) : _ = v(), C$6(S), S;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/utils.mjs
function e$19(e) {
	return e ? e.charAt(0).toUpperCase() + e.slice(1) : ``;
}
var t$16 = /\B([A-Z])/g;
function n$16(e) {
	return e && e.replace(t$16, `-$1`).toLowerCase();
}
function r$12(e) {
	return e ? e.split(`.`).map((e) => e.trim()).filter(Boolean) : [];
}
function i$19(e, t) {
	return Object.prototype.hasOwnProperty.call(e, t);
}
function a$18(e) {
	return e == null || typeof e != `object` && typeof e != `function` ? !1 : `then` in e && typeof e.then == `function`;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/internal.mjs
function e$18(e, t, n) {
	let r = e[t];
	if (!r) throw Error(`计算属性 "${t}" 是只读的`);
	r(n);
}
function t$15(e) {
	if (e == null) return e;
	if (typeof e == `object`) {
		if (`detail` in e && e.detail && `value` in e.detail) return e.detail.value;
		if (`target` in e && e.target && `value` in e.target) return e.target.value;
	}
	return e;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/bindModel.mjs
function a$17(e, t, n) {
	let r = e;
	for (let e = 0; e < t.length - 1; e++) {
		let n = t[e];
		(r[n] == null || typeof r[n] != `object`) && (r[n] = {}), r = r[n];
	}
	r[t[t.length - 1]] = n;
}
function o$18(t, n, r, o, s, c) {
	if (!s.length) return;
	let [l, ...u] = s;
	if (!u.length) {
		if (r[l]) e$18(o, l, c);
		else {
			let r = n && Object.prototype.hasOwnProperty.call(n, l) ? n : t, i = r[l];
			s$18(i) ? i.value = c : r[l] = c;
		}
		return;
	}
	if (r[l]) {
		e$18(o, l, c);
		return;
	}
	let d = n && Object.prototype.hasOwnProperty.call(n, l) ? n : t;
	(d[l] == null || typeof d[l] != `object`) && (d[l] = {}), a$17(d[l], u, c);
}
function s$17(e, t) {
	return t.reduce((e, t) => e == null ? e : e[t], e);
}
function c$17(e) {
	return t$15(e);
}
function l$14(e, r, i, a, l) {
	return (u, d) => {
		let f = r$12(u);
		if (!f.length) throw Error(`bindModel 需要非空路径`);
		let p = () => s$17(e, f), m = (e) => {
			o$18(r, l, i, a, f, e);
		}, h = {
			event: `input`,
			valueProp: `value`,
			parser: c$17,
			formatter: (e) => e,
			...d
		};
		return {
			get value() {
				return p();
			},
			set value(e) {
				m(e);
			},
			update(e) {
				m(e);
			},
			model(e) {
				let n = {
					...h,
					...e
				}, r = `on${e$19(n.event)}`, i = (e) => {
					let t = n.parser(e);
					m(t);
				};
				return {
					[n.valueProp]: n.formatter(p()),
					[r]: i
				};
			}
		};
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/capabilities.mjs
var e$17 = `__wevuScopedSlotMountState`;
function t$14(t) {
	return t[e$17];
}
var n$15 = {};
var r$11 = n$15;
function i$18(e, t) {
	n$15[e] !== t && (n$15[e] = t);
}
function a$16(e, t) {
	let r = n$15[e];
	if (!r) throw Error(`[wevu] runtime capability "${e}" is required by ${t}; install it before registration`);
	return r;
}
function o$17(e) {
	return e === !0 ? !0 : !e || typeof e != `object` || Array.isArray(e) ? !1 : e.enabled !== !1;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/setupTracking.mjs
function i$17(e) {
	if (Object.prototype.toString.call(e) !== `[object Object]`) return !1;
	let t = Object.getPrototypeOf(e);
	return t === null || t === Object.prototype;
}
function a$15(e) {
	return Array.isArray(e) || i$17(e);
}
function o$16(e) {
	if (Array.isArray(e)) return e;
	let t = [];
	for (let n of Object.keys(e)) {
		let r = Object.getOwnPropertyDescriptor(e, n);
		r && typeof r.get != `function` && t.push(r.value);
	}
	return t;
}
function s$16(t, n = /* @__PURE__ */ new WeakSet()) {
	return s$18(t) || F$1(t) ? !0 : !t || typeof t != `object` || n.has(t) || (n.add(t), !a$15(t)) ? !1 : o$16(t).some((e) => s$16(e, n));
}
function c$16(i, s = /* @__PURE__ */ new WeakSet()) {
	if (s$18(i)) {
		let t = i.value;
		F$1(t) && g$11(t), c$16(t, s);
	} else F$1(i) ? (g$11(i), c$16(s$21(i), s)) : i && typeof i == `object` && !s.has(i) && a$15(i) && (s.add(i), o$16(i).forEach((e) => c$16(e, s)));
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/emit.mjs
function n$14(t) {
	return !t || typeof t != `object` || Array.isArray(t) ? !1 : i$19(t, `bubbles`) || i$19(t, `composed`) || i$19(t, `capturePhase`);
}
function r$10(e) {
	return e.includes(`:`) ? e.replace(/:/g, `-`).toLowerCase() : n$16(e);
}
function i$16(e) {
	if (e.length === 0) return {
		detail: void 0,
		options: void 0
	};
	if (e.length === 1) return {
		detail: e[0],
		options: void 0
	};
	let t = e[e.length - 1];
	if (n$14(t)) {
		let n = e.slice(0, -1);
		return {
			detail: n.length <= 1 ? n[0] : n,
			options: t
		};
	}
	return {
		detail: e,
		options: void 0
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/nativeBridge.mjs
var e$16 = `__wevu_native_bridge__`;
function t$13(t) {
	try {
		Object.defineProperty(t, e$16, {
			value: !0,
			configurable: !1,
			enumerable: !1,
			writable: !1
		});
	} catch {
		t[e$16] = !0;
	}
}
function n$13(t) {
	return typeof t == `function` && !!t[e$16];
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app/computed.mjs
function i$15(i) {
	let a = Object.create(null), o = Object.create(null), s = /* @__PURE__ */ new Set();
	return {
		computedRefs: a,
		computedSetters: o,
		dirtyComputedKeys: s,
		createTrackedComputed: (a, o, c) => {
			let l, u = !0, d, f = {
				get value() {
					return u && (l = d(), u = !1), A$3(f, `value`), l;
				},
				set value(e) {
					if (!c) throw Error(`计算属性是只读的`);
					c(e);
				}
			};
			return o$20(f), d = k$3(o, {
				lazy: !0,
				scheduler: () => {
					u || (u = !0, i.setDataStrategy === `patch` && i.includeComputed && s.add(a), M$2(f, `value`));
				}
			}), f;
		},
		computedProxy: new Proxy({}, {
			get(e, t) {
				if (typeof t == `string` && a[t]) return a[t].value;
			},
			has(e, t) {
				return typeof t == `string` && !!a[t];
			},
			ownKeys() {
				return Object.keys(a);
			},
			getOwnPropertyDescriptor(e, t) {
				if (typeof t == `string` && a[t]) return {
					configurable: !0,
					enumerable: !0,
					value: a[t].value
				};
			}
		})
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app/context.mjs
function b$6(b) {
	let { state: x, setupState: S, computedDefs: C, methodDefs: w, appConfig: T, includeComputed: E, setDataStrategy: D } = b, O = {}, { computedRefs: k, computedSetters: A, dirtyComputedKeys: j, createTrackedComputed: M, computedProxy: N } = i$15({
		includeComputed: E,
		setDataStrategy: D
	}), P = l$16(0), F = Object.create(null), I = (e, t) => {
		let n = s$21(e), i = n[WEVU_RUNTIME_KEY], a = i?.proxy, o = (e, t) => {
			return n$13(e[t]);
		}, s = (n) => !(!n || typeof n != `object` || n === e || n === t || n === a || o(n, `triggerEvent`) || o(n, `createSelectorQuery`) || o(n, `createIntersectionObserver`) || o(n, `setData`)), l = n[WEVU_NATIVE_INSTANCE_KEY];
		if (s(l)) return l;
		let u = i?.instance;
		if (s(u)) return u;
	}, L = (e) => {
		if (i$19(O, e)) return;
		let t = (...t) => {
			let n = I(x, x);
			if (!n) return;
			let r = Reflect.get(n, e);
			if (typeof r == `function`) return r.apply(n, t);
		};
		t$13(t), O[e] = t;
	}, R = (e, t) => {
		let n = /* @__PURE__ */ new Set(), r = e;
		for (; r && !n.has(r);) {
			n.add(r);
			let e = r[WEVU_RUNTIME_APP_KEY]?.config?.globalProperties;
			if (e && i$19(e, t)) return {
				found: !0,
				value: e[t]
			};
			r = r[WEVU_PARENT_INSTANCE_KEY];
		}
		let a = typeof globalThis < `u` ? globalThis.getApp : void 0;
		if (typeof a == `function`) try {
			let e = a()?.[WEVU_RUNTIME_APP_KEY]?.config?.globalProperties;
			if (e && i$19(e, t)) return {
				found: !0,
				value: e[t]
			};
		} catch {}
		return {
			found: !1,
			value: void 0
		};
	}, z = (e) => {
		let t = e && Reflect.get(e, `selectOwnerComponent`);
		if (typeof t == `function`) try {
			let n = t.call(e);
			if (!n || typeof n != `object`) return;
			let r = Reflect.get(n, WEVU_RESOLVE_PUBLIC_INSTANCE_METHOD);
			if (typeof r == `function`) {
				let e = r.call(n);
				if (e) return e;
			}
			return n["__wevuRuntime"]?.proxy ?? n.__wevu?.proxy ?? n;
		} catch {
			return;
		}
	}, B = new Proxy(x, {
		get(n, r, i) {
			if (typeof r == `string`) {
				if (P.value, i$19(S, r)) return Reflect.get(S, r, i);
				if (r === `props`) {
					let e = n[WEVU_PROPS_KEY];
					if (e && typeof e == `object`) return e;
				}
				if (r === `$props`) {
					let e = n[WEVU_PROPS_KEY];
					if (e && typeof e == `object`) return e;
				}
				let o = n[WEVU_PROPS_KEY];
				if (o && typeof o == `object` && i$19(o, r)) return Reflect.get(o, r);
				if (r === `data` || r === `$state`) return x;
				if (r === `$computed`) return N;
				if (r === `$emit`) return (e, ...t) => {
					let r = I(n, i), a = r && Reflect.get(r, `triggerEvent`);
					if (typeof a != `function`) return;
					let { detail: o, options: s } = i$16(t);
					return a.call(r, r$10(e), o, s);
				};
				if (r === `$nextTick`) return async (e) => {
					await u$23();
					let r = I(n, i), a = r && Reflect.get(r, "__wevuHostCommitPromise");
					if (a && (typeof a == `object` || typeof a == `function`) && `then` in a && typeof a.then == `function` && await a, e) return e.call(B);
				};
				if (r === `$set`) return (e, t, n) => (Reflect.set(e, t, n), n);
				if (r === `$delete`) return (e, t) => Reflect.deleteProperty(e, t);
				if (r === `$slots`) return s$21(n).$slots ?? Object.freeze(Object.create(null));
				if (r === `$refs`) return s$21(n).$refs ?? Object.create(null);
				if (r === `$parent`) return z(I(n, i));
				if (r === `$options`) {
					let t = I(n, i);
					return { name: t?.["__wevuComponentName"] ?? t?.name ?? t?.is };
				}
				if (i$19(F, r)) return Reflect.get(F, r);
				if (i$19(O, r)) return O[r];
				if (k[r]) return k[r].value;
				if (i$19(T.globalProperties, r)) return T.globalProperties[r];
				let s = R(I(n, i), r);
				if (s.found) return s.value;
			}
			if (!Reflect.has(n, r)) {
				let e = I(n, i);
				if (e && Reflect.has(e, r)) {
					let t = Reflect.get(e, r);
					return typeof t == `function` ? t.bind(e) : t;
				}
			}
			let o = Reflect.get(n, r, i);
			return typeof r == `string` && i$19(S, r) ? Reflect.get(S, r, i) : o;
		},
		set(e, t, n, r) {
			if (typeof t == `string` && k[t]) return e$18(A, t, n), !0;
			if (i$19(S, t)) {
				let e = Reflect.get(S, t, r);
				return s$18(e) && !s$18(n) ? (e.value = n, !0) : Reflect.set(S, t, n, r);
			}
			if (i$19(F, t)) return Reflect.set(F, t, n);
			if (Reflect.has(e, t)) {
				let i = Reflect.get(e, t, r);
				return s$18(i) && !s$18(n) ? (i.value = n, !0) : i$19(e["__wevuProps"] ?? {}, t) ? Reflect.set(S, t, n, r) : Reflect.set(e, t, n, r);
			}
			return Reflect.set(F, t, n);
		},
		has(e, t) {
			if (t === `data` || t === `$emit` || t === `$nextTick` || t === `$set` || t === `$delete` || t === `$slots` || t === `$refs` || t === `$parent` || t === `$options` || typeof t == `string` && (i$19(S, t) || k[t] || i$19(O, t)) || i$19(F, t)) return !0;
			let n = I(e, e);
			return typeof t == `string` && R(n, t).found || n && Reflect.has(n, t) ? !0 : Reflect.has(e, t);
		},
		ownKeys(e) {
			let t = /* @__PURE__ */ new Set();
			return Reflect.ownKeys(e).forEach((e) => {
				t.add(e);
			}), Reflect.ownKeys(S).forEach((e) => {
				t.add(e);
			}), Reflect.ownKeys(F).forEach((e) => t.add(e)), Object.keys(O).forEach((e) => t.add(e)), Object.keys(k).forEach((e) => t.add(e)), [...t];
		},
		getOwnPropertyDescriptor(e, t) {
			if (typeof t == `string` && i$19(S, t)) return Object.getOwnPropertyDescriptor(S, t);
			if (i$19(F, t)) return Object.getOwnPropertyDescriptor(F, t);
			if (Reflect.has(e, t)) return Object.getOwnPropertyDescriptor(e, t);
			if (typeof t == `string`) {
				if (t === `data`) return {
					configurable: !0,
					enumerable: !1,
					get() {
						return x;
					}
				};
				if (k[t]) return {
					configurable: !0,
					enumerable: !0,
					get() {
						return k[t].value;
					},
					set(e) {
						e$18(A, t, e);
					}
				};
				if (i$19(O, t)) return {
					configurable: !0,
					enumerable: !1,
					value: O[t]
				};
			}
		}
	});
	return Object.keys(w).forEach((e) => {
		let t = w[e];
		typeof t == `function` ? O[e] = (...e) => t.apply(B, e) : e === "__weapp_vite_inline_map" && t && typeof t == `object` && (O[e] = t);
	}), L(`triggerEvent`), L(`createSelectorQuery`), L(`createIntersectionObserver`), L(`setData`), Object.keys(C).forEach((e) => {
		let t = C[e];
		if (typeof t == `function`) k[e] = M(e, () => t.call(B));
		else {
			let n = t.get?.bind(B);
			if (!n) throw Error(`计算属性 "${e}" 需要提供 getter`);
			let r = t.set?.bind(B);
			r ? (A[e] = r, k[e] = M(e, n, r)) : k[e] = M(e, n);
		}
	}), {
		boundMethods: O,
		computedRefs: k,
		computedSetters: A,
		dirtyComputedKeys: j,
		computedProxy: N,
		publicInstance: B,
		touchSetupMethodsVersion() {
			P.value += 1;
		}
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app/diagnostics.mjs
function e$15(e) {
	return e !== `patch` && e !== `diff`;
}
function t$12(t) {
	if (t !== `off`) return (n) => {
		if (t === `fallback` && !e$15(n.reason)) return;
		let r = n.phase ? n.phase.dispatch?.payloadBytes : typeof n.bytes == `number` ? n.bytes : n.estimatedBytes, i = typeof r == `number` ? `${r}B` : `unknown`, a = [
			`mode=${n.mode}`,
			`reason=${n.reason}`,
			`pending=${n.pendingPatchKeys}`,
			`keys=${n.payloadKeys}`,
			`bytes=${i}`
		];
		if (typeof n.revision == `number` && a.push(`revision=${n.revision}`), typeof n.committedRevision == `number` && a.push(`committedRevision=${n.committedRevision}`), n.phase) {
			let e = n.phase;
			a.push(`phase=${e.name}`, `observer=${e.observerId}`, `result=${e.result}`, `completion=${e.completion}`, `dispatch=${e.dispatch?.id ?? `unknown`}`, `prepareMs=${e.prepareDurationMs ?? `unknown`}`, `dispatchMs=${e.dispatch?.durationMs ?? `unknown`}`, `commitMs=${e.commitDurationMs ?? `unknown`}`, `visibleAt=unknown`);
		}
		if (typeof n.mergedSiblingParents == `number` && a.push(`mergedParents=${n.mergedSiblingParents}`), typeof n.computedDirtyKeys == `number` && a.push(`computedDirty=${n.computedDirtyKeys}`), typeof n.flushCount == `number` && a.push(`flushes=${n.flushCount}`), typeof n.windowMs == `number` && a.push(`window=${n.windowMs}ms`), n.targetLabel && a.push(`target=${n.targetLabel}`), n.bindings?.length) {
			let e = n.bindings.map((e) => {
				let t = e.sourceLocation?.start;
				return t ? `${e.id}@${e.sourceFile}:${t.line}:${t.column}` : `${e.id}@${e.sourceFile}`;
			});
			a.push(`bindings=${e.join(`,`)}`);
		}
		n.message && a.push(`message=${n.message}`);
		let o = `[wevu:setData] ${a.join(` `)}`;
		e$15(n.reason) ? console.warn(o) : console.info(o);
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/bindingManifest.mjs
var e$14 = {
	"exact-path": !0,
	"snapshot-fallback": !0,
	"top-level": !0
};
function t$11(e) {
	return Array.isArray(e) && e.every((e) => typeof e == `string`);
}
function n$12(e) {
	return typeof e == `number` && Number.isFinite(e) && Number.isInteger(e);
}
function r$9(e) {
	if (!e || typeof e != `object`) return !1;
	let t = e;
	return n$12(t.offset) && t.offset >= 0 && n$12(t.line) && t.line >= 1 && n$12(t.column) && t.column >= 1;
}
function i$14(e) {
	if (!e || typeof e != `object`) return !1;
	let t = e, n = t.start, i = t.end;
	return r$9(n) && r$9(i) && i.offset >= n.offset;
}
function a$14(e) {
	return Object.values(e).every((e) => e === !0);
}
function o$15(n) {
	if (!n || typeof n != `object`) return !1;
	let r = n;
	return typeof r.id == `string` && r.id.length > 0 && typeof r.outputPath == `string` && r.outputPath.length > 0 && (r.sourceFile === void 0 || typeof r.sourceFile == `string` && r.sourceFile.length > 0) && (r.updateMode === void 0 || typeof r.updateMode == `string` && e$14[r.updateMode] === !0) && (r.sourceRoots === void 0 || t$11(r.sourceRoots)) && (r.sourceLocation === void 0 || i$14(r.sourceLocation));
}
function s$15(e) {
	if (!e || typeof e != `object`) return;
	let t = e;
	if (t.version === 1 && typeof t.sourceFile == `string` && Array.isArray(t.bindings) && t.bindings.every(o$15) && (t.features === void 0 || t.features && typeof t.features == `object` && !Array.isArray(t.features) && a$14(t.features))) return t;
}
function c$15(e, t) {
	return e?.bindings.some((e) => e.outputPath === t) ?? !1;
}
function l$13(e) {
	return e.replace(/\[(?:'([^']+)'|"([^"]+)"|([^\]]+))\]/g, (e, t, n, r) => `.${t ?? n ?? r}`).replace(/^\./, ``);
}
function u$15(e) {
	return l$13(e).split(`.`, 1)[0] ?? ``;
}
function d$13(e, t) {
	let n = l$13(e), r = l$13(t);
	return n === r || n.startsWith(`${r}.`) || r.startsWith(`${n}.`);
}
function f$14(e) {
	return e.updateMode ?? `exact-path`;
}
function p$16(e, t) {
	if (!t) return !1;
	let n = f$14(e);
	if (n === `snapshot-fallback` && e.outputPath === `*`) return !0;
	if (n === `exact-path`) return d$13(e.outputPath, t);
	let r = u$15(t);
	return u$15(e.outputPath) === r || n === `snapshot-fallback` && (e.sourceRoots ?? []).some((e) => u$15(e) === r);
}
function m$14(e, t, n = !1) {
	let r = [...t], i = /* @__PURE__ */ new Set(), a = [];
	for (let t of e.bindings) {
		if (i.has(t.id)) continue;
		let o = f$14(t);
		if (!(r.length > 0 ? r.some((e) => p$16(t, e)) : n && o === `snapshot-fallback`)) continue;
		i.add(t.id);
		let s = {
			id: t.id,
			outputPath: t.outputPath,
			updateMode: o,
			sourceFile: t.sourceFile ?? e.sourceFile
		};
		t.sourceLocation && (s.sourceLocation = t.sourceLocation), a.push(s);
	}
	return a;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/noSetData.mjs
var e$13 = Symbol(`wevu.noSetData`);
function t$10(t) {
	return Object.defineProperty(t, e$13, {
		value: !0,
		configurable: !0,
		enumerable: !1,
		writable: !1
	}), t;
}
function n$11(t) {
	return typeof t == `object` && !!t && t[e$13] === !0;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/diff.mjs
function s$14(e) {
	if (Object.prototype.toString.call(e) !== `[object Object]`) return !1;
	let t = Object.getPrototypeOf(e);
	return t === null || t === Object.prototype;
}
function c$14(e, t) {
	if (!e || !t) return !1;
	let n = t;
	for (; n;) {
		if (e.has(n)) return !0;
		let t = n.lastIndexOf(`.`);
		if (t < 0) return !1;
		n = n.slice(0, t);
	}
	return !1;
}
function l$12(i, s, u, d, f, p, m, h, g, _) {
	let v = u$18(i);
	if (typeof v == `bigint`) {
		let e = Number(v);
		return Number.isSafeInteger(e) ? e : v.toString();
	}
	if (typeof v == `symbol`) return v.toString();
	if (typeof v == `function`) return h || c$14(g, _) ? v : void 0;
	if (typeof v != `object` || !v) return v;
	if (n$11(v)) return;
	let y = F$1(v), b = y ? s$21(v) : v, x = !!d && y;
	d && !x && (x = f?.get(b) ?? !s$16(b), f?.set(b, x));
	let S = x ? d : void 0;
	if (p <= 0 || m.keys <= 0) return b;
	if (S) {
		let t = j$1(b), n = S.get(b);
		if (n && n.version === t) return n.value;
	}
	if (u.has(b)) return;
	if (s.has(b)) return s.get(b);
	if (b instanceof Date) return b.getTime();
	if (b instanceof RegExp) return b.toString();
	if (b instanceof Map) {
		let e = [];
		return s.set(b, e), u.add(b), b.forEach((t, n) => {
			e.push([l$12(n, s, u, void 0, void 0, 1 / 0, { keys: 1 / 0 }, h, void 0, ``), l$12(t, s, u, void 0, void 0, 1 / 0, { keys: 1 / 0 }, h, void 0, ``)]);
		}), u.delete(b), e;
	}
	if (b instanceof Set) {
		let e = [];
		return s.set(b, e), u.add(b), b.forEach((t) => {
			e.push(l$12(t, s, u, void 0, void 0, 1 / 0, { keys: 1 / 0 }, h, void 0, ``));
		}), u.delete(b), e;
	}
	if (typeof ArrayBuffer < `u`) {
		if (b instanceof ArrayBuffer) return b.byteLength;
		if (ArrayBuffer.isView(b)) {
			let e = b;
			if (typeof e[Symbol.iterator] == `function`) {
				let t = [...e];
				return s.set(b, t), t.map((e) => l$12(e, s, u, void 0, void 0, 1 / 0, { keys: 1 / 0 }, h, void 0, ``));
			}
			let t = [...new Uint8Array(e.buffer, e.byteOffset, e.byteLength)];
			return s.set(b, t), t;
		}
	}
	if (b instanceof Error) return {
		name: b.name,
		message: b.message
	};
	if (Array.isArray(b)) {
		let t = [];
		s.set(b, t), u.add(b);
		let n = p - 1;
		for (let e = 0; e < b.length; e += 1) {
			let r = _ ? `${_}.${e}` : String(e), i = l$12(b[e], s, u, d, f, n, m, h, g, r);
			t[e] = i === void 0 ? null : i;
		}
		return u.delete(b), S && S.set(b, {
			version: j$1(b),
			value: t
		}), t;
	}
	let C = {};
	s.set(b, C), u.add(b);
	let w = p - 1;
	for (let e of Object.keys(b)) {
		if (--m.keys, m.keys <= 0) break;
		let t = _ ? `${_}.${e}` : e, n = l$12(b[e], s, u, d, f, w, m, h, g, t);
		n !== void 0 && (C[e] = n);
	}
	return u.delete(b), S && S.set(b, {
		version: j$1(b),
		value: C
	}), C;
}
function u$14(e, t = /* @__PURE__ */ new WeakMap(), n) {
	let r = n?._depth ?? (typeof n?.maxDepth == `number` ? Math.max(0, Math.floor(n.maxDepth)) : 1 / 0), i = n?._budget ?? (typeof n?.maxKeys == `number` ? { keys: Math.max(0, Math.floor(n.maxKeys)) } : { keys: 1 / 0 }), a = Array.isArray(n?.functionPaths) && n.functionPaths.length ? new Set(n.functionPaths) : void 0;
	return l$12(e, t, /* @__PURE__ */ new WeakSet(), n?.cache, n?.cacheEligibility, r, i, !!n?.includeFunctions, a, n?._path ?? ``);
}
function d$12(e, t, n) {
	if (e.length !== t.length) return !1;
	for (let r = 0; r < e.length; r++) if (!n(e[r], t[r])) return !1;
	return !0;
}
function f$13(e, t, n) {
	let r = Object.keys(e), a = Object.keys(t);
	if (r.length !== a.length) return !1;
	for (let a of r) if (!i$19(t, a) || !n(e[a], t[a])) return !1;
	return !0;
}
function p$15(e, t) {
	return Object.is(e, t) ? !0 : Array.isArray(e) && Array.isArray(t) ? d$12(e, t, p$15) : s$14(e) && s$14(t) ? f$13(e, t, p$15) : !1;
}
function m$13(e) {
	return e === void 0 ? null : e;
}
function h$11(e, t, n, r) {
	if (!p$15(e, t)) {
		if (s$14(e) && s$14(t)) {
			for (let a of Object.keys(t)) i$19(e, a) ? h$11(e[a], t[a], `${n}.${a}`, r) : r[`${n}.${a}`] = m$13(t[a]);
			for (let a of Object.keys(e)) i$19(t, a) || (r[`${n}.${a}`] = null);
		} else Array.isArray(e) && Array.isArray(t) && d$12(e, t, p$15) || (r[n] = m$13(t));
	}
}
function g$10(e, t, n) {
	let r = {}, a = n?.skipKeys;
	for (let n of Object.keys(t)) a?.has(n) || h$11(e[n], t[n], n, r);
	for (let n of Object.keys(e)) a?.has(n) || i$19(t, n) || (r[n] = null);
	return r;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app/setData/observation.mjs
var e$12 = 0;
var t$9 = 0;
function n$10(e, t) {
	return e !== null && t >= e ? t - e : null;
}
function r$8(e) {
	try {
		let t = JSON.stringify(e), n = 0;
		for (let e = 0; e < t.length; e++) {
			let r = t.charCodeAt(e);
			r < 128 ? n += 1 : r < 2048 ? n += 2 : r >= 55296 && r <= 56319 && t.charCodeAt(e + 1) >= 56320 && t.charCodeAt(e + 1) <= 57343 ? (n += 4, e += 1) : n += 3;
		}
		return n;
	} catch {
		return null;
	}
}
function i$13(e, n) {
	let i = r$8(n);
	e.dispatch({
		id: ++t$9,
		startedAt: Date.now(),
		payloadBytes: i,
		returnedAt: null,
		durationMs: null
	});
}
function a$13(t) {
	let r = ++e$12, i = null;
	return {
		prepare() {
			i = Date.now();
		},
		revision(e, a) {
			let o = i;
			if (i = null, t.debugWhen === `fallback` && (e.reason === `patch` || e.reason === `diff`) || t.debugSampleRate <= 0 || t.debugSampleRate < 1 && Math.random() >= t.debugSampleRate) return;
			let s = Date.now(), c = null, l = `unknown`, u = {
				mode: e.mode,
				reason: e.reason,
				pendingPatchKeys: e.pendingPatchKeys,
				payloadKeys: Object.keys(e.payload).length,
				revision: a,
				targetLabel: t.targetLabel
			}, d = (e, i, a = null) => {
				try {
					t.debug({
						...u,
						committedRevision: t.committedRevision(),
						phase: {
							version: 1,
							observerId: r,
							name: e,
							result: i,
							completion: l,
							prepareStartedAt: o,
							preparedAt: s,
							prepareDurationMs: n$10(o, s),
							settledAt: a,
							commitDurationMs: a === null ? null : n$10(c?.startedAt ?? null, a),
							visibleAt: null,
							dispatch: c ? { ...c } : null
						}
					});
				} catch {}
			};
			return d(`prepare`, `prepared`), {
				physical: {
					dispatch(e) {
						c = e;
					},
					returned(e) {
						c && (c = {
							...c,
							returnedAt: e,
							durationMs: n$10(c.startedAt, e)
						}, d(`dispatch`, `pending`));
					},
					complete(e) {
						(c || e === `throw`) && (l = e);
					}
				},
				finish(e) {
					d(`commit`, e, Date.now());
				}
			};
		}
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app/setData/snapshot.mjs
function i$12(e) {
	if (typeof e != `object` || !e) return !1;
	let t = Object.getPrototypeOf(e);
	return t === Object.prototype || t === null;
}
function o$14(e) {
	if (Array.isArray(e)) return e.map((e) => o$14(e));
	if (!i$12(e)) return e;
	let t = {};
	for (let n of Object.keys(e)) t[n] = o$14(e[n]);
	return t;
}
function c$13(e, t, r, a) {
	if (Object.is(e, t)) return !0;
	if (r <= 0) return !1;
	if (Array.isArray(e) && Array.isArray(t)) {
		if (e.length !== t.length) return !1;
		for (let n = 0; n < e.length; n++) if (!c$13(e[n], t[n], r - 1, a)) return !1;
		return !0;
	}
	if (!i$12(e) || !i$12(t)) return !1;
	let o = Object.keys(e), s = Object.keys(t);
	if (o.length !== s.length) return !1;
	for (let i of o) if (--a.keys, a.keys <= 0 || !i$19(t, i) || !c$13(e[i], t[i], r - 1, a)) return !1;
	return !0;
}
function l$11(e, t, n, r, i) {
	let a = i?.cloneValue ?? !0, s = i?.clonedParents, c = t.split(`.`).filter(Boolean);
	if (!c.length) return;
	s?.add(e);
	let l = e;
	for (let e = 0; e < c.length - 1; e++) {
		let t = c[e], n = l[t];
		if (typeof n != `object` || !n) l[t] = {}, s?.add(l[t]);
		else if (s && !s.has(n)) {
			let e = Array.isArray(n) ? n.slice() : { ...n };
			l[t] = e, s.add(e);
		}
		l = l[t];
	}
	let u = c[c.length - 1];
	if (r === `delete`) try {
		delete l[u];
	} catch {
		l[u] = null;
	}
	else l[u] = a ? o$14(n) : n;
}
function u$13(n) {
	let { state: i, setupState: a, computedRefs: o, includeComputed: s, shouldIncludeKey: c, plainCache: l, plainCacheEligibility: u, toPlainMaxDepth: d, toPlainMaxKeys: f, includeFunctions: p = !1, functionPaths: m = [] } = n, h = /* @__PURE__ */ new WeakMap(), g = {}, _ = Number.isFinite(f) ? { keys: f } : void 0, v = F$1(i) ? s$21(i) : i, y = a && typeof a == `object` ? F$1(a) ? s$21(a) : a : void 0, b = Object.keys(v), x = y ? Object.keys(y) : [], S = s ? Object.keys(o) : [];
	for (let e of b) c(e) && (g[e] = u$14(v[e], h, {
		cache: l,
		cacheEligibility: u,
		maxDepth: d,
		includeFunctions: p,
		functionPaths: m,
		_budget: _,
		_path: e
	}));
	for (let e of x) c(e) && (g[e] = u$14(y[e], h, {
		cache: l,
		cacheEligibility: u,
		maxDepth: d,
		includeFunctions: p,
		functionPaths: m,
		_budget: _,
		_path: e
	}));
	for (let e of S) c(e) && (g[e] = u$14(o[e].value, h, {
		cache: l,
		cacheEligibility: u,
		maxDepth: d,
		includeFunctions: p,
		functionPaths: m,
		_budget: _,
		_path: e
	}));
	return g;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app/setData/commitTracker.mjs
var r$7 = Promise.resolve();
function i$11(e) {
	try {
		return e instanceof Error ? e.message : String(e);
	} catch {
		return `<unprintable cause>`;
	}
}
function a$12(e, t, n) {
	let r = i$11(n), a = /* @__PURE__ */ Error(`[wevu] setData commit failed (${e === `adapter` ? `adapter failure` : `out-of-order completion`}, revision=${t.revision}, mode=${t.mode}, kind=${t.kind}): ${r}`);
	return a.cause = n, a;
}
function o$13(n) {
	let r = !1, i = !0, a = !1, o = !1, s = !1, c = n.completion, l = (e, t) => {
		r || (r = !0, n.observer?.complete(c), n.settle(e, t));
	}, u = () => {
		i ? a = !0 : s || n.completion === `callback` && l(`committed`);
	};
	try {
		n.observer && n.payload && i$13(n.observer, n.payload);
		let r = n.invoke(u), d = a$18(r);
		if (s = d, i = !1, n.observer && !o && (o = !0, n.observer.returned(Date.now())), d) {
			c = `promise`, r.then(() => l(`committed`), (e) => l(`failed`, e));
			return;
		}
		(n.completion === `return` || a) && l(`committed`);
	} catch (e) {
		c = `throw`, i = !1, n.observer && !o && (o = !0, n.observer.returned(Date.now())), l(`failed`, e);
	}
}
function s$13(e) {
	let t = e.initialSnapshot ? o$14(e.initialSnapshot) : {}, i = new Set(Object.keys(t)), s = 0, c = 0, l, u;
	function d(e) {
		return e.inLedger ? (e.commitPromise || (e.commitPromise = new Promise((t) => {
			e.resolveCommit = t;
		})), e.commitPromise) : r$7;
	}
	let f = {
		preparedSnapshot: t,
		dispatchedSnapshot: t,
		committedSnapshot: t,
		revision: 0,
		committedRevision: 0,
		failedRevision: void 0,
		needsFullSnapshot: !1,
		get commitPromise() {
			return u ? d(u) : r$7;
		},
		disposed: !1
	}, p = (t, n, r) => {
		let i = a$12(t, n, r);
		try {
			e.onFailure({
				kind: t,
				revision: n.revision,
				committedRevision: f.committedRevision,
				mode: n.mode,
				cause: r,
				error: i,
				payloadKeys: n.payloadKeys,
				pendingPatchKeys: n.pendingPatchKeys
			});
		} catch {}
	}, m = (e) => {
		e.resolveCommit?.(), e.resolveCommit = void 0;
	}, h = (e) => {
		let t = l;
		for (; t;) {
			let n = t.next;
			if (t.inLedger = !1, t.next = void 0, m(t), t === e) {
				l = n, l || (u = void 0);
				return;
			}
			t = n;
		}
	}, g = () => {
		let e, t = f.disposed ? `disposed` : `abandoned`, n = l;
		for (; n;) {
			let t = n.next;
			n.inLedger = !1, n.next = void 0, n.physicalSettled || (n.status = `abandoned`, n.observation && (e ?? (e = [])).push(n.observation)), m(n), n = t;
		}
		l = void 0, u = void 0, s += 1, c = f.committedRevision, e?.forEach((e) => e.finish(t));
	}, _ = () => {
		f.needsFullSnapshot = !0;
	}, v = (e, t, n) => {
		t.status = `failed`, f.failedRevision = t.revision, _(), g(), p(e, t, n);
	}, y = () => {
		for (; l?.status === `succeeded`;) {
			let e = l;
			f.committedSnapshot = e.snapshot, f.committedRevision = e.revision, l = e.next, e.inLedger = !1, e.next = void 0, m(e);
		}
		l || (u = void 0);
	}, b = (e) => {
		f.committedSnapshot = e.snapshot, f.committedRevision = e.revision, f.failedRevision = void 0, f.needsFullSnapshot = !1, h(e), y();
	}, x = (e, t, n) => {
		t === `failed` ? p(`adapter`, e, n) : t === `committed` && f.committedRevision > e.revision && (l && g(), _(), p(`out-of-order`, e, `revision ${e.revision} completed after committed revision ${f.committedRevision}`));
	}, S = (e, t, n) => {
		f.disposed || e.physicalSettled || (e.physicalSettled = !0, !e.inLedger || e.epoch !== s ? x(e, t, n) : t === `abandoned` ? (e.status = `abandoned`, _(), g()) : t === `failed` ? v(`adapter`, e, n) : (e.status = `succeeded`, c > e.revision ? v(`out-of-order`, e, `revision ${e.revision} completed after revision ${c}`) : (c = e.revision, e.kind === `full` ? b(e) : y())));
	}, C = (e, t, n) => {
		if (f.disposed || e.physicalSettled) return;
		if (!e.observation) {
			S(e, t, n);
			return;
		}
		let r = !e.inLedger || e.epoch !== s, i = t === `committed` && (r ? f.committedRevision > e.revision : c > e.revision);
		S(e, t, n), e.observation?.finish(i ? `out-of-order` : r ? t === `failed` ? `late-failed` : t === `committed` ? `late-committed` : `abandoned` : t);
	};
	return {
		state: f,
		dispatch: (t) => {
			if (f.disposed) return f.revision;
			let r = f.revision + 1;
			f.revision = r, f.preparedSnapshot = t.snapshot;
			let a = {
				revision: r,
				epoch: s,
				mode: t.mode,
				kind: t.kind,
				snapshot: t.snapshot,
				payloadKeys: Object.keys(t.payload).length,
				pendingPatchKeys: t.pendingPatchKeys,
				status: `dispatched`,
				physicalSettled: !1,
				inLedger: !0,
				next: void 0
			};
			u ? u.next = a : l = a, u = a, f.dispatchedSnapshot = t.snapshot;
			for (let e of Object.keys(t.payload)) i.add(e.split(`.`, 1)[0]);
			a.observation = e.observe?.(t, r);
			let c = (e, t) => {
				C(a, e, t);
			}, d = o$14(t.payload);
			if (typeof e.adapter.__wevu_dispatchSetData == `function`) try {
				e.adapter.__wevu_dispatchSetData(d, c, a.observation?.physical);
			} catch (e) {
				c(`failed`, e);
			}
			else o$13({
				invoke: () => e.adapter.setData?.(d),
				completion: `return`,
				settle: c,
				payload: d,
				observer: e.adapter.setData ? a.observation?.physical : void 0
			});
			return r;
		},
		createFullPayload: (e) => {
			let t = {}, n = new Set(Object.keys(e));
			for (let [n, r] of Object.entries(e)) t[n] = r === void 0 ? null : r;
			for (let e of i) n.has(e) || (t[e] = null);
			return t;
		},
		dispose: () => {
			f.disposed || (f.disposed = !0, g());
		}
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app/setData/scheduler.mjs
function f$12(f) {
	let { state: p, setupState: m, snapshotOmitKeys: h, computedRefs: g, dirtyComputedKeys: _, includeComputed: v, setDataStrategy: y, currentAdapter: b, shouldIncludeKey: x, toPlainMaxDepth: S, toPlainMaxKeys: C, includeFunctions: w = !1, functionPaths: T, debug: E, debugWhen: D, debugSampleRate: O, bindingManifest: k, loopWarning: A, targetLabel: j, runTracker: M, isMounted: ee, initialSnapshot: N, initialState: P } = f, F = /* @__PURE__ */ new WeakMap(), I = /* @__PURE__ */ new WeakMap(), L = {}, R = Object.create(null), z = Object.create(null), B = [], V = -1 / 0, H = new Set(P && typeof P == `object` ? Object.keys(P) : []), U = (e) => {
		if (Object.prototype.toString.call(e) !== `[object Object]`) return !1;
		let t = Object.getPrototypeOf(e);
		return t === null || t === Object.prototype;
	}, W = (e, t) => {
		if (Object.is(e, t)) return !0;
		if (Array.isArray(e) && Array.isArray(t)) return e.length === t.length && e.every((e, n) => W(e, t[n]));
		if (U(e) && U(t)) {
			let n = Object.keys(e), r = Object.keys(t);
			return n.length === r.length && n.every((n) => i$19(t, n) && W(e[n], t[n]));
		}
		return !1;
	}, G = (i) => {
		let a = s$18(i) ? i.value : i;
		if (typeof a != `object` || !a) return a;
		if (!F$1(a) && s$16(a)) return { snapshot: u$14(a, /* @__PURE__ */ new WeakMap(), {
			cacheEligibility: I,
			maxDepth: S,
			maxKeys: C,
			includeFunctions: w,
			functionPaths: T
		}) };
		let o = F$1(a) ? s$21(a) : a;
		return {
			raw: o,
			version: j$1(o)
		};
	}, K = (e, t) => Object.is(e, t) ? !0 : !e || !t || typeof e != `object` || typeof t != `object` || !i$19(e, `raw`) || !i$19(t, `raw`) ? e && t && typeof e == `object` && typeof t == `object` && i$19(e, `snapshot`) && i$19(t, `snapshot`) ? W(e.snapshot, t.snapshot) : !1 : e.raw === t.raw && e.version === t.version, q = (e) => x(e) && !h?.has(e);
	if (N) for (let [e, t] of Object.entries(N)) q(e) && (L[e] = t);
	let te = () => {
		if (!N) return;
		let e = F$1(p) ? s$21(p) : p, n = m && typeof m == `object` ? F$1(m) ? s$21(m) : m : void 0;
		for (let t of Object.keys(N)) if (q(t)) {
			if (n && i$19(n, t)) R[t] = G(n[t]);
			else if (i$19(e, t)) {
				if (H.has(t)) continue;
				e[t] = N[t], R[t] = G(e[t]);
			}
		}
	}, ne = (e) => {
		let a = [], o = m && typeof m == `object` ? F$1(m) ? s$21(m) : m : void 0;
		for (let t of /* @__PURE__ */ new Set([...Object.keys(p), ...o ? Object.keys(o) : []])) {
			if (!q(t)) continue;
			let s = o && i$19(o, t) ? o[t] : p[t], c = s$18(s) ? s.value : s;
			c && typeof c == `object` && s$21(c) === e && a.push(t);
		}
		return a;
	}, J = (e, t) => {
		if (!E) return;
		let n = e.reason !== `patch` && e.reason !== `diff`;
		if (D === `fallback` && !n || e.reason !== `commitFailure` && O < 1 && Math.random() > O) return;
		let r = e;
		if (k) {
			let n = typeof t == `function` ? t() : t ?? [], i = e.reason === `needsFullSnapshot` || e.reason === `maxPatchKeys` || e.reason === `maxPayloadBytes`;
			r = {
				...e,
				bindings: m$14(k, n, i)
			};
		}
		try {
			E(r);
		} catch {}
	}, Y, X = f.debugPhases && E ? a$13({
		debug: E,
		debugWhen: D,
		debugSampleRate: O,
		targetLabel: j,
		committedRevision: () => Y.state.committedRevision
	}) : void 0;
	Y = s$13({
		observe: X?.revision,
		initialSnapshot: L,
		adapter: b,
		onFailure: (e) => {
			J({
				mode: e.mode,
				reason: `commitFailure`,
				pendingPatchKeys: e.pendingPatchKeys,
				payloadKeys: e.payloadKeys,
				revision: e.revision,
				committedRevision: e.committedRevision,
				targetLabel: j,
				message: e.error.message
			});
			try {
				b.__wevu_reportSetDataError?.(e.error);
			} catch {}
		}
	});
	let re = (e = 0, t) => {
		if (!A) return;
		let n = Date.now();
		B.push(n);
		let r = n - A.sampleWindowMs;
		for (; B.length && B[0] < r;) B.shift();
		B.length <= A.maxFlushes || A.coolDownMs > 0 && n - V < A.coolDownMs || (V = n, J({
			mode: y,
			reason: `loopWarning`,
			pendingPatchKeys: e,
			payloadKeys: 0,
			computedDirtyKeys: v ? _.size : 0,
			flushCount: B.length,
			windowMs: A.sampleWindowMs,
			targetLabel: j,
			message: `${j ? `${j} ` : ``}疑似运行时更新循环：${B.length} 次 setData flush/${A.sampleWindowMs}ms`
		}, t));
	}, Z = () => u$13({
		state: p,
		setupState: m,
		computedRefs: g,
		includeComputed: v,
		shouldIncludeKey: q,
		plainCache: F,
		plainCacheEligibility: I,
		toPlainMaxDepth: S,
		toPlainMaxKeys: C,
		includeFunctions: w,
		functionPaths: T
	});
	te();
	let ie = () => {
		let e = F$1(p) ? s$21(p) : p, n = m && typeof m == `object` ? F$1(m) ? s$21(m) : m : void 0, a = Y.state.dispatchedSnapshot, o = { ...a }, c = /* @__PURE__ */ new WeakMap(), l = /* @__PURE__ */ new Set(), u = /* @__PURE__ */ new Set(), d = /* @__PURE__ */ new Set();
		for (let t of /* @__PURE__ */ new Set([...Object.keys(e), ...n ? Object.keys(n) : []])) {
			if (!q(t)) continue;
			l.add(t);
			let r = n && i$19(n, t) ? n : e, u = G(r[t]), f = R[t];
			f && u && typeof f == `object` && typeof u == `object` && i$19(f, `raw`) && i$19(u, `raw`) && Array.isArray(f.raw) && Array.isArray(u.raw) && f.raw !== u.raw && d.add(t), K(f, u) && i$19(a, t) || (o[t] = u$14(r[t], c, {
				cache: F,
				cacheEligibility: I,
				maxDepth: S,
				maxKeys: C,
				includeFunctions: w,
				functionPaths: T,
				_path: t
			})), R[t] = u;
		}
		for (let e of Object.keys(R)) l.has(e) || (delete R[e], v && i$19(g, e) || delete o[e]);
		if (!v) {
			for (let e of Object.keys(z)) delete z[e];
			return {
				snapshot: o,
				replacedTopLevelKeys: d
			};
		}
		for (let e of Object.keys(g)) {
			if (!q(e)) continue;
			u.add(e);
			let t = g[e].value, n = G(t);
			K(z[e], n) && i$19(a, e) || (o[e] = u$14(t, c, {
				cache: F,
				cacheEligibility: I,
				maxDepth: S,
				maxKeys: C,
				includeFunctions: w,
				functionPaths: T,
				_path: e
			})), z[e] = n;
		}
		for (let t of Object.keys(z)) u.has(t) || (delete z[t], i$19(e, t) && q(t) || delete o[t]);
		return {
			snapshot: o,
			replacedTopLevelKeys: d
		};
	}, Q = (e = `diff`, t = 0, n) => {
		let r = y === `diff` ? ie() : void 0, i = r?.snapshot ?? Z(), a = Y.state.dispatchedSnapshot, s = Y.state.needsFullSnapshot, c = s ? Y.createFullPayload(i) : r ? (() => {
			let e = {};
			for (let t of r.replacedTopLevelKeys) e[t] = i[t];
			return {
				...g$10(a, i, { skipKeys: r.replacedTopLevelKeys }),
				...e
			};
		})() : g$10(a, i);
		n?.(i);
		let l = Object.keys(c).length;
		if (!l && !s) return;
		let u = s ? `needsFullSnapshot` : e;
		J({
			mode: `diff`,
			reason: u,
			pendingPatchKeys: t,
			payloadKeys: l
		}, Object.keys(c)), Y.dispatch({
			mode: `diff`,
			kind: s ? `full` : `delta`,
			reason: u,
			snapshot: i,
			payload: c,
			pendingPatchKeys: t
		});
	}, $ = (e = 0, t) => ee() ? (X?.prepare(), re(e, t), M(), !0) : !1;
	return {
		collect: Z,
		emitDebug: J,
		getLatestSnapshot: () => Y.state.dispatchedSnapshot,
		dispatchUpdate: Y.dispatch,
		needsFullSnapshot: () => Y.state.needsFullSnapshot,
		job: (e) => {
			if ($()) return Q(`diff`);
		},
		plainCache: F,
		plainCacheEligibility: I,
		prepareJob: $,
		resolveTopKeysByRoot: ne,
		runDiffUpdate: Q,
		shouldIncludeSnapshotKey: q,
		snapshot: () => y === `patch` ? Z() : { ...Y.state.dispatchedSnapshot },
		cloneLatestSnapshot: () => ({ ...Y.state.dispatchedSnapshot }),
		dispose: Y.dispose
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app/setDataOptions.mjs
function e$11(e) {
	let t = e?.includeComputed ?? !0, n = e?.suspendWhenHidden ?? !1, r = e?.strategy ?? `diff`, i = typeof e?.maxPatchKeys == `number` ? Math.max(0, e.maxPatchKeys) : 1 / 0, a = typeof e?.maxPayloadBytes == `number` ? Math.max(0, e.maxPayloadBytes) : 1 / 0, o = typeof e?.mergeSiblingThreshold == `number` ? Math.max(2, Math.floor(e.mergeSiblingThreshold)) : 0, s = typeof e?.mergeSiblingMaxInflationRatio == `number` ? Math.max(0, e.mergeSiblingMaxInflationRatio) : 1.25, c = typeof e?.mergeSiblingMaxParentBytes == `number` ? Math.max(0, e.mergeSiblingMaxParentBytes) : 1 / 0, l = e?.mergeSiblingSkipArray ?? !0, u = e?.computedCompare ?? (r === `patch` ? `deep` : `reference`), d = typeof e?.computedCompareMaxDepth == `number` ? Math.max(0, Math.floor(e.computedCompareMaxDepth)) : 4, f = typeof e?.computedCompareMaxKeys == `number` ? Math.max(0, Math.floor(e.computedCompareMaxKeys)) : 200, p = e?.prelinkMaxDepth, m = e?.prelinkMaxKeys, h = e?.debug, g = e?.diagnostics ?? `off`, _ = e?.loopWarning, v = _ === !1 || _ && typeof _ == `object` && _.enabled === !1 ? !1 : {
		sampleWindowMs: typeof _ == `object` && typeof _.sampleWindowMs == `number` ? Math.max(100, Math.floor(_.sampleWindowMs)) : 1e3,
		maxFlushes: typeof _ == `object` && typeof _.maxFlushes == `number` ? Math.max(1, Math.floor(_.maxFlushes)) : 50,
		coolDownMs: typeof _ == `object` && typeof _.coolDownMs == `number` ? Math.max(0, Math.floor(_.coolDownMs)) : 5e3
	}, y = e?.debugWhen ?? `fallback`, b = typeof e?.debugSampleRate == `number` ? Math.min(1, Math.max(0, e.debugSampleRate)) : 1, x = typeof e?.elevateTopKeyThreshold == `number` ? Math.max(0, Math.floor(e.elevateTopKeyThreshold)) : 1 / 0, S = typeof e?.toPlainMaxDepth == `number` ? Math.max(0, Math.floor(e.toPlainMaxDepth)) : 1 / 0, C = typeof e?.toPlainMaxKeys == `number` ? Math.max(0, Math.floor(e.toPlainMaxKeys)) : 1 / 0, w = !!e?.includeFunctions, T = Array.isArray(e?.functionPaths) ? [...new Set(e.functionPaths.filter((e) => typeof e == `string` && e.length > 0))] : [], E = Array.isArray(e?.pick) && e.pick.length > 0 ? new Set(e.pick) : void 0, D = Array.isArray(e?.omit) && e.omit.length > 0 ? new Set(e.omit) : void 0;
	return {
		includeComputed: t,
		suspendWhenHidden: n,
		setDataStrategy: r,
		maxPatchKeys: i,
		maxPayloadBytes: a,
		mergeSiblingThreshold: o,
		mergeSiblingMaxInflationRatio: s,
		mergeSiblingMaxParentBytes: c,
		mergeSiblingSkipArray: l,
		computedCompare: u,
		computedCompareMaxDepth: d,
		computedCompareMaxKeys: f,
		prelinkMaxDepth: p,
		prelinkMaxKeys: m,
		debug: h,
		debugPhases: e?.debugPhases === !0,
		diagnostics: g,
		loopWarning: v,
		debugWhen: y,
		debugSampleRate: b,
		elevateTopKeyThreshold: x,
		toPlainMaxDepth: S,
		toPlainMaxKeys: C,
		includeFunctions: w,
		functionPaths: T,
		pickSet: E,
		omitSet: D,
		shouldIncludeKey: (e) => !(E && !E.has(e) || D && D.has(e))
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app/mount.mjs
function p$14(e, t) {
	let n = (() => {
		e();
	});
	return n.stop = () => n(), n.pause = () => {
		t?.pause?.();
	}, n.resume = () => {
		t?.resume?.();
	}, n;
}
function ce(e) {
	return typeof e == `function` ? e() : e ?? {};
}
function m$12(m) {
	let { data: le, resolvedComputed: ue, resolvedMethods: de, appConfig: fe, setDataOptions: h, bindingManifest: pe } = m;
	return (m) => {
		h?.strategy === `patch` && a$16(`patchStrategy`, `createRuntimeMount(setData.strategy="patch")`);
		let g = ce(le), _ = m?.__wevu_initialProps;
		if (g && typeof g == `object` && !i$19(g, "__wevuProps")) try {
			Object.defineProperty(g, WEVU_PROPS_KEY, {
				value: f$16(Object.create(null)),
				configurable: !0,
				enumerable: !1,
				writable: !1
			});
		} catch {}
		let v = g && typeof g == `object` ? g[WEVU_PROPS_KEY] : void 0;
		v && typeof v == `object` && _ && typeof _ == `object` && Object.assign(v, _);
		let y = P$2(g), b = P$2(Object.create(null)), x = m?.__wevu_snapshotOmitKeys, me = !!m?.__wevu_deferInitialSnapshot, S = m?.__wevu_initialSnapshot, C = m?.__wevu_initialState, w = new Set(x instanceof Set || Array.isArray(x) ? x : []);
		if (g && typeof g == `object` && !i$19(g, "__wevuSetupState")) try {
			Object.defineProperty(g, WEVU_SETUP_STATE_KEY, {
				value: b,
				configurable: !0,
				enumerable: !1,
				writable: !1
			});
		} catch {}
		if (g && typeof g == `object` && C && typeof C == `object`) for (let [e, t] of Object.entries(C)) w.has(e) || (g[e] = t);
		let he = ue, ge = de, T = !0, E = [], D = /* @__PURE__ */ new Set();
		Object.keys(y).forEach((e) => {
			s$16(y[e]) && D.add(e);
		});
		let { includeComputed: O, setDataStrategy: k, maxPatchKeys: A, maxPayloadBytes: j, mergeSiblingThreshold: M, mergeSiblingMaxInflationRatio: N, mergeSiblingMaxParentBytes: P, mergeSiblingSkipArray: F, computedCompare: I, computedCompareMaxDepth: L, computedCompareMaxKeys: R, prelinkMaxDepth: _e, prelinkMaxKeys: ve, debug: z, diagnostics: B, loopWarning: V, debugWhen: ye, debugSampleRate: be, debugPhases: xe, elevateTopKeyThreshold: Se, toPlainMaxDepth: Ce, toPlainMaxKeys: we, includeFunctions: Te, functionPaths: Ee, shouldIncludeKey: De } = e$11(h), H = t$12(B), U = B === `off` && V ? t$12(`fallback`) : void 0, Oe = z || H || U ? (e) => {
			if (typeof z == `function`) try {
				z(e);
			} catch {}
			H?.(e), e.reason === `loopWarning` && U?.(e);
		} : void 0, ke = B === `always` ? `always` : ye, { boundMethods: Ae, computedRefs: W, computedSetters: je, dirtyComputedKeys: Me, computedProxy: Ne, publicInstance: G, touchSetupMethodsVersion: K } = b$6({
			state: y,
			setupState: b,
			computedDefs: he,
			methodDefs: ge,
			appConfig: fe,
			includeComputed: O,
			setDataStrategy: k
		}), q = m ?? { setData: () => {} }, Pe = q.__wevu_targetLabel, J, Y = {
			state: y,
			setupState: b,
			snapshotOmitKeys: w,
			computedRefs: W,
			dirtyComputedKeys: Me,
			includeComputed: O,
			setDataStrategy: k,
			computedCompare: I,
			computedCompareMaxDepth: L,
			computedCompareMaxKeys: R,
			currentAdapter: q,
			shouldIncludeKey: De,
			maxPatchKeys: A,
			maxPayloadBytes: j,
			mergeSiblingThreshold: M,
			mergeSiblingMaxInflationRatio: N,
			mergeSiblingMaxParentBytes: P,
			mergeSiblingSkipArray: F,
			elevateTopKeyThreshold: Se,
			prelinkMaxDepth: _e,
			prelinkMaxKeys: ve,
			toPlainMaxDepth: Ce,
			toPlainMaxKeys: we,
			includeFunctions: Te,
			functionPaths: Ee,
			debug: Oe,
			debugWhen: ke,
			debugSampleRate: be,
			debugPhases: xe,
			bindingManifest: pe,
			loopWarning: V,
			targetLabel: Pe,
			runTracker: () => J?.(),
			isMounted: () => T,
			initialSnapshot: S && typeof S == `object` ? S : void 0,
			initialState: C && typeof C == `object` ? C : void 0
		}, X = k === `patch` ? a$16(`patchStrategy`, `createRuntimeMount(setData.strategy="patch")`).createScheduler(Y) : f$12(Y), Z = () => X.job(), Q = () => {
			J?.(), X.job();
		};
		J = O$2(() => {
			g$11(y);
			let t = y[WEVU_PROPS_KEY];
			F$1(t) && g$11(t);
			let r = y[WEVU_ATTRS_KEY];
			F$1(r) && g$11(r), D.forEach((e) => {
				c$16(b[e] ?? y[e]);
			});
		}, {
			lazy: !0,
			scheduler: () => l$21(Z)
		}), me || Z(), E.push(p$14(() => y$8(J))), X.start?.(), X.dispose && E.push(p$14(X.dispose));
		function Fe(e, t, n) {
			let r = u$16(e, (e, n) => t(e, n), n);
			return E.push(r), p$14(() => {
				r();
				let e = E.indexOf(r);
				e >= 0 && E.splice(e, 1);
			}, r);
		}
		let $ = {
			get state() {
				return y;
			},
			get setupState() {
				return b;
			},
			get proxy() {
				return G;
			},
			get methods() {
				return Ae;
			},
			get computed() {
				return Ne;
			},
			get adapter() {
				return q;
			},
			bindModel: l$14(G, y, W, je, b),
			watch: Fe,
			snapshot: () => X.snapshot(),
			unmount: () => {
				if (T) {
					T = !1, X.dispose?.();
					try {
						q.__wevu_disposeSetData?.();
					} catch {}
					E.forEach((e) => {
						try {
							e();
						} catch {}
					}), E.length = 0;
				}
			}
		};
		try {
			Object.defineProperty($, "__wevu_touchSetupMethodsVersion", {
				value: K,
				configurable: !0,
				enumerable: !1,
				writable: !1
			});
		} catch {
			$.__wevu_touchSetupMethodsVersion = K;
		}
		try {
			Object.defineProperty($, "__wevu_flushSetupSnapshotSync", {
				value: Q,
				configurable: !0,
				enumerable: !1,
				writable: !1
			});
		} catch {
			$.__wevu_flushSetupSnapshotSync = Q;
		}
		try {
			Object.defineProperty($, "__wevu_cloneDispatchedSnapshot", {
				value: X.cloneLatestSnapshot,
				configurable: !0,
				enumerable: !1,
				writable: !1
			});
		} catch {
			$.__wevu_cloneDispatchedSnapshot = X.cloneLatestSnapshot;
		}
		try {
			Object.defineProperty($, "__wevu_trackSetupReactiveKey", {
				value: (e) => {
					D.add(e);
				},
				configurable: !0,
				enumerable: !1,
				writable: !1
			});
		} catch {
			$.__wevu_trackSetupReactiveKey = (e) => {
				D.add(e);
			};
		}
		try {
			Object.defineProperty($, WEVU_PROPS_DERIVED_KEYS_KEY, {
				value: w,
				configurable: !0,
				enumerable: !1,
				writable: !1
			});
		} catch {
			$[WEVU_PROPS_DERIVED_KEYS_KEY] = w;
		}
		return $;
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/defaults.mjs
var e$9 = `__wevuDefaultsScope`;
var t$7 = {};
function n$9(e) {
	if (e && typeof e == `object` && !Array.isArray(e)) return e;
}
function r$6(e, t) {
	if (!e) return t;
	if (!t) return e;
	let r = {
		...e,
		...t
	}, i = n$9(e.setData), a = n$9(t.setData);
	(i || a) && (r.setData = {
		...i ?? {},
		...a ?? {}
	});
	let o = n$9(e.options), s = n$9(t.options);
	return (o || s) && (r.options = {
		...o ?? {},
		...s ?? {}
	}), r;
}
function i$10(e, t) {
	return r$6(e, t);
}
function a$11(e, t) {
	return {
		app: r$6(e.app, t.app),
		component: r$6(e.component, t.component)
	};
}
function o$12(e) {
	t$7 = a$11(t$7, e);
}
function c$12(e) {
	return i$10(t$7.app, e);
}
function l$10(e) {
	return i$10(t$7.component, e);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/provideStore.mjs
var e$8 = /* @__PURE__ */ new Map();
function t$6(t, n) {
	e$8.set(t, n);
}
function n$8(t) {
	return e$8.has(t);
}
function r$5(t) {
	return e$8.get(t);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/provideContext.mjs
function o$11(e) {
	return !!(e && typeof e == `object` && e["__wevuIsAppInstance"] === !0);
}
function s$12(e) {
	return Object.create(e ?? null);
}
function c$11(t) {
	if (!t) return s$12();
	let n = t[WEVU_APP_PROVIDES_KEY];
	if (n && typeof n == `object`) return n;
	let r = s$12();
	try {
		Object.defineProperty(t, WEVU_APP_PROVIDES_KEY, {
			value: r,
			configurable: !0,
			enumerable: !1,
			writable: !1
		});
	} catch {
		t[WEVU_APP_PROVIDES_KEY] = r;
	}
	return r;
}
function l$9(e, t) {
	try {
		Object.defineProperty(e, WEVU_PROVIDES_KEY, {
			value: t,
			configurable: !0,
			enumerable: !1,
			writable: !0
		});
	} catch {
		e[WEVU_PROVIDES_KEY] = t;
	}
}
function u$12(e) {
	let t = e[WEVU_PROVIDES_KEY];
	if (t && typeof t == `object`) return t;
	let a = e[WEVU_RUNTIME_APP_KEY], u = e["__wevuParentInstance"]?.["__wevuProvides"] ?? c$11(a), d = o$11(e) ? c$11(a) : s$12(u);
	return l$9(e, d), d;
}
function d$11(e) {
	return c$11(e);
}
function f$11(e, t, n, r = {}) {
	c$11(e)[t] = n, r.syncGlobal !== !1 && t$6(t, n);
}
function p$13(e, t, i) {
	let a = c$11(t), u = i?.["__wevuProvides"] ?? a, d = o$11(e) ? a : s$12(u);
	if (i) try {
		Object.defineProperty(e, WEVU_PARENT_INSTANCE_KEY, {
			value: i,
			configurable: !0,
			enumerable: !1,
			writable: !0
		});
	} catch {
		e[WEVU_PARENT_INSTANCE_KEY] = i;
	}
	l$9(e, d);
}
function m$11(e, t) {
	let n = Object.getPrototypeOf(e);
	for (; n;) {
		if (n === t) return !0;
		n = Object.getPrototypeOf(n);
	}
	return !1;
}
function h$10(e, t) {
	let r = u$12(e), i = u$12(t);
	if (!(r === i || m$11(r, i) || m$11(i, r))) {
		Object.setPrototypeOf(i, r);
		try {
			Object.defineProperty(t, WEVU_PARENT_INSTANCE_KEY, {
				value: e,
				configurable: !0,
				enumerable: !1,
				writable: !0
			});
		} catch {
			t[WEVU_PARENT_INSTANCE_KEY] = e;
		}
	}
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/layoutComponentMatcher.mjs
var e$7 = (e) => e.startsWith(`layouts/`);
function t$5(t) {
	let n = t.is;
	return typeof n == `string` && e$7(n, t);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/teardown.mjs
function e$6(e) {
	let t, n = !1;
	for (let r of e) try {
		r();
	} catch (e) {
		n || (t = e, n = !0);
	}
	if (n) throw t;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/runtimeInstance/setupContext.mjs
var p$12 = [
	`triggerEvent`,
	`createSelectorQuery`,
	`createIntersectionObserver`,
	`setData`,
	`setUpdatePerformanceListener`
];
function m$10() {
	return Object.freeze(Object.create(null));
}
var h$9 = () => [];
function g$9(e) {
	return Array.isArray(e) ? [...new Set(e.filter((e) => typeof e == `string` && e.length > 0))] : !e || typeof e != `object` ? [] : Object.entries(e).filter(([, e]) => !!e).map(([e]) => e);
}
function _$9(e) {
	if (!i$19(e, "vueSlots")) return m$10();
	let t = () => g$9(e[WEVU_SLOT_NAMES_PROP]), n = (e) => typeof e == `string` && t().includes(e);
	return new Proxy(Object.create(null), {
		get(e, t) {
			if (n(t)) return h$9;
		},
		has(e, t) {
			return n(t);
		},
		ownKeys() {
			return t();
		},
		getOwnPropertyDescriptor(e, t) {
			if (n(t)) return {
				configurable: !0,
				enumerable: !0,
				value: h$9
			};
		},
		set() {
			return !1;
		},
		deleteProperty() {
			return !1;
		}
	});
}
function v$6(e, t) {
	let n = _$9(t);
	try {
		Object.defineProperty(e, "$slots", {
			value: n,
			configurable: !0,
			enumerable: !1,
			writable: !1
		});
	} catch {
		e.$slots = n;
	}
	return n;
}
function y$6() {
	let e = (() => {});
	return e.stop = () => {}, e.pause = () => {}, e.resume = () => {}, e;
}
function b$5(e) {
	try {
		return t$10(e);
	} catch {
		return e;
	}
}
function x$5(t, n, r) {
	let a = t?.state, o = a && typeof a == `object` ? s$21(a) : void 0, s = t?.proxy, l = (e) => {
		let t = e[r];
		if (typeof t != `function`) return !1;
		if (n$13(t)) return !0;
		let i = n[r];
		return typeof i == `function` && t === i;
	}, u = (e) => !e || typeof e != `object` || e === n || e === s || l(e) ? !1 : typeof e[r] == `function`, d = o ? o[WEVU_NATIVE_INSTANCE_KEY] : void 0;
	if (u(d)) return d;
	let f = t?.instance;
	if (u(f)) return f;
}
function S$6(e, t, n) {
	t$13(n);
	try {
		Object.defineProperty(e, t, {
			value: n,
			configurable: !0,
			enumerable: !1,
			writable: !0
		});
	} catch {
		e[t] = n;
	}
}
function C$5(r, l) {
	let u = r[WEVU_SETUP_CONTEXT_INSTANCE_KEY];
	if (u && typeof u == `object`) return u;
	let d = Object.create(null);
	try {
		Object.defineProperty(d, WEVU_NATIVE_INSTANCE_KEY, {
			configurable: !0,
			enumerable: !1,
			get() {
				let t = l?.state, n = (t && typeof t == `object` ? s$21(t) : void 0)?.[WEVU_NATIVE_INSTANCE_KEY];
				return n && typeof n == `object` ? n : r;
			}
		});
	} catch {
		d[WEVU_NATIVE_INSTANCE_KEY] = r;
	}
	let p = (e) => {
		let n = l?.proxy;
		if (n && Reflect.has(n, e)) return {
			found: !0,
			value: Reflect.get(n, e)
		};
		let i = l?.state?.["__wevuProps"] ?? r["__wevuProps"];
		return i && typeof i == `object` && i$19(i, e) ? {
			found: !0,
			value: Reflect.get(i, e)
		} : {
			found: !1,
			value: void 0
		};
	}, m = (e) => {
		let t = x$5(l, r, e);
		if (t) return t;
		let n = r[e];
		if (typeof n == `function` && !n$13(n)) return r;
	};
	S$6(d, `triggerEvent`, (...e) => {
		let [t, n, r] = e, i = m(`triggerEvent`);
		i && typeof i.triggerEvent == `function` && (e.length >= 3 ? i.triggerEvent(t, n, r) : i.triggerEvent(t, n));
	}), S$6(d, `createSelectorQuery`, () => {
		let e = m(`createSelectorQuery`);
		if (e && typeof e.createSelectorQuery == `function`) return e.createSelectorQuery();
		let t = f$15();
		if (!o$22(`globalCreateSelectorQuery`) || !t || typeof t.createSelectorQuery != `function`) return;
		let n = t.createSelectorQuery();
		if (!n || !m$15().selectorQueryScopeByIn || typeof n.in != `function`) return n;
		let i = x$5(l, r, `setData`) ?? r;
		return n.in(i);
	}), S$6(d, `createIntersectionObserver`, (e) => {
		let t = m(`createIntersectionObserver`);
		if (t && typeof t.createIntersectionObserver == `function`) return t.createIntersectionObserver(e ?? {});
		let n = f$15();
		if (!o$22(`globalCreateIntersectionObserver`) || !n || typeof n.createIntersectionObserver != `function`) return;
		let i = x$5(l, r, `setData`) ?? r;
		return m$15().intersectionObserverScopeByParameter ? n.createIntersectionObserver(i, e ?? {}) : n.createIntersectionObserver(e ?? {});
	}), S$6(d, `setData`, (e, t) => {
		let n = m(`setData`);
		if (n && typeof n.setData == `function`) return n.setData(e, t);
		let r = l?.adapter, i = typeof r?.setData == `function` ? r.setData(e) : void 0;
		return typeof t == `function` && t(), i;
	}), S$6(d, `setUpdatePerformanceListener`, (e) => {
		let t = m(`setUpdatePerformanceListener`);
		if (t && typeof t.setUpdatePerformanceListener == `function`) return t.setUpdatePerformanceListener(e);
	});
	let h = b$5(new Proxy(d, {
		get(e, t, n) {
			if (Reflect.has(e, t)) return Reflect.get(e, t, n);
			if (t === `$el`) return x$5(l, r, `setData`) ?? r;
			if (t === `renderRoot` || t === `shadowRoot`) return (x$5(l, r, `setData`) ?? r)[t];
			let i = p(t);
			if (i.found) return i.value;
			let a = r[t];
			return typeof a == `function` ? a.bind(r) : a;
		},
		has(e, t) {
			return Reflect.has(e, t) || p(t).found || t in r;
		},
		set(e, t, n) {
			return Reflect.has(e, t) ? (e[t] = n, !0) : (r[t] = n, !0);
		}
	}));
	try {
		Object.defineProperty(r, WEVU_SETUP_CONTEXT_INSTANCE_KEY, {
			value: h,
			configurable: !0,
			enumerable: !1,
			writable: !0
		});
	} catch {
		r[WEVU_SETUP_CONTEXT_INSTANCE_KEY] = h;
	}
	return h;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/runtimeInstance/methodBridge.mjs
function a$10(e) {
	return !e || typeof e != `object` ? !1 : typeof e.triggerEvent == `function` || typeof e.createSelectorQuery == `function` || typeof e.createIntersectionObserver == `function` || typeof e.setData == `function`;
}
function o$10(e, t, n) {
	let i = t?.[n];
	if (typeof i != `function`) return !1;
	if (n$13(i)) return !0;
	let a = e?.proxy;
	return typeof a?.[n] == `function` && i === a[n];
}
function s$11(e, n) {
	if (!e || !a$10(n) || n === e.proxy) return;
	let r = n;
	if (o$10(e, r, `triggerEvent`) || o$10(e, r, `createSelectorQuery`) || o$10(e, r, `createIntersectionObserver`) || o$10(e, r, `setData`)) return;
	let i = e.state;
	if (i && typeof i == `object`) try {
		Object.defineProperty(i, WEVU_NATIVE_INSTANCE_KEY, {
			value: r,
			configurable: !0,
			enumerable: !1,
			writable: !0
		});
	} catch {
		i[WEVU_NATIVE_INSTANCE_KEY] = r;
	}
}
function c$10(t, r) {
	try {
		let a = r.methods, o = Reflect.get(t, WEVU_HOST_INSTALL_METHOD_KEY), c = typeof o == `function` ? {} : void 0;
		for (let e of Object.keys(a)) if (!p$12.includes(e) && (c || typeof t[e] != `function`)) {
			let r = function(...r) {
				let i = this["$wevu"] ?? t["$wevu"];
				s$11(i, this);
				let a = i?.methods?.[e];
				if (typeof a == `function`) return a.apply(i.proxy, r);
			};
			c ? c[e] = r : t[e] = r;
		}
		typeof o == `function` && o.call(t, c);
	} catch {}
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/runtimeInstance/nativeDeclaration.mjs
var n$7 = /* @__PURE__ */ Symbol(`address`);
var r$4 = /* @__PURE__ */ Symbol(`registration`);
var i$9 = /* @__PURE__ */ Symbol(`index`);
function a$9(e) {
	return Array.isArray(e) && e.length === 2 && typeof e[0] == `string` && e[0] !== `` && typeof e[1] == `string` ? e : void 0;
}
function o$9(t) {
	return t[n$7] === void 0 ? a$9(t.properties?.[WEVU_NATIVE_DECLARATION_ADDRESS_PROP]) : t[n$7] ?? void 0;
}
function s$10(e) {
	let { owner: t, target: n, selfKey: a } = e;
	t[i$9]?.get(a) === e && t[i$9]?.delete(a), n[r$4] === e && delete n[r$4];
}
function c$9(e) {
	let { owner: t, target: n, selfKey: a } = e, o = t[i$9] ?? (t[i$9] = /* @__PURE__ */ new Map()), c = o.get(a);
	c && c !== e && s$10(c), o.set(a, e), n[r$4] = e;
}
function l$8(e, t) {
	let i = a$9(t);
	e[n$7] = i ?? null;
	let o = e[r$4];
	o && o.selfKey !== i?.[0] && (s$10(o), i && (o.selfKey = i[0], c$9(o)));
}
function u$11(e, t) {
	return t ? e[i$9]?.get(t)?.target : e;
}
function d$10(e) {
	typeof e.detail?.register == `function` && e.detail.register(this);
}
function f$10(e) {
	let n = o$9(e);
	if (!n || typeof e.triggerEvent != `function`) return;
	let i;
	return e.triggerEvent(WEVU_NATIVE_DECLARATION_EVENT, { register(t) {
		if (t === e) return;
		let a = e[r$4];
		a && s$10(a), c$9({
			owner: t,
			target: e,
			selfKey: n[0]
		}), i = u$11(t, n[1]);
	} }, {
		bubbles: !1,
		composed: !1
	}), i;
}
function p$11(e, t = !1) {
	let a = e[r$4];
	if (a && s$10(a), t) return;
	let o = e[i$9];
	if (o) {
		for (let e of o.values()) s$10(e);
		delete e[i$9];
	}
	delete e[n$7];
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/runtimeInstance/provideContext.mjs
function f$9(e) {
	return !!(e && typeof e == `object` && e.__wevu && e["__wevuProvides"]);
}
function p$10(e) {
	let n = e.currentTarget?.dataset?.[WEVU_NATIVE_SLOT_PARENT_DATASET_KEY], r = typeof n == `string` ? u$11(this, n) : this;
	f$9(r) && typeof e.detail?.resolve == `function` && e.detail.resolve(r);
}
function m$9(e) {
	let t = e.selectOwnerComponent;
	if (typeof t == `function`) try {
		let n = t.call(e);
		if (n && n !== e && typeof n == `object` && n.__wevu) return n;
	} catch {}
}
function h$8(t) {
	if (t["__wevuNativeSlotContext"] !== !0 || typeof t.triggerEvent != `function`) return;
	let i, a = { resolve(e) {
		if (e !== t && f$9(e) && e !== i) {
			if (!i) i = e;
			else for (let t = e[WEVU_PARENT_INSTANCE_KEY]; t; t = t[WEVU_PARENT_INSTANCE_KEY]) if (t === i) {
				i = e;
				return;
			}
		}
	} }, o = f$10(t);
	return o && a.resolve(o), t.triggerEvent(WEVU_NATIVE_SLOT_PARENT_EVENT, a, {
		bubbles: !0,
		composed: !0
	}), i;
}
function g$8(e, t, n) {
	if (t$5(e)) return;
	if (t) {
		let t = h$8(e);
		if (t) return t;
	}
	let i = e[WEVU_PARENT_INSTANCE_KEY];
	if (i && typeof i == `object`) return i;
	if (n !== e && f$9(n)) return n;
	let a = m$9(e);
	if (a) return a;
	let c = s$20(), l = c[c.length - 1];
	if (l && l !== e && typeof l == `object` && l.__wevu) return l;
}
function _$8(e) {
	if (!t$5(e)) return;
	let t = s$20(), n = t[t.length - 1];
	n && n !== e && typeof n == `object` && n.__wevu && h$10(e, n);
}
function v$5(e, t, n = !1, r) {
	let i = g$8(e, n, r);
	e[WEVU_RUNTIME_APP_KEY] = t, p$13(e, t, i), _$8(e);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/define/setupResult.mjs
function i$8(e) {
	if (Object.prototype.toString.call(e) !== `[object Object]`) return !1;
	let t = Object.getPrototypeOf(e);
	return t === null || t === Object.prototype;
}
function a$8(n) {
	return typeof n != `object` || !n || s$18(n) || F$1(n) || Array.isArray(n) ? !0 : i$8(n);
}
function o$8(e, t) {
	if (!t) return e;
	for (let n of Object.keys(t)) {
		let r = Object.getOwnPropertyDescriptor(t, n);
		typeof r?.get == `function` && typeof r.set == `function` ? Object.defineProperty(e, n, r) : Object.defineProperty(e, n, {
			configurable: !0,
			enumerable: !0,
			value: t[n],
			writable: !0
		});
	}
	return e;
}
function s$9(e, t, n) {
	let r = Object.getOwnPropertyDescriptor(t, n);
	return typeof r?.get != `function` || typeof r.set != `function` ? !1 : (Object.defineProperty(e, n, r), !0);
}
function c$8(t, i, o) {
	let c = t?.methods ?? Object.create(null), l = t?.state ?? Object.create(null), u = t?.setupState ?? Object.create(null), d = F$1(l) ? s$21(l) : l, f = F$1(u) ? s$21(u) : u, p = !1;
	if (t && !t.methods) try {
		t.methods = c;
	} catch {}
	if (t && !t.state) try {
		t.state = l;
	} catch {}
	if (t && !t.setupState) try {
		t.setupState = u;
	} catch {}
	Object.keys(o).forEach((e) => {
		let n = o[e], u = s$9(f, o, e);
		if (typeof n == `function` && !u) {
			let r = (...e) => n.apply(t?.proxy ?? t, e);
			c[e] = r, l[e] = r, f[e] = r, p = !0;
		} else {
			if (s$16(n) && t?.__wevu_trackSetupReactiveKey?.(e), l[e] = n, n === i || !a$8(n)) try {
				Object.defineProperty(d, e, {
					value: n,
					configurable: !0,
					enumerable: !1,
					writable: !0
				});
			} catch {}
			u || (f[e] = n);
		}
	}), t && (t.methods = t.methods ?? c, t.state = t.state ?? l, p && t.__wevu_touchSetupMethodsVersion?.());
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/setup.mjs
function e$5(e, t, n) {
	if (typeof e != `function`) return;
	let r = n?.runtime ?? {
		methods: Object.create(null),
		state: {},
		setupState: {},
		proxy: {},
		watch: () => () => {},
		bindModel: () => {}
	};
	return n && (n.runtime = r), e(t, {
		...n ?? {},
		runtime: r
	});
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/runtimeInstance/utils.mjs
function l$7(e, n) {
	try {
		Object.defineProperty(e, WEVU_PROPS_KEY, {
			value: n,
			configurable: !0,
			enumerable: !1,
			writable: !1
		});
	} catch {
		e[WEVU_PROPS_KEY] = n;
	}
}
function u$10(e, t) {
	try {
		Object.defineProperty(e, WEVU_SETUP_STATE_KEY, {
			value: t,
			configurable: !0,
			enumerable: !1,
			writable: !1
		});
	} catch {
		e[WEVU_SETUP_STATE_KEY] = t;
	}
}
function d$9(t, n) {
	try {
		Object.defineProperty(t, WEVU_NATIVE_INSTANCE_KEY, {
			value: n,
			configurable: !0,
			enumerable: !1,
			writable: !0
		});
	} catch {
		t[WEVU_NATIVE_INSTANCE_KEY] = n;
	}
}
function f$8(e, t) {
	try {
		Object.defineProperty(e, WEVU_RUNTIME_KEY, {
			value: t,
			configurable: !0,
			enumerable: !1,
			writable: !0
		});
	} catch {
		e[WEVU_RUNTIME_KEY] = t;
	}
}
function p$9(e, t) {
	try {
		Object.defineProperty(e, "instance", {
			value: t,
			configurable: !0,
			enumerable: !1,
			writable: !0
		});
	} catch {
		try {
			e.instance = t;
		} catch {}
	}
}
function m$8(e) {
	let t = e[WEVU_SETUP_CONTEXT_INSTANCE_KEY], n = t && typeof t.setData == `function` ? t.setData : void 0;
	if (typeof n == `function` && !n$13(n)) return n;
	let r = e.setData;
	if (typeof r == `function` && !n$13(r)) return r;
}
function h$7(e) {
	let t = e.route;
	if (typeof t == `string` && t) return t;
	let n = e.is;
	return typeof n == `string` && n ? n : `unknown`;
}
function g$7(e, t, n, r) {
	try {
		return r ? t.call(e, n, r) : t.call(e, n);
	} catch (t) {
		let n = h$7(e);
		throw Error(`[wevu] setData failed (${n}): ${t instanceof Error ? t.message : String(t)}`);
	}
}
function _$7(e, t, n) {
	let r = n ? new Set(n) : void 0, i = Object.keys(e);
	for (let n of i) if (!i$19(t, n) || r && !r.has(n)) try {
		delete e[n];
	} catch {}
	let a = n ?? Object.keys(t);
	for (let n of a) i$19(t, n) && (e[n] = t[n]);
}
function v$4(e, r, i = e.properties || {}) {
	let a = r && typeof r == `object` ? r[WEVU_PROPS_KEY] : void 0, s = a && typeof a == `object` ? a : f$16({});
	_$7(s, i, Array.isArray(e["__wevuPropKeys"]) ? e[WEVU_PROP_KEYS_KEY] : void 0), r && typeof r == `object` && l$7(r, s);
	try {
		Object.defineProperty(e, WEVU_PROPS_KEY, {
			value: s,
			configurable: !0,
			enumerable: !1,
			writable: !0
		});
	} catch {
		e[WEVU_PROPS_KEY] = s;
	}
	return s;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/runtimeInstance/setupPhase.mjs
var b$4 = 0;
function x$4(e, t) {
	let n, r = e, i = {
		proxy: {
			configurable: !0,
			enumerable: !1,
			value: t,
			writable: !1
		},
		$: {
			configurable: !0,
			enumerable: !1,
			value: e,
			writable: !1
		},
		uid: {
			configurable: !0,
			enumerable: !1,
			value: ++b$4,
			writable: !1
		},
		exposed: {
			configurable: !0,
			enumerable: !1,
			get: () => n
		}
	};
	for (let [e, t] of Object.entries(i)) try {
		Object.defineProperty(r, e, t);
	} catch {
		`value` in t && (r[e] = t.value);
	}
	let a = {
		$: {
			configurable: !0,
			enumerable: !1,
			value: e,
			writable: !1
		},
		$el: {
			configurable: !0,
			enumerable: !1,
			value: e,
			writable: !1
		}
	};
	for (let [e, n] of Object.entries(a)) try {
		Object.defineProperty(t, e, n);
	} catch {
		t[e] = n.value;
	}
	return (e) => {
		n = e;
	};
}
function S$5(e) {
	return e.startsWith(`__wv_`);
}
function C$4(b) {
	let { target: C, runtime: w, runtimeWithDefaults: T, runtimeState: E, runtimeProxy: D, setup: O } = b, A = v$4(C, E, C.properties || {}), j = f$16(Object.create(null)), M = new Set(Array.isArray(C["__wevuPropKeys"]) ? C[WEVU_PROP_KEYS_KEY] : []), N = (e) => typeof E == `object` && !!E && i$19(E, e);
	(() => {
		let e = C.properties && typeof C.properties == `object` ? C.properties : void 0;
		for (let t of Object.keys(j)) (!e || !i$19(e, t) || S$5(t) || M.has(t) || N(t)) && delete j[t];
		if (e) for (let [t, n] of Object.entries(e)) S$5(t) || M.has(t) || N(t) || (j[t] = n);
	})();
	try {
		Object.defineProperty(C, WEVU_ATTRS_KEY, {
			value: j,
			configurable: !0,
			enumerable: !1,
			writable: !1
		});
	} catch {
		C[WEVU_ATTRS_KEY] = j;
	}
	let P = C$5(C, T), F = x$4(C, P), I = v$6(E, A);
	u$10(E, T.setupState ?? Object.create(null));
	let R = b$5({
		props: A,
		runtime: T,
		state: E,
		proxy: D,
		bindModel: w.bindModel.bind(T),
		watch: w.watch.bind(T),
		instance: P,
		emit: (e, ...t) => {
			let { detail: n, options: r } = i$16(t), i = r$10(e);
			P.triggerEvent(i, n, r);
		},
		expose: (e) => {
			C[WEVU_EXPOSED_KEY] = e, F(e);
		},
		attrs: j,
		slots: I
	}), z = x$6(!0), B = s$19(), V = l$17(), H = () => {
		s$19() === C && l$17() === R && (u$19(V), c$20(B));
	};
	C[WEVU_EFFECT_SCOPE_KEY] = z, c$20(C), u$19(R);
	try {
		let e = z.run(() => e$5(O, A, R));
		e && typeof e == `object` && c$8(T, C, e);
	} finally {
		H();
	}
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/runtimeInstance/setupSnapshot.mjs
function t$4(e) {
	return !!e && typeof e == `object` && !Array.isArray(e);
}
function n$6(r, i, a) {
	if (Array.isArray(r) && Array.isArray(i)) {
		r.splice(0, r.length, ...i);
		return;
	}
	if (!t$4(r) || !t$4(i)) return;
	let o = t$4(a) ? a : void 0;
	for (let e of Object.keys(o ?? {})) typeof o?.[e] != `function` && typeof r[e] != `function` && !Object.prototype.hasOwnProperty.call(i, e) && delete r[e];
	for (let [a, s] of Object.entries(i)) typeof r[a] != `function` && (s$18(r[a]) ? r[a].value = s : t$4(r[a]) && t$4(s) || Array.isArray(r[a]) && Array.isArray(s) ? n$6(r[a], s, o?.[a]) : r[a] = s);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/watch.mjs
function e$4(t, n, r) {
	if (typeof t == `function`) return {
		handler: t.bind(n.proxy),
		options: {}
	};
	if (typeof t == `string`) {
		let e = n.methods?.[t] ?? r[t];
		return typeof e == `function` ? {
			handler: e.bind(n.proxy),
			options: {}
		} : void 0;
	}
	if (!t || typeof t != `object`) return;
	let i = e$4(t.handler, n, r);
	if (!i) return;
	let a = { ...i.options };
	return t.immediate !== void 0 && (a.immediate = t.immediate), t.deep !== void 0 && (a.deep = t.deep), {
		handler: i.handler,
		options: a
	};
}
function t$3(e, t) {
	let n = t.split(`.`).map((e) => e.trim()).filter(Boolean);
	return n.length ? () => {
		let t = e;
		for (let e of n) {
			if (t == null) return t;
			t = t[e];
		}
		return t;
	} : () => e;
}
function n$5(n, r, i) {
	let a = [], o = n.proxy;
	for (let [s, c] of Object.entries(r)) {
		let r = e$4(c, n, i);
		if (!r) continue;
		let l = t$3(o, s), u = n.watch(l, r.handler, r.options);
		a.push(u);
	}
	return a;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/runtimeInstance.mjs
var O$1 = /* @__PURE__ */ new WeakMap();
function k$2(e, t = /* @__PURE__ */ new WeakMap()) {
	if (!e || typeof e != `object`) return e;
	if (t.has(e)) return t.get(e);
	if (Array.isArray(e)) {
		let n = [];
		t.set(e, n);
		for (let r of e) n.push(k$2(r, t));
		return n;
	}
	let n = {};
	t.set(e, n);
	for (let [r, i] of Object.entries(e)) n[r] = k$2(i, t);
	return n;
}
function _e(e, t) {
	let n = e ?? {};
	for (let [e, r] of Object.entries(t)) {
		let t;
		for (let r of Object.keys(n)) if (e.startsWith(`${r}.`)) {
			t = r;
			break;
		}
		if (t) {
			let i = { value: n[t] };
			l$11(i, `value.${e.slice(t.length + 1)}`, r, `set`, {
				cloneValue: !1,
				clonedParents: /* @__PURE__ */ new WeakSet()
			}), n[t] = i.value;
			continue;
		}
		let i = `${e}.`;
		for (let e of Object.keys(n)) e.startsWith(i) && delete n[e];
		n[e] = r;
	}
	return n;
}
function ve(e, t, n) {
	let r = e.data;
	if ((!r || typeof r != `object`) && (!n || !Object.keys(n).length)) return;
	let i = Array.isArray(t) && t.length ? new Set(t) : void 0, a = {};
	if (r && typeof r == `object`) for (let [e, t] of Object.entries(r)) i?.has(e) || (a[e] = k$2(t));
	if (n) for (let [e, t] of Object.entries(n)) i?.has(e) || (a[e] = k$2(t));
	return a;
}
function ye(e) {
	return !!e?.__wevuHasTemplateRuntimeBindings;
}
function A$2(e, t, n, r, i) {
	if (e.__wevu) return e.__wevu;
	try {
		return j(e, t, n, r, i);
	} catch (t) {
		try {
			L(e, { skipHooks: !0 });
		} catch {}
		throw t;
	}
}
function j(t, n, r, a, o) {
	let c = n.__wevuSetDataOptions, u = ye(n) ? a$16(`scopedSlots`, `mountRuntimeInstance(scoped-slot bindings)`) : void 0, f = u?.prepareMount(t), p = t.__wevuTemplateRefs;
	Array.isArray(p) && p.length && a$16(`templateRefs`, `mountRuntimeInstance(template refs)`);
	let ee = o$17(c?.highFrequencyWarning) ? a$16(`setDataHighFrequencyWarning`, `mountRuntimeInstance(setData.highFrequencyWarning)`) : void 0;
	v$5(t, n, o?.attached, o?.layoutParent), b$5(t);
	let _ = !!c?.suspendWhenHidden, v = typeof t.route == `string` && t.route ? `page:${t.route}` : typeof t.is == `string` && t.is ? `component:${t.is}` : `unknown-target`, y = ee?.createMonitor({
		option: c?.highFrequencyWarning,
		targetLabel: v,
		isInPageScrollHook: () => Number(t["__wevuPageScrollHookDepth"] ?? 0) > 0
	}), C = !0, w = !o?.deferSetData, T = !1, E = 0, A, j, M, N, P = [], F = !(WEVU_HOST_COMMIT_PROMISE_KEY in t), I = 0, L = !1, R, z, B, V, H = () => {
		I || A || z || (L = !1, R = void 0);
	}, U = () => {
		I || A || (L ? V?.(R) : B?.(), z = void 0, B = void 0, V = void 0);
	}, be = () => {
		F && (I += 1);
	}, W = (e = `committed`, t) => {
		F && !T && (e === `failed` && !L && (L = !0, R = t), --I, U());
	}, xe = (e) => W(`failed`, e);
	F && Object.defineProperty(t, "__wevuHostCommitPromise", {
		configurable: !0,
		enumerable: !1,
		get: () => !I && !A ? L ? Promise.reject(R) : void 0 : (z ?? (z = new Promise((e, t) => {
			B = e, V = t;
		})), z)
	});
	let G = () => {
		f && r$11.scopedSlots?.refresh(t, f);
	}, K = () => {
		if (T) return;
		let e = t.__wevuTemplateRefs;
		!r$11.templateRefs && (!Array.isArray(e) || !e.length) ? F && W() : a$16(`templateRefs`, `mountRuntimeInstance(template ref completion)`).schedule(t, F ? W : void 0, t, F ? xe : void 0);
	}, Se = () => {
		f && u?.syncNativeOwnerId(t, f);
	}, Ce = (e, t) => {
		let n = {
			settle: e,
			next: void 0
		};
		M ? M.next = n : j = n, M = n, t && (N ?? (N = [])).push(t);
	}, q = (e, t, n) => {
		let r = e, i = !0;
		for (; r;) {
			let e = r.next;
			r.next = void 0, t === `failed` && !i ? r.settle(`abandoned`) : r.settle(t, n), r = e, i = !1;
		}
	}, we = (e, n, r) => {
		let i = E;
		be(), G(), o$13({
			observer: r,
			invoke: (n) => {
				let i = m$8(t);
				if (!i) n();
				else return r && i$13(r, e), g$7(t, i, e, n);
			},
			completion: `callback`,
			settle: (e, t) => {
				if (!(T || i !== E)) {
					if (e !== `committed`) W(e, t), n(e, t);
					else {
						try {
							n(e, t);
						} catch (e) {
							throw W(`failed`, e), e;
						}
						K();
					}
				}
			}
		});
	}, Te = () => {
		if (!A) return;
		let e = A, t = j, n = P;
		A = void 0, j = void 0, M = void 0, P = [];
		let r = N;
		N = void 0, we(e, (e, r) => {
			if (e === `committed`) try {
				for (let e of n) e();
			} finally {
				q(t, e, r);
			}
			else q(t, e, r);
		}, r && {
			dispatch: (e) => r.forEach((t) => t.dispatch(e)),
			returned: (e) => r.forEach((t) => t.returned(e)),
			complete: (e) => r.forEach((t) => t.complete(e))
		});
	}, Ee = () => {
		N = void 0;
		let e = j;
		A = void 0, j = void 0, M = void 0, P = [], q(e, `abandoned`), U();
	}, De = (e) => {
		H(), A = _e(A, e);
	}, J = {
		setData(e, n) {
			if (y?.(), !w || _ && !C) {
				De(e), n && P.push(n), G();
				return;
			}
			G(), H(), be();
			let r = m$8(t);
			if (!r) {
				try {
					n?.();
				} catch (e) {
					throw W(`failed`, e), e;
				}
				K();
				return;
			}
			let i = !0, a = !1, o = !1, s = !1, c = (e) => {
				s || (s = !0, W(`failed`, e));
			}, l = () => {
				s || (s = !0, K());
			}, u = () => {
				try {
					n?.();
				} catch (e) {
					throw c(e), e;
				}
				i ? a = !0 : o || l();
			}, d;
			try {
				d = g$7(t, r, e, u);
			} catch (e) {
				throw c(e), e;
			}
			return i = !1, o = !!(d && typeof d.then == `function`), d && typeof d.then == `function` ? d.then(() => {
				l();
			}, (e) => {
				throw c(e), e;
			}) : (a && l(), d);
		},
		__wevu_dispatchSetData(e, t, n) {
			y?.(), T ? t(`abandoned`) : !w || _ && !C ? (De(e), Ce(t, n), G()) : (H(), we(e, t, n));
		},
		__wevu_enableSetData(e = !1) {
			w = !0, e ? Ee() : Te();
		},
		__wevu_setVisibility(e) {
			C = e, C && w && Te();
		},
		__wevu_disposeSetData() {
			T || (T = !0, E += 1, A = void 0, j = void 0, M = void 0, P = [], I = 0, L = !1, R = void 0, U(), F && Reflect.deleteProperty(t, "__wevuHostCommitPromise"));
		}
	};
	Object.defineProperty(J, "__wevu_reportSetDataError", {
		configurable: !0,
		enumerable: !1,
		value: (e) => {
			v$7(t, `onError`, [e]);
		},
		writable: !1
	}), Object.defineProperty(J, "__wevu_targetLabel", {
		configurable: !0,
		enumerable: !1,
		value: v,
		writable: !1
	});
	let Y = t.properties;
	Y && typeof Y == `object` && Object.defineProperty(J, "__wevu_initialProps", {
		configurable: !0,
		enumerable: !1,
		value: Y,
		writable: !1
	}), Array.isArray(o?.snapshotOmitKeys) && o.snapshotOmitKeys.length && Object.defineProperty(J, "__wevu_snapshotOmitKeys", {
		configurable: !0,
		enumerable: !1,
		value: o.snapshotOmitKeys,
		writable: !1
	});
	let X = ve(t, o?.snapshotOmitKeys);
	X && Object.keys(X).length && Object.defineProperty(J, "__wevu_initialSnapshot", {
		configurable: !0,
		enumerable: !1,
		value: X,
		writable: !1
	}), f && Object.defineProperty(J, "__wevu_initialState", {
		configurable: !0,
		enumerable: !1,
		value: { ["__wvOwnerId"]: f.ownerId },
		writable: !1
	}), (o?.deferSetData || a || Y && typeof Y == `object` && Object.keys(Y).length > 0) && Object.defineProperty(J, "__wevu_deferInitialSnapshot", {
		configurable: !0,
		enumerable: !1,
		value: !0,
		writable: !1
	});
	let Z = n.mount(J);
	p$9(Z, t);
	let Oe = Z?.proxy ?? {}, Q = Z?.state ?? {}, ke = Z?.setupState ?? Object.create(null);
	Q && typeof Q == `object` && (f$8(Q, Z), d$9(Q, t));
	let Ae = Z?.computed ?? Object.create(null);
	if (!Z?.methods) try {
		Z.methods = Object.create(null);
	} catch {}
	let je = Z?.methods ?? Object.create(null), Me = Z?.watch ?? (() => y$6()), Ne = Z?.bindModel ?? (() => {}), $ = {
		...Z ?? {},
		state: Q,
		setupState: ke,
		proxy: Oe,
		methods: je,
		computed: Ae,
		watch: Me,
		bindModel: Ne,
		snapshot: Z?.snapshot ?? (() => Object.create(null)),
		unmount: Z?.unmount ?? (() => {})
	};
	Object.defineProperty($, "__wevu_initialRuntimeSnapshot", {
		configurable: !0,
		enumerable: !1,
		value: k$2(Q),
		writable: !1
	});
	let Pe = $, Fe = {
		__wevu_flushSetupSnapshotSync: Z.__wevu_flushSetupSnapshotSync,
		__wevu_touchSetupMethodsVersion: Z.__wevu_touchSetupMethodsVersion,
		__wevu_trackSetupReactiveKey: Z.__wevu_trackSetupReactiveKey,
		__wevu_cloneDispatchedSnapshot: Z.__wevu_cloneDispatchedSnapshot,
		[WEVU_PROPS_DERIVED_KEYS_KEY]: Z[WEVU_PROPS_DERIVED_KEYS_KEY]
	};
	for (let [e, t] of Object.entries(Fe)) t && Object.defineProperty($, e, {
		configurable: !0,
		enumerable: !1,
		value: t,
		writable: !0
	});
	Object.defineProperty(t, WEVU_PUBLIC_RUNTIME_KEY, {
		value: $,
		configurable: !0,
		enumerable: !1,
		writable: !1
	}), t.__wevu = $;
	v$6(Q, v$4(t, Q)), f && u?.attachMount(t, $, f, !!o?.deferSetData), Se(), a && C$4({
		target: t,
		runtime: Z,
		runtimeWithDefaults: $,
		runtimeState: Q,
		runtimeProxy: Oe,
		setup: a
	});
	let Le = r ? n$5($, r, t) : [];
	if (Le.length && (t["__wevuWatchStops"] = Le), a) o?.deferSetData || Pe.__wevu_flushSetupSnapshotSync?.(), o?.deferSetData || G();
	else !o?.deferSetData && t.properties && typeof t.properties == `object` && Object.keys(t.properties).length > 0 && (Pe.__wevu_flushSetupSnapshotSync?.(), G());
	return c$10(t, Z), Z;
}
function M(e, t, n) {
	for (let e of Reflect.ownKeys(t)) Reflect.has(n, e) || Reflect.getOwnPropertyDescriptor(t, e)?.configurable && Reflect.deleteProperty(t, e);
	for (let e of Reflect.ownKeys(n)) {
		let r = Reflect.getOwnPropertyDescriptor(n, e);
		if (r) try {
			Reflect.defineProperty(t, e, r);
		} catch {
			try {
				t[e] = n[e];
			} catch {}
		}
	}
	f$8(t.state, t);
	let r = O$1.get(n);
	return r && O$1.set(t, r), e.__wevu = t, Object.defineProperty(e, WEVU_PUBLIC_RUNTIME_KEY, {
		value: t,
		configurable: !0,
		enumerable: !1,
		writable: !1
	}), t;
}
function N(e, t, n) {
	let r = e.state, i = e.setupState, a = {};
	for (let e of Object.keys(t ?? {})) {
		if (!Object.prototype.hasOwnProperty.call(r, e)) continue;
		let t = i?.[e];
		(!i || !Object.prototype.hasOwnProperty.call(i, e) || s$18(t) || F$1(t)) && (a[e] = n && Object.prototype.hasOwnProperty.call(n, e) ? k$2(n[e]) : k$2(s$18(t) ? t.value : r[e]));
	}
	return a;
}
function P$1(e, t) {
	let n = e.__wevu, r = n?.state, i = n?.setupState, a = t?.nativeData ?? e.data;
	if (!r || typeof r != `object` || !a || typeof a != `object`) return;
	let o = n?.__wevu_initialRuntimeSnapshot;
	for (let [e, n] of Object.entries(a)) if (e && e !== `undefined` && Object.prototype.hasOwnProperty.call(r, e)) try {
		let a = i?.[e], s = k$2(n);
		if (i && Object.prototype.hasOwnProperty.call(i, e) && (!t?.includeSetupState || !s$18(a) && !F$1(a)) || !t?.includeSetupState && o && Object.prototype.hasOwnProperty.call(o, e) && !c$13(r[e], o[e], 20, { keys: 1e4 }) || !t?.includeSetupState && o && !Object.prototype.hasOwnProperty.call(o, e)) continue;
		if (s$18(a)) {
			a.value = s;
			continue;
		}
		if (F$1(a) && s && typeof s == `object`) {
			n$6(a, s, t?.initialSetupState?.[e]);
			continue;
		}
		r[e] = s;
	} catch {}
}
function F(e, t) {
	let n = e.__wevu?.adapter;
	P$1(e, { includeSetupState: t?.rehydrateSetupState }), n?.__wevu_enableSetData?.(!0), e.__wevu?.__wevu_flushSetupSnapshotSync?.();
}
function I(e, t) {
	(e.__wevu?.adapter)?.__wevu_setVisibility?.(t);
}
function L(e, i) {
	let s = e.__wevu, l = e[WEVU_WATCH_STOPS_KEY], m = e[WEVU_EFFECT_SCOPE_KEY];
	e$6([
		() => {
			if (!i?.skipHooks && s && e["__wevuHooks"]?.["__wevuOnBeforeUnmount"]) {
				if (m?.active) m.run(() => v$7(e, WEVU_ON_BEFORE_UNMOUNT_HOOK));
				else {
					let t = x$6(!0);
					e$6([() => t.run(() => v$7(e, WEVU_ON_BEFORE_UNMOUNT_HOOK)), () => t.stop()]);
				}
			}
		},
		...e["__wevuNativeSlotContext"] === !0 ? [() => p$11(e, i?.preserveNativeDeclarationChildren)] : [],
		() => r$11.scopedSlots?.teardown(e),
		() => {
			Array.isArray(e.__wevuTemplateRefs) && e.__wevuTemplateRefs.length > 0 && a$16(`templateRefs`, `teardownRuntimeInstance(template refs)`).clear(e);
		},
		() => {
			!i?.skipHooks && s && e["__wevuHooks"] && v$7(e, `onUnload`, []);
		},
		() => {
			e["__wevuHooks"] && (e["__wevuHooks"] = void 0);
		},
		() => {
			if (Array.isArray(l)) for (let e of l) try {
				e();
			} catch {}
		},
		() => {
			e[WEVU_WATCH_STOPS_KEY] = void 0;
		},
		() => {
			m?.stop();
		},
		() => {
			e[WEVU_EFFECT_SCOPE_KEY] = void 0;
		},
		() => s?.unmount(),
		() => {
			(s?.adapter)?.__wevu_disposeSetData?.();
		},
		() => {
			delete e[WEVU_SETUP_CONTEXT_INSTANCE_KEY], delete e[WEVU_EXPOSED_KEY];
		},
		() => {
			delete e.__wevu;
		},
		() => {
			"$wevu" in e && delete e["$wevu"];
		},
		() => {
			delete e[WEVU_PARENT_INSTANCE_KEY];
		},
		() => {
			delete e[WEVU_PROVIDES_KEY];
		},
		() => {
			delete e[WEVU_RUNTIME_APP_KEY];
		}
	]);
}
function R(e, t, n, r, i) {
	let a = e.__wevu, o = a ? O$1.get(a) : void 0, s = a ? N(a, e.data, i?.stateSnapshot) : void 0, l = e[WEVU_PARENT_INSTANCE_KEY], u = l && t$5(l) ? l : void 0;
	L(e, {
		skipHooks: !0,
		preserveNativeDeclarationChildren: !0
	});
	let d = A$2(e, t, n, r, {
		deferSetData: !0,
		snapshotOmitKeys: i?.snapshotOmitKeys,
		attached: i?.attached,
		layoutParent: u
	}), f = s ?? (i?.stateSnapshot ? N(d, i.stateSnapshot, i.stateSnapshot) : void 0);
	if (f) {
		let t = e.data;
		t && typeof t == `object` && Object.assign(t, k$2(f)), P$1(e, {
			includeSetupState: !0,
			nativeData: f,
			initialSetupState: o
		});
	}
	return !a || a === d ? d : M(e, a, d);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/app.mjs
var l$6 = `__wevuAppGlobalListeners`;
var u$9 = `__wevuOnMemoryWarningListener`;
function d$8(n) {
	let r = !!n[WEVU_HOOKS_KEY]?.onMemoryWarning;
	if (!o$22(`appMemoryWarningListener`)) {
		delete n[u$9];
		return;
	}
	let i = f$15(), a = i?.onMemoryWarning, c = i?.offMemoryWarning;
	if (typeof a != `function`) return;
	let l = n[u$9];
	if (typeof l == `function` && typeof c == `function`) try {
		c(l);
	} catch {}
	if (!r) {
		delete n[u$9];
		return;
	}
	let d = (e) => {
		v$7(n, `onMemoryWarning`, [e]);
	};
	n[u$9] = d, a(d);
}
function f$7(n, r) {
	var i;
	let { hookName: a, onApiName: c, offApiName: u, capabilityName: d, userHandler: f } = r, p = !!n[WEVU_HOOKS_KEY]?.[a], m = (i = n)[l$6] ?? (i[l$6] = Object.create(null)), h = m[a];
	if (!o$22(d)) {
		delete m[a], delete n[a];
		return;
	}
	let g = f$15(), _ = g?.[c], v = g?.[u];
	if (typeof h == `function` && typeof v == `function`) try {
		v(h);
	} catch {}
	if (!p && typeof f != `function`) {
		delete m[a];
		return;
	}
	let y = (...e) => {
		v$7(n, a, e), typeof f == `function` && f.apply(n, e);
	};
	n[a] = y, m[a] = y, typeof _ == `function` && _(y);
}
function p$8(e, t) {
	f$7(e, {
		hookName: `onError`,
		onApiName: `onError`,
		offApiName: `offError`,
		capabilityName: `appErrorListener`,
		userHandler: t.onError
	}), f$7(e, {
		hookName: `onPageNotFound`,
		onApiName: `onPageNotFound`,
		offApiName: `offPageNotFound`,
		capabilityName: `appPageNotFoundListener`,
		userHandler: t.onPageNotFound
	}), f$7(e, {
		hookName: `onUnhandledRejection`,
		onApiName: `onUnhandledRejection`,
		offApiName: `offUnhandledRejection`,
		capabilityName: `appUnhandledRejectionListener`,
		userHandler: t.onUnhandledRejection
	}), f$7(e, {
		hookName: `onThemeChange`,
		onApiName: `onThemeChange`,
		offApiName: `offThemeChange`,
		capabilityName: `appThemeChangeListener`,
		userHandler: t.onThemeChange
	});
}
function m$7(e, t, s, l, u) {
	if (typeof App != `function`) throw TypeError(`createApp 需要全局 App 构造器可用`);
	let f = Object.keys(t ?? {}), m = { ...u };
	m.globalData = m.globalData ?? {};
	let h = t ?? {}, g = h[WEVU_INLINE_MAP_KEY], _ = Object.prototype.hasOwnProperty.call(h, "__weapp_vite_inline_map") && g && typeof g == `object` && Object.keys(g).length > 0;
	!m["__weapp_vite_inline"] && _ && (m["__weapp_vite_inline"] = a$16(`inlineEvents`, `registerApp(inline event metadata)`).handler);
	let v = m.onLaunch, y = m.onError, b = m.onPageNotFound, x = m.onUnhandledRejection, S = m.onThemeChange;
	m.onLaunch = function(...t) {
		this[WEVU_IS_APP_INSTANCE_KEY] = !0, A$2(this, e, s, l), d$8(this), p$8(this, {
			onError: y,
			onPageNotFound: b,
			onUnhandledRejection: x,
			onThemeChange: S
		}), v$7(this, `onLaunch`, t), typeof v == `function` && v.apply(this, t);
	};
	let C = m.onShow;
	m.onShow = function(...e) {
		v$7(this, `onShow`, e), typeof C == `function` && C.apply(this, e);
	};
	let w = m.onHide;
	m.onHide = function(...e) {
		v$7(this, `onHide`, e), typeof w == `function` && w.apply(this, e);
	}, delete m.onError, delete m.onPageNotFound, delete m.onUnhandledRejection, delete m.onThemeChange;
	for (let e of f) {
		let t = m[e];
		m[e] = function(...n) {
			let r = this.__wevu, i, a = r?.methods?.[e];
			return a && (i = a.apply(r.proxy, n)), typeof t == `function` ? t.apply(this, n) : i;
		};
	}
	App(m);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/app.mjs
function _$6(_) {
	let v = _[e$9], { [e$9]: y, [WEVU_BINDING_MANIFEST_KEY]: b, [WEVU_SCOPED_SLOT_OWNER_REQUIRED_KEY]: x, data: S, computed: C, methods: w, setData: T, watch: E, setup: D, ...O } = v === `component` ? _ : c$12(_), k = s$15(b), A = w ?? {}, j = C ?? {}, M = x === !0 || Array.isArray(T?.pick) && T.pick.includes("__wvOwnerId"), N = A, P = N[WEVU_INLINE_MAP_KEY];
	Object.prototype.hasOwnProperty.call(N, "__weapp_vite_inline_map") && P && typeof P == `object` && Object.keys(P).length > 0 && typeof N["__weapp_vite_inline"] != `function` && typeof O["__weapp_vite_inline"] != `function` && a$16(`inlineEvents`, `createApp(inline event metadata)`), T?.strategy === `patch` && a$16(`patchStrategy`, `createApp(setData.strategy="patch")`), o$17(T?.highFrequencyWarning) && a$16(`setDataHighFrequencyWarning`, `createApp(setData.highFrequencyWarning)`), M && a$16(`scopedSlots`, `createApp(scoped-slot bindings)`);
	let F = /* @__PURE__ */ new Set(), I = /* @__PURE__ */ new Set(), L = !1, R = { globalProperties: {} }, z = {
		mount: m$12({
			data: S,
			resolvedComputed: j,
			resolvedMethods: A,
			appConfig: R,
			setDataOptions: T,
			bindingManifest: k
		}),
		use(e, ...t) {
			if (!e || F.has(e)) return z;
			if (F.add(e), typeof e == `function`) e(z, ...t);
			else if (typeof e.install == `function`) e.install(z, ...t);
			else throw TypeError(`插件必须是函数，或包含 install 方法的对象`);
			return z;
		},
		provide(e, t) {
			return f$11(z, e, t, { syncGlobal: v !== `component` }), z;
		},
		onUnmount(e) {
			if (typeof e != `function`) throw TypeError(`onUnmount 只接受函数`);
			return L ? (e(), z) : (I.add(e), z);
		},
		unmount() {
			if (!L) {
				L = !0;
				for (let e of I) e();
				I.clear();
			}
		},
		config: R,
		version: t$24
	};
	try {
		d$11(z), Object.defineProperty(z, "__wevuSetDataOptions", {
			value: T,
			configurable: !0,
			enumerable: !1,
			writable: !1
		}), Object.defineProperty(z, "__wevuHasTemplateRuntimeBindings", {
			value: M,
			configurable: !0,
			enumerable: !1,
			writable: !1
		});
	} catch {
		z.__wevuSetDataOptions = T, z.__wevuHasTemplateRuntimeBindings = M;
	}
	let B = () => {
		let e = f$15(), t = `__wevuAppRegistered`;
		e && e[t] || (e && (e[t] = !0), m$7(z, w ?? {}, E, D, O));
	};
	return v !== `component` && typeof App == `function` && B(), z;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/reactivity/computed.mjs
var a$7 = /* @__PURE__ */ new WeakSet();
function s$8(o) {
	let s, c, l = typeof o == `function`;
	l ? (s = o, c = () => {
		throw Error(`计算属性是只读的`);
	}) : (s = o.get, c = o.set);
	let u, d = !0, f, p = {
		get value() {
			return d && (u = f(), d = !1), A$3(p, `value`), u;
		},
		set value(e) {
			c(e);
		}
	};
	return o$20(p), L$1(p), a$7.add(p), Object.defineProperty(p, "__r_isReadonly", { value: l }), f = k$3(s, {
		lazy: !0,
		scheduler: () => {
			d || (d = !0, M$2(p, `value`));
		}
	}), p;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/features.mjs
function e$3(e) {
	let { features: t, userOnSaveExitState: n, userOnPullDownRefresh: r, userOnReachBottom: i, userOnPageScroll: a, userOnRouteDone: o, userOnTabItemTap: s, userOnResize: c, userOnShareAppMessage: l, userOnShareTimeline: u, userOnAddToFavorites: d } = e, f = typeof r == `function` || !!t.enableOnPullDownRefresh, p = typeof i == `function` || !!t.enableOnReachBottom, m = typeof a == `function` || !!t.enableOnPageScroll, h = typeof o == `function` || !!t.enableOnRouteDone, g = !!t.enableOnRouteDoneFallback, _ = typeof s == `function` || !!t.enableOnTabItemTap, v = typeof c == `function` || !!t.enableOnResize, y = typeof u == `function` || !!t.enableOnShareTimeline, b = typeof l == `function` || !!t.enableOnShareAppMessage, x = typeof d == `function` || !!t.enableOnAddToFavorites, S = typeof n == `function` || !!t.enableOnSaveExitState, C = () => {};
	return {
		enableOnPullDownRefresh: f,
		enableOnReachBottom: p,
		enableOnPageScroll: m,
		enableOnRouteDone: h,
		enableOnRouteDoneFallback: g,
		enableOnTabItemTap: _,
		enableOnResize: v,
		enableOnShareAppMessage: b,
		enableOnShareTimeline: y,
		enableOnAddToFavorites: x,
		enableOnSaveExitState: S,
		effectiveOnSaveExitState: typeof n == `function` ? n : (() => ({ data: void 0 })),
		effectiveOnPullDownRefresh: typeof r == `function` ? r : C,
		effectiveOnReachBottom: typeof i == `function` ? i : C,
		effectiveOnPageScroll: typeof a == `function` ? a : C,
		effectiveOnRouteDone: typeof o == `function` ? o : C,
		effectiveOnTabItemTap: typeof s == `function` ? s : C,
		effectiveOnResize: typeof c == `function` ? c : C,
		effectiveOnShareAppMessage: typeof l == `function` ? l : C,
		effectiveOnShareTimeline: typeof u == `function` ? u : C,
		effectiveOnAddToFavorites: typeof d == `function` ? d : (() => ({}))
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/hooks/pageScroll.mjs
function i$7(e, n) {
	let r = e, i = Number(r["__wevuPageScrollHookDepth"] ?? 0);
	r[WEVU_PAGE_SCROLL_HOOK_DEPTH_KEY] = i + 1;
	try {
		return n();
	} finally {
		i === 0 ? delete r[WEVU_PAGE_SCROLL_HOOK_DEPTH_KEY] : r[WEVU_PAGE_SCROLL_HOOK_DEPTH_KEY] = i;
	}
}
function a$6(e, a, o) {
	let s = Number(e["__wevuPageScrollHookDepth"] ?? 0) > 0;
	return i$7(e, () => (s || (v$7(e, "__wevuPageScrollObservers", a), v$7(e, `onPageScroll`, a)), o?.apply(e, a)));
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/lifecycle/platform.mjs
var s$7 = !1;
var c$7;
function l$5() {
	return c$7;
}
function u$8(e) {
	c$7 = e;
}
function d$7(e) {
	c$7 === e && (c$7 = void 0);
}
function f$6(e) {
	let t = e.options;
	if (t && typeof t == `object`) return t;
	let n = s$20(), r = n[n.length - 1], i = r && typeof r == `object` ? r.options : void 0;
	return i && typeof i == `object` ? i : {};
}
function p$7() {
	if (s$7) return;
	s$7 = !0;
	let t = f$15();
	if (t && typeof t == `object`) {
		if (o$22(`pullDownRefreshApi`)) {
			let e = t.startPullDownRefresh;
			typeof e == `function` && (t.startPullDownRefresh = function(...t) {
				let n = e.apply(this, t);
				return c$7 && v$7(c$7, `onPullDownRefresh`, []), n;
			});
		}
		if (o$22(`pageScrollApi`) && t["__wevuPageScrollEventContract"] !== 1) {
			let e = t.pageScrollTo;
			typeof e == `function` && (t.pageScrollTo = function(t, ...n) {
				let a = c$7, o = e.apply(this, [t, ...n]);
				return a && i$7(a, () => {
					v$7(a, `onPageScroll`, [t ?? {}]);
				}), o;
			});
		}
	}
}
function m$6(n) {
	let { enableOnShareAppMessage: r, enableOnShareTimeline: i } = n;
	if (!r && !i || !o$22(`pageShareMenu`)) return;
	let a = f$15();
	if (!a || typeof a.showShareMenu != `function`) return;
	let s = m$15().shareTimelineRequiresShareAppMessage ? r || i : r;
	if (!s && !i) return;
	let c = [];
	s && c.push(`shareAppMessage`), i && c.push(`shareTimeline`);
	let l = [
		{
			withShareTicket: !0,
			menus: c
		},
		{ menus: c },
		i ? { withShareTicket: !0 } : void 0,
		i ? {} : void 0,
		void 0
	];
	for (let e of l) try {
		e === void 0 ? a.showShareMenu() : a.showShareMenu(e);
		break;
	} catch {}
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/provide.mjs
function c$6(t, i) {
	let a = s$19();
	a ? (u$12(a)[t] = i, o$11(a) && t$6(t, i)) : t$6(t, i);
}
function l$4(r, o) {
	let s = s$19();
	if (s) {
		let e = u$12(s);
		if (r in e) return e[r];
	}
	if (n$8(r)) return r$5(r);
	if (arguments.length >= 2) return o;
	let c = u$20();
	typeof c == `function` && c(`wevu.inject：未找到对应 key 的值：${String(r)}`);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/router/routeSync.mjs
var i$6 = /* @__PURE__ */ new Set();
function s$6(e) {
	for (let t of i$6) try {
		t(e);
	} catch {}
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/navigationLifecycle.mjs
var e$2;
function n$4(...t) {
	return e$2?.ensure(...t);
}
function r$3(t) {
	e$2?.cancel(t);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/lifecycle/optionalHooks.mjs
function a$5(a, o) {
	let { enableOnSaveExitState: s, enableOnPullDownRefresh: c, enableOnReachBottom: l, enableOnPageScroll: u, enableOnRouteDone: d, enableOnTabItemTap: f, enableOnResize: p, enableOnShareAppMessage: m, enableOnShareTimeline: h, enableOnAddToFavorites: g, effectiveOnSaveExitState: _, effectiveOnPullDownRefresh: v, effectiveOnReachBottom: y, effectiveOnPageScroll: b, effectiveOnRouteDone: x, effectiveOnTabItemTap: S, effectiveOnResize: C, effectiveOnShareAppMessage: w, effectiveOnShareTimeline: T, effectiveOnAddToFavorites: E, hasHook: D } = o;
	s && (a.onSaveExitState = function(...e) {
		let t = y$7(this, `onSaveExitState`, e);
		return t === void 0 ? _.apply(this, e) : t;
	}), c && (a.onPullDownRefresh = function(...e) {
		if (v$7(this, `onPullDownRefresh`, e), !D(this, `onPullDownRefresh`)) return v.apply(this, e);
	}), l && (a.onReachBottom = function(...e) {
		if (v$7(this, `onReachBottom`, e), !D(this, `onReachBottom`)) return y.apply(this, e);
	}), u && (a.onPageScroll = function(...e) {
		return a$6(this, e, D(this, `onPageScroll`) ? void 0 : b);
	}), d && (a.onRouteDone = function(...r) {
		if (!this["__wevuRouteDoneInTick"] && (this["__wevuRouteDoneInTick"] = !0, Promise.resolve().then(() => {
			this["__wevuRouteDoneInTick"] = !1;
		}), this["__wevuRouteDoneCalled"] = !0, v$7(this, `onRouteDone`, r), !D(this, `onRouteDone`))) return x.apply(this, r);
	}), f && (a.onTabItemTap = function(...e) {
		if (v$7(this, `onTabItemTap`, e), !D(this, `onTabItemTap`)) return S.apply(this, e);
	}), p && (a.onResize = function(...e) {
		if (v$7(this, `onResize`, e), !D(this, `onResize`)) return C.apply(this, e);
	}), m && (a.onShareAppMessage = function(...e) {
		let t = y$7(this, `onShareAppMessage`, e);
		return t === void 0 ? w.apply(this, e) : t;
	}), h && (a.onShareTimeline = function(...e) {
		let t = y$7(this, `onShareTimeline`, e);
		return t === void 0 ? T.apply(this, e) : t;
	}), g && (a.onAddToFavorites = function(...e) {
		let t = y$7(this, `onAddToFavorites`, e);
		return t === void 0 ? E.apply(this, e) : t;
	});
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/lifecycle.mjs
function y$5(y) {
	let { runtimeApp: b, watch: x, setup: S, userOnLoad: C, userOnUnload: w, userOnShow: T, userOnHide: E, userOnReady: D, isPage: O, enableOnSaveExitState: k, enableOnPullDownRefresh: A, enableOnReachBottom: j, enableOnPageScroll: M, enableOnRouteDone: N, enableOnRouteDoneFallback: P, enableOnTabItemTap: F$3, enableOnResize: I$3, enableOnShareAppMessage: L$3, enableOnShareTimeline: R, enableOnAddToFavorites: z, syncWevuPropsFromValues: B, effectiveOnSaveExitState: V, effectiveOnPullDownRefresh: H, effectiveOnReachBottom: U, effectiveOnPageScroll: W, effectiveOnRouteDone: G, effectiveOnTabItemTap: K, effectiveOnResize: q, effectiveOnShareAppMessage: J, effectiveOnShareTimeline: Y, effectiveOnAddToFavorites: X, hasHook: Z } = y, Q = (e) => {
		e.__wevu?.__wevu_flushSetupSnapshotSync?.();
	}, $ = {
		onLoad(...t) {
			if (this["__wevuOnLoadCalled"]) return;
			this[WEVU_ON_LOAD_CALLED_KEY] = !0;
			let n = () => {
				A$2(this, b, x, S);
				let e = t[0] && typeof t[0] == `object` ? t[0] : f$6(this);
				if (B?.(this, e), Q(this), F(this), O && m$6({
					enableOnShareAppMessage: L$3,
					enableOnShareTimeline: R
				}), v$7(this, `onLoad`, t), typeof C == `function`) return C.apply(this, t.length ? t : [e]);
			};
			return (O ? n$4(this, t[0], { onComplete: (e) => {
				e && n();
			} }) : void 0) || n();
		},
		onUnload(...e) {
			let t;
			return e$6([
				() => r$3(this),
				() => {
					O && d$7(this);
				},
				() => L(this),
				() => {
					typeof w == `function` && (t = w.apply(this, e));
				}
			]), t;
		},
		onShow(...t) {
			if (O && (p$7(), u$8(this), this["__wevuOnLoadCalled"] || $.onLoad.call(this, f$6(this)), B?.(this, f$6(this)), Q(this), m$6({
				enableOnShareAppMessage: L$3,
				enableOnShareTimeline: R
			}), this["__wevuRouteDoneCalled"] = !1), I(this, !0), O && s$6({
				page: this,
				source: `page`
			}), v$7(this, `onShow`, t), typeof T == `function`) return T.apply(this, t);
		},
		onHide(...e) {
			if (O && d$7(this), I(this, !1), v$7(this, `onHide`, e), typeof E == `function`) return E.apply(this, e);
		},
		onReady(...r) {
			if (O && (this["__wevuOnLoadCalled"] || $.onLoad.call(this, f$6(this)), B?.(this, f$6(this)), Q(this), m$6({
				enableOnShareAppMessage: L$3,
				enableOnShareTimeline: R
			})), !this["__wevuReadyCalled"]) {
				if (this["__wevuReadyCalled"] = !0, O && N && P) {
					let e = this;
					setTimeout(() => {
						e["__wevuRouteDoneCalled"] || $.onRouteDone?.call(e);
					}, 0);
				}
				let e = () => {
					v$7(this, `onReady`, r), typeof D == `function` && D.apply(this, r);
				}, o = () => {
					Array.isArray(this.__wevuTemplateRefs) && this.__wevuTemplateRefs.length > 0 ? r$11.templateRefs?.schedule(this, e) : e();
				};
				O && n$4(this, void 0, {
					start: !1,
					onComplete: (e) => {
						e && o();
					}
				}) || o();
			} else if (typeof D == `function`) return D.apply(this, r);
		}
	};
	return a$5($, {
		enableOnSaveExitState: k,
		enableOnPullDownRefresh: A,
		enableOnReachBottom: j,
		enableOnPageScroll: M,
		enableOnRouteDone: N,
		enableOnTabItemTap: F$3,
		enableOnResize: I$3,
		enableOnShareAppMessage: L$3,
		enableOnShareTimeline: R,
		enableOnAddToFavorites: z,
		effectiveOnSaveExitState: V,
		effectiveOnPullDownRefresh: H,
		effectiveOnReachBottom: U,
		effectiveOnPageScroll: W,
		effectiveOnRouteDone: G,
		effectiveOnTabItemTap: K,
		effectiveOnResize: q,
		effectiveOnShareAppMessage: J,
		effectiveOnShareTimeline: Y,
		effectiveOnAddToFavorites: X,
		hasHook: Z
	}), $;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/methods.mjs
function u$7(u) {
	let { userMethods: d, runtimeMethods: f } = u, p = { ...d }, m = f ?? {}, h = m[WEVU_INLINE_MAP_KEY], g = Object.prototype.hasOwnProperty.call(m, "__weapp_vite_inline_map") && h && typeof h == `object` && Object.keys(h).length > 0 ? a$16(`inlineEvents`, `createComponentMethods(inline event metadata)`) : r$11.inlineEvents;
	!p["__weapp_vite_inline"] && g && (p["__weapp_vite_inline"] = g.handler), p["__weapp_vite_model"] || (p["__weapp_vite_model"] = function(e) {
		let t = e?.currentTarget?.dataset?.wvModel ?? e?.target?.dataset?.wvModel;
		if (typeof t != `string` || !t) return;
		let n = this.__wevu;
		if (!n || typeof n.bindModel != `function`) return;
		let r = t$15(e);
		try {
			n.bindModel(t).update(r);
		} catch {}
	}), r$11.jsxIslands?.attachMethods(p), !p["__weapp_vite_owner"] && typeof f?.["__weapp_vite_owner"] == `function` && (p["__weapp_vite_owner"] = f["__weapp_vite_owner"]);
	let _ = Object.keys(f ?? {});
	function v(e) {
		let t = e.__wevu;
		if (t) return t;
		let n = e.$state;
		if (n && typeof n == `object`) return n[WEVU_RUNTIME_KEY];
	}
	function y(e, t) {
		if (e?.proxy === t) return;
		let n = e?.proxy, i = (e) => {
			let r = t[e];
			if (typeof r != `function`) return !1;
			let i = n?.[e];
			return typeof i == `function` && r === i;
		};
		if (i(`triggerEvent`) || i(`createSelectorQuery`) || i(`createIntersectionObserver`) || i(`setData`) || typeof t.triggerEvent != `function` && typeof t.createSelectorQuery != `function` && typeof t.createIntersectionObserver != `function` && typeof t.setData != `function`) return;
		let a = e?.state;
		if (a && typeof a == `object` && t.$state !== a) try {
			Object.defineProperty(a, WEVU_NATIVE_INSTANCE_KEY, {
				value: t,
				configurable: !0,
				enumerable: !1,
				writable: !0
			});
		} catch {
			a[WEVU_NATIVE_INSTANCE_KEY] = t;
		}
	}
	for (let e of _) {
		if (e === "__weapp_vite_inline_map" || e.startsWith("__weapp_vite_")) continue;
		let n = p[e];
		p[e] = function(...t) {
			let r = v(this);
			y(r, this);
			let i, a = r?.methods?.[e];
			if (a && (i = a.apply(r.proxy, t)), typeof n == `function`) {
				let e = n.apply(this, t);
				return e === void 0 ? i : e;
			}
			return i;
		};
	}
	return { finalMethods: p };
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/pureData.mjs
function t$2(t) {
	let n = t.pureDataPattern;
	return !n || typeof n.source != `string` || typeof n.flags != `string` || !new RegExp(n.source, n.flags).test("__wevuSetupReady") ? t : {
		...t,
		pureDataPattern: Object.assign(RegExp(`^(?!${WEVU_SETUP_READY_KEY}$)(?=[\\s\\S]*(?:${n.source}))[\\s\\S]*$`, n.flags), { lastIndex: n.lastIndex })
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/options.mjs
function o$7(e, t = /* @__PURE__ */ new WeakMap()) {
	if (!e || typeof e != `object`) return e;
	if (t.has(e)) return t.get(e);
	if (Array.isArray(e)) {
		let n = [];
		t.set(e, n);
		for (let r of e) n.push(o$7(r, t));
		return n;
	}
	let n = {};
	t.set(e, n);
	for (let [r, i] of Object.entries(e)) n[r] = o$7(i, t);
	return n;
}
function s$5(e) {
	let t = e.route;
	if (typeof t == `string` && t) return t;
	let n = e.is;
	return typeof n == `string` && n ? n : `unknown`;
}
function c$5(s) {
	let { methods: c = {}, lifetimes: l = {}, pageLifetimes: u = {}, options: d = {}, ...f } = s, p = d;
	f["__wevuSetupReady"] === !1 && (p = t$2(d), f.data = {
		...f.data,
		["__wevuSetupReady"]: !1
	}, delete f["__wevuSetupReady"]);
	let m = f.onLoad, h = f.onUnload, g = f.onShow, _ = f.onHide, v = f.onReady, y = f.onSaveExitState, b = f.onPullDownRefresh, x = f.onReachBottom, S = f.onPageScroll, C = f.onRouteDone, w = f.onTabItemTap, T = f.onResize, E = f.onShareAppMessage, D = f.onShareTimeline, O = f.onAddToFavorites, k = f.features ?? {}, A = [
		m,
		h,
		g,
		_,
		v,
		y,
		b,
		x,
		S,
		C,
		w,
		T,
		E,
		D,
		O
	].some((e) => typeof e == `function`), j = i$19(f, `__wevu_isPage`) ? f.__wevu_isPage === !0 : Object.keys(k ?? {}).length > 0 || A, M = { ...f }, N = /* @__PURE__ */ new Set([
		`data`,
		`behaviors`,
		`relations`,
		`externalClasses`,
		`options`,
		`properties`,
		`observers`,
		`pureDataPattern`,
		`virtualHost`,
		`definitionFilter`,
		`export`,
		`__wevuTemplateRefs`,
		`__wevuLayoutHosts`,
		WEVU_PROPS_ALIASES_KEY,
		WEVU_PROPS_DERIVED_KEYS_KEY,
		`setupLifecycle`,
		`features`,
		`__wevu_isPage`
	]), P = [];
	for (let [e, t] of Object.entries(M)) N.has(e) || typeof t != `function` && (P.push([e, t]), delete M[e]);
	let F = (t) => {
		let n = s.name;
		typeof n == `string` && n && Object.defineProperty(t, "__wevuComponentName", {
			configurable: !0,
			enumerable: !1,
			value: n
		});
		for (let [e, n] of P) if (!i$19(t, e)) try {
			t[e] = o$7(n);
		} catch {}
	}, I = /* @__PURE__ */ new Set(/* @__PURE__ */ `data.export.definitionFilter.onLoad.onUnload.onShow.onHide.onReady.onSaveExitState.onPullDownRefresh.onReachBottom.onPageScroll.onRouteDone.onTabItemTap.onResize.onShareAppMessage.onShareTimeline.onAddToFavorites.beforeCreate.created.beforeMount.mounted.beforeUnmount.beforeDestroy.unmounted.destroyed`.split(`.`)), L = {};
	for (let [e, t] of Object.entries(M)) typeof t != `function` || I.has(e) || (L[e] = t, delete M[e]);
	let R = M.__wevuTemplateRefs;
	delete M.__wevuTemplateRefs;
	let z = M.__wevuLayoutHosts;
	delete M.__wevuLayoutHosts;
	let B = M[WEVU_PROPS_ALIASES_KEY];
	delete M[WEVU_PROPS_ALIASES_KEY];
	let V = M[WEVU_PROPS_DERIVED_KEYS_KEY];
	delete M[WEVU_PROPS_DERIVED_KEYS_KEY];
	let H = M.observers, U = M.setupLifecycle === `created` ? `created` : `attached`;
	delete M.setupLifecycle;
	let W = {};
	for (let e of [
		`beforeCreate`,
		`created`,
		`beforeMount`,
		`mounted`,
		`beforeUnmount`,
		`beforeDestroy`,
		`unmounted`,
		`destroyed`
	]) W[e] = M[e];
	delete M.features;
	for (let e of Object.keys(W)) delete M[e];
	return delete M.onLoad, delete M.onUnload, delete M.onShow, delete M.onHide, delete M.onReady, {
		userMethods: c,
		userLifetimes: l,
		userPageLifetimes: u,
		userOptions: p,
		restOptions: M,
		topLevelMethods: L,
		templateRefs: R,
		layoutHosts: z,
		propsAliases: B,
		propsDerivedKeys: V,
		userObservers: H,
		setupLifecycle: U,
		vueLifecycles: W,
		isPage: j,
		features: k,
		userOnLoad: m,
		userOnUnload: h,
		userOnShow: g,
		userOnHide: _,
		userOnReady: v,
		userOnSaveExitState: y,
		userOnPullDownRefresh: b,
		userOnReachBottom: x,
		userOnPageScroll: S,
		userOnRouteDone: C,
		userOnTabItemTap: w,
		userOnResize: T,
		userOnShareAppMessage: E,
		userOnShareTimeline: D,
		userOnAddToFavorites: O,
		applyExtraInstanceFields: F
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/snapshot.mjs
function n$3(n) {
	let r = t$14(n);
	r && r$11.scopedSlots?.refresh(n, r);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/props.mjs
function p$6(p) {
	let { restOptions: m, nativeSlotContext: h, propsAliases: g, propsDerivedKeys: _, userObservers: v } = p, y = m.properties && typeof m.properties == `object` ? Object.keys(m.properties) : [], b = new Set(y), x = new Set(_ ?? []), S = Object.entries(g ?? {}).filter(([e, t]) => e && t), C = /* @__PURE__ */ new Set([
		WEVU_SLOT_NAMES_PROP,
		WEVU_SLOT_OWNER_ID_PROP,
		WEVU_SLOT_SCOPE_KEY
	]), w = y.filter((e) => !C.has(e)), T = /* @__PURE__ */ new WeakMap(), E = (e) => e.startsWith(`__wv_`), D = (e) => {
		let t = e.__wevu?.[WEVU_PROPS_DERIVED_KEYS_KEY];
		if (t instanceof Set) for (let e of w) t.add(e);
	}, O = (e, t, n) => i$19(e, t) && Object.is(e[t], n) ? !1 : (e[t] = n, !0), k = (e, t, n) => C.has(t) && i$19(e, t) && c$13(e[t], n, 20, { keys: 1e4 }) ? !1 : O(e, t, n), A = (e, t, n) => {
		if (!C.has(t)) return;
		let r = !1, i = e.__wevu?.state;
		try {
			i && typeof i == `object` && k(i, t, n);
			let a = e.data;
			a && typeof a == `object` && (r = k(a, t, n));
		} catch {}
		if (r && typeof e.setData == `function`) try {
			e.setData({ [t]: n });
		} catch {}
	}, j = (e, t) => {
		if (!S.length) return;
		let n = e.__wevu, r = n?.setupState, i = n?.state;
		if (!r || typeof r != `object`) return;
		D(e);
		let a = T.get(e) ?? /* @__PURE__ */ new Set();
		T.set(e, a);
		for (let [e, n] of S) {
			if (i$19(r, e) && !a.has(e)) continue;
			let o = t[n];
			try {
				O(r, e, o), a.add(e);
			} catch {}
			if (i && typeof i == `object` && (!i$19(i, e) || a.has(e))) try {
				O(i, e, o);
			} catch {}
		}
	}, M = (e, t) => {
		if (!x.size) return;
		let n = e.__wevu?.setupState;
		if (!n || typeof n != `object`) return;
		D(e);
		let r = new Map(S);
		for (let e of x) {
			let i = r.get(e) ?? e;
			if (i$19(t, i)) try {
				O(n, e, t[i]);
			} catch {}
		}
	}, N = (e) => {
		try {
			Object.defineProperty(e, WEVU_PROP_KEYS_KEY, {
				value: y,
				configurable: !0,
				enumerable: !1,
				writable: !1
			});
		} catch {
			e[WEVU_PROP_KEYS_KEY] = y;
		}
	}, P = (t) => {
		let n = t[WEVU_ATTRS_KEY];
		if (!n || typeof n != `object`) return;
		let r = (e) => {
			let n = t.__wevu?.state;
			return typeof n == `object` && !!n && i$19(n, e);
		}, i = t.properties, a = i && typeof i == `object` ? i : void 0, o = Object.keys(n);
		for (let e of o) if (!a || !i$19(a, e) || E(e) || b.has(e) || r(e)) try {
			delete n[e];
		} catch {}
		if (!a) n$3(t);
		else {
			for (let [e, t] of Object.entries(a)) if (!(E(e) || b.has(e) || r(e))) try {
				n[e] = t;
			} catch {}
			n$3(t);
		}
	}, F = (e) => {
		let t = e[WEVU_PROPS_KEY], r = e.properties, a = e[WEVU_PENDING_PROP_VALUES_KEY];
		if (t && typeof t == `object` && r && typeof r == `object`) {
			let n = r, i = Object.keys(t);
			for (let e of i) if (!b.has(e) || !i$19(n, e)) try {
				delete t[e];
			} catch {}
			for (let r of y) {
				let i = a && i$19(a, r);
				if (!i && !i$19(n, r)) continue;
				let o = i ? a[r] : n[r];
				try {
					k(t, r, o);
				} catch {}
				A(e, r, o);
			}
			M(e, t), j(e, t), n$3(e);
		}
		a && delete e["__wevuPendingPropValues"], P(e);
	}, I = (e, t) => {
		if (!t || typeof t != `object`) return;
		let n = e[WEVU_PROPS_KEY];
		if (!n || typeof n != `object`) return;
		let r = !1;
		for (let i of y) if (i$19(t, i)) {
			try {
				r = k(n, i, t[i]) || r;
			} catch {}
			A(e, i, t[i]);
		}
		r && (M(e, n), j(e, n), n$3(e), P(e));
	}, L = (e, t, r) => {
		var a;
		let o = e[WEVU_PROPS_KEY];
		if (!o || typeof o != `object`) return;
		try {
			if (!k(o, t, r)) {
				A(e, t, r);
				return;
			}
		} catch {}
		A(e, t, r);
		let s = (a = e)["__wevuPendingPropValues"] ?? (a["__wevuPendingPropValues"] = Object.create(null));
		s[t] = r, M(e, o), j(e, o), n$3(e), P(e);
	}, R = {};
	if (y.length) for (let e of y) R[e] = function(n) {
		h && e === "__wv_nativeDeclaration" && l$8(this, n), L(this, e, n);
	};
	let z = {
		...h && b.has("__wv_nativeDeclaration") ? { [WEVU_NATIVE_DECLARATION_ADDRESS_PROP]: void 0 } : {},
		...v ?? {}
	};
	for (let [e, n] of Object.entries(R)) {
		let r = z[e];
		z[e] = typeof r == `function` ? function(...i) {
			h && e === "__wv_nativeDeclaration" ? (n.apply(this, i), r.apply(this, i)) : (r.apply(this, i), n.apply(this, i));
		} : n;
	}
	let B = z[`**`];
	return z[`**`] = function(...e) {
		typeof B == `function` && B.apply(this, e), F(this);
	}, {
		attachWevuPropKeys: N,
		directPropsDerivedKeys: w,
		syncWevuPropsFromInstance: F,
		syncWevuPropsFromValues: I,
		finalObservers: z
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/hmrRegistration.mjs
function n$2(n, r) {
	if (n.registrationContractVersion !== 1) throw Object.assign(/* @__PURE__ */ Error(`Stateful HMR bridge does not support the Wevu registration contract; classic rebuild is required.`), { code: WEAPP_VITE_STATEFUL_HMR_UNSUPPORTED_REGISTRATION_CODE });
	return {
		version: 1,
		...r
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/registerNativeDefinition.mjs
function i$5(e) {
	let r = l$18()?.[WEAPP_VITE_STATEFUL_HMR_BRIDGE_KEY];
	typeof r?.Component == `function` ? r.Component(e) : Component(e);
}
var o$6 = i$5;
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component/registerDefinition.mjs
function _$5(_) {
	let { runtimeApp: v, watch: y, setup: b, restOptions: x, statefulHmrRegistration: S, pageLifecycleHooks: C, finalObservers: w, userLifetimes: T, userPageLifetimes: E, finalMethods: D, finalOptions: ae, applyExtraInstanceFields: O, templateRefs: k, layoutHosts: A, attachWevuPropKeys: j, setupLifecycle: M, syncWevuPropsFromInstance: N, directPropsDerivedKeys: P, isPage: F$2, nativeSlotContext: I$2, vueLifecycles: L$2, getRuntimeOwnerLabel: R$1, registerNative: z = !0 } = _, B = Array.isArray(k) && k.length > 0 ? k : void 0, V = /* @__PURE__ */ new WeakSet();
	B && a$16(`templateRefs`, `registerComponentDefinition(template refs)`);
	let H = Array.isArray(A) && A.length > 0 ? A : void 0, U = H ? a$16(`layout`, `registerComponentDefinition(layout hosts)`) : void 0, oe = (e, t) => {
		B ? r$11.templateRefs?.schedule(e, t) : t?.();
	}, W = (e) => {
		let t = e.__wevu ?? e["$wevu"];
		if (t) return t;
		let n = e.$state;
		if (n && typeof n == `object`) return n[WEVU_RUNTIME_KEY];
	}, se = (e) => W(e)?.proxy || (r$11.scopedSlots?.resolveLifecycleProxy(e) ?? e), G = (e) => {
		let t = W(e);
		return t ? {
			runtime: t,
			mounted: !1
		} : (O(e), j(e), A$2(e, v, y, b, {
			deferSetData: !0,
			snapshotOmitKeys: P,
			attached: !V.has(e)
		}), N(e), F(e), {
			runtime: W(e),
			mounted: !0
		});
	}, K = (e, t, n) => {
		let r = L$2[t];
		if (typeof r == `function`) return r.apply(se(e), n);
	}, q = (e, t) => {
		F$2 && n$4(e, void 0, {
			start: !1,
			onComplete: (e) => {
				e && t();
			}
		}) || t();
	}, ce = (e) => {
		W(e) || typeof L$2.mounted != `function` || G(e).mounted && (K(e, `created`, []), K(e, `beforeMount`, []));
	}, J = {}, Y = (e) => {
		H && U?.attachHosts(H, e);
	}, X = (e) => {
		F$2 && U && U?.attachPageSetter(e);
	};
	if (F$2) for (let e of [
		`onPageScroll`,
		`onPullDownRefresh`,
		`onReachBottom`,
		`onShareAppMessage`,
		`onShareTimeline`,
		`onAddToFavorites`
	]) {
		let t = C[e];
		typeof t == `function` && typeof D[e] != `function` && (J[e] = function(...e) {
			return t.apply(this, e);
		});
	}
	let Z = {
		...J,
		...D,
		[WEVU_RESOLVE_PUBLIC_INSTANCE_METHOD]: function() {
			let e = G(this);
			return e.mounted && (K(this, `created`, []), K(this, `beforeMount`, [])), e.runtime?.proxy;
		}
	};
	I$2 && (Z["__weapp_vite_nativeSlotParent"] = p$10, Z["__weapp_vite_nativeDeclaration"] = d$10);
	let Q = {
		...x,
		...F$2 ? C : {},
		observers: w,
		lifetimes: {
			...T,
			created: function(...e) {
				V.add(this), O(this), j(this), B && r$11.templateRefs?.attachBindings(this, B), q(this, () => {
					if (K(this, `beforeCreate`, e), M === `created`) {
						try {
							A$2(this, v, y, b, {
								deferSetData: !0,
								snapshotOmitKeys: P
							});
						} catch (e) {
							let t = R$1(this);
							throw Error(`[wevu] mount runtime failed in created (${t}): ${e instanceof Error ? e.message : String(e)}`);
						}
						N(this), X(this);
					}
					typeof T.created == `function` && T.created.apply(this, e);
				});
			},
			moved: function(...e) {
				v$7(this, `onMoved`, e), typeof T.moved == `function` && T.moved.apply(this, e);
			},
			attached: function(...e) {
				V.delete(this), O(this), j(this), B && !r$11.templateRefs?.hasBindings(this) && r$11.templateRefs?.attachBindings(this, B), q(this, () => {
					if (M !== `created` || !this.__wevu) try {
						A$2(this, v, y, b, {
							deferSetData: !0,
							snapshotOmitKeys: P,
							attached: !0
						});
					} catch (e) {
						let t = R$1(this);
						throw Error(`[wevu] mount runtime failed in attached (${t}): ${e instanceof Error ? e.message : String(e)}`);
					}
					N(this), K(this, `created`, e), K(this, `beforeMount`, e), X(this), Y(this), F(this), v$7(this, `onAttached`, e), typeof T.attached == `function` && T.attached.apply(this, e);
				});
			},
			ready: function(...e) {
				if (V.has(this)) return T.ready?.apply(this, e);
				if (!F$2 || this["__wevuReadyCalled"] || !n$4(this, void 0, {
					start: !0,
					onComplete: (t) => {
						t && !this.__wevuInitialNavigationReady && (this.__wevuInitialNavigationReady = !0, Q.lifetimes.ready.call(this, ...e));
					}
				}) || this.__wevuInitialNavigationReady) {
					if (ce(this), F$2 && typeof C.onReady == `function`) {
						let t = !!this[WEVU_READY_CALLED_KEY];
						if (C.onReady.call(this, ...e), !t) {
							let t = () => K(this, `mounted`, e);
							n$4(this, void 0, {
								start: !1,
								onComplete: (e) => {
									e && t();
								}
							}) || t();
						}
						typeof T.ready == `function` && T.ready.apply(this, e);
					} else this["__wevuReadyCalled"] ? typeof T.ready == `function` && T.ready.apply(this, e) : (this[WEVU_READY_CALLED_KEY] = !0, N(this), r$11.templateRefs?.scheduleOwner(this), oe(this, () => {
						v$7(this, `onReady`, e), K(this, `mounted`, e), typeof T.ready == `function` && T.ready.apply(this, e);
					}));
				}
			},
			detached: function(...e) {
				F$2 && typeof C.onUnload == `function` ? e$6([
					() => K(this, `beforeUnmount`, e),
					() => K(this, `beforeDestroy`, e),
					() => r$11.templateRefs?.scheduleOwner(this),
					() => v$7(this, `onDetached`, e),
					() => C.onUnload.call(this, ...e),
					() => {
						typeof T.detached == `function` && T.detached.apply(this, e);
					},
					() => K(this, `unmounted`, e),
					() => K(this, `destroyed`, e)
				]) : e$6([
					() => K(this, `beforeUnmount`, e),
					() => K(this, `beforeDestroy`, e),
					() => r$11.templateRefs?.scheduleOwner(this),
					() => v$7(this, `onDetached`, e),
					() => {
						H && U?.detachHosts(H, this);
					},
					() => L(this),
					() => K(this, `unmounted`, e),
					() => K(this, `destroyed`, e),
					() => {
						typeof T.detached == `function` && T.detached.apply(this, e);
					}
				]);
			},
			error: function(...e) {
				v$7(this, `onError`, e), typeof T.error == `function` && T.error.apply(this, e);
			}
		},
		pageLifetimes: {
			...E,
			show: function(...e) {
				F$2 && typeof C.onShow == `function` ? (C.onShow.call(this, ...e), typeof E.show == `function` && E.show.apply(this, e)) : (I(this, !0), v$7(this, `onShow`, e), typeof E.show == `function` && E.show.apply(this, e));
			},
			hide: function(...e) {
				F$2 && typeof C.onHide == `function` ? (C.onHide.call(this, ...e), typeof E.hide == `function` && E.hide.apply(this, e)) : (I(this, !1), v$7(this, `onHide`, e), typeof E.hide == `function` && E.hide.apply(this, e));
			},
			resize: function(...e) {
				F$2 && typeof C.onResize == `function` ? (C.onResize.call(this, ...e), typeof E.resize == `function` && E.resize.apply(this, e)) : (v$7(this, `onResize`, e), typeof E.resize == `function` && E.resize.apply(this, e));
			},
			routeDone: function(...e) {
				F$2 && typeof C.onRouteDone == `function` ? (C.onRouteDone.call(this, ...e), typeof E.routeDone == `function` && E.routeDone.apply(this, e)) : (v$7(this, `onRouteDone`, e), typeof E.routeDone == `function` && E.routeDone.apply(this, e));
			}
		},
		methods: Z,
		options: ae
	};
	if (!z) return Q;
	let $ = l$18()?.[WEAPP_VITE_STATEFUL_HMR_BRIDGE_KEY];
	if (typeof $?.trackWevuComponent == `function`) {
		let e = n$2($, S), t = $.trackWevuComponent(Q, (e, t) => {
			R(e, v, y, b, {
				snapshotOmitKeys: P,
				stateSnapshot: t,
				attached: !V.has(e)
			}), N(e), X(e), Y(e), F(e, { rehydrateSetupState: !0 });
		}, (e) => {
			e$6([() => H && U?.detachHosts(H, e), () => L(e, { skipHooks: !0 })]);
		}, e);
		return $.isApplying() || o$6(t, F$2), t;
	}
	return o$6(Q, F$2), Q;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/component.mjs
function c$4(c, l, u, d, f, p = {}) {
	let { userMethods: m, userLifetimes: h, userPageLifetimes: ne, userOptions: g, restOptions: _, topLevelMethods: re, templateRefs: v, layoutHosts: y, propsAliases: b, propsDerivedKeys: x, userObservers: S, setupLifecycle: C, vueLifecycles: w, isPage: T, features: E, userOnLoad: D, userOnUnload: O, userOnShow: k, userOnHide: A, userOnReady: j, userOnSaveExitState: M, userOnPullDownRefresh: N, userOnReachBottom: P, userOnPageScroll: F, userOnRouteDone: I, userOnTabItemTap: L, userOnResize: R, userOnShareAppMessage: z, userOnShareTimeline: B, userOnAddToFavorites: V, applyExtraInstanceFields: H } = c$5(f), { enableOnPullDownRefresh: U, enableOnReachBottom: W, enableOnPageScroll: G, enableOnRouteDone: ie, enableOnRouteDoneFallback: K, enableOnTabItemTap: q, enableOnResize: J, enableOnShareAppMessage: Y, enableOnShareTimeline: ae, enableOnAddToFavorites: oe, enableOnSaveExitState: se, effectiveOnSaveExitState: ce, effectiveOnPullDownRefresh: le, effectiveOnReachBottom: ue, effectiveOnPageScroll: de, effectiveOnRouteDone: fe, effectiveOnTabItemTap: pe, effectiveOnResize: me, effectiveOnShareAppMessage: he, effectiveOnShareTimeline: ge, effectiveOnAddToFavorites: X } = e$3({
		features: E,
		userOnSaveExitState: M,
		userOnPullDownRefresh: N,
		userOnReachBottom: P,
		userOnPageScroll: F,
		userOnRouteDone: I,
		userOnTabItemTap: L,
		userOnResize: R,
		userOnShareAppMessage: z,
		userOnShareTimeline: B,
		userOnAddToFavorites: V
	}), _e = (e, n) => {
		let r = e[WEVU_HOOKS_KEY];
		if (!r) return !1;
		let i = r[n];
		return i ? Array.isArray(i) ? i.length > 0 : typeof i == `function` : !1;
	}, Z = _.export;
	_.export = function() {
		let t = this["__wevuExposed"] ?? {}, n = typeof Z == `function` ? Z.call(this) : {};
		return n && typeof n == `object` && !Array.isArray(n) ? {
			...t,
			...n
		} : n ?? t;
	};
	let ve = {
		multipleSlots: g.multipleSlots ?? !0,
		...g
	}, Q = f[WEVU_NATIVE_SLOT_CONTEXT_KEY] === !0, { attachWevuPropKeys: ye, directPropsDerivedKeys: be, syncWevuPropsFromInstance: xe, syncWevuPropsFromValues: $, finalObservers: Se } = p$6({
		restOptions: _,
		nativeSlotContext: Q,
		propsAliases: b,
		propsDerivedKeys: x,
		userObservers: S
	}), { finalMethods: Ce } = u$7({
		userMethods: {
			...re,
			...m
		},
		runtimeMethods: l
	}), we = y$5({
		runtimeApp: c,
		watch: u,
		setup: d,
		userOnLoad: D,
		userOnUnload: O,
		userOnShow: k,
		userOnHide: A,
		userOnReady: j,
		isPage: T,
		enableOnSaveExitState: se,
		enableOnPullDownRefresh: U,
		enableOnReachBottom: W,
		enableOnPageScroll: G,
		enableOnRouteDone: ie,
		enableOnRouteDoneFallback: K,
		enableOnTabItemTap: q,
		enableOnResize: J,
		enableOnShareAppMessage: Y,
		enableOnShareTimeline: ae,
		enableOnAddToFavorites: oe,
		syncWevuPropsFromValues: $,
		effectiveOnSaveExitState: ce,
		effectiveOnPullDownRefresh: le,
		effectiveOnReachBottom: ue,
		effectiveOnPageScroll: de,
		effectiveOnRouteDone: fe,
		effectiveOnTabItemTap: pe,
		effectiveOnResize: me,
		effectiveOnShareAppMessage: he,
		effectiveOnShareTimeline: ge,
		effectiveOnAddToFavorites: X,
		hasHook: _e
	});
	return _$5({
		runtimeApp: c,
		watch: u,
		setup: d,
		restOptions: _,
		statefulHmrRegistration: {
			userObservers: S,
			userExport: Z,
			propsAliases: b,
			propsDerivedKeys: x,
			templateRefs: v,
			layoutHosts: y,
			setupLifecycle: C,
			nativeSlotContext: Q
		},
		pageLifecycleHooks: we,
		finalObservers: Se,
		userLifetimes: h,
		userPageLifetimes: ne,
		finalMethods: Ce,
		finalOptions: ve,
		applyExtraInstanceFields: H,
		templateRefs: v,
		layoutHosts: y,
		attachWevuPropKeys: ye,
		setupLifecycle: C,
		syncWevuPropsFromInstance: xe,
		syncWevuPropsFromValues: $,
		directPropsDerivedKeys: be,
		nativeSlotContext: Q,
		isPage: T,
		vueLifecycles: w,
		getRuntimeOwnerLabel: s$5,
		registerNative: p.registerNative
	});
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/define/componentDefinition.mjs
function o$5(o, s = !1) {
	let c = o.mpOptions[WEVU_SETUP_READY_KEY] === !1, l = c && o.setData ? {
		...o.setData,
		pick: o.setData.pick?.length ? [...o.setData.pick, WEVU_SETUP_READY_KEY] : void 0,
		omit: o.setData.omit?.filter((e) => e !== WEVU_SETUP_READY_KEY)
	} : o.setData, u = c ? (e, t) => {
		let r = o.setup?.(e, t);
		return t.state[WEVU_SETUP_READY_KEY] = !0, t.runtime.setupState[WEVU_SETUP_READY_KEY] = !0, r;
	} : o.setup, d = _$6({
		data: o.data,
		computed: o.computed,
		methods: o.methods,
		setData: l,
		[WEVU_BINDING_MANIFEST_KEY]: o.bindingManifest,
		[WEVU_SCOPED_SLOT_OWNER_REQUIRED_KEY]: o.scopedSlotOwnerRequired,
		[e$9]: `component`
	});
	return {
		lifecycleDefinition: c$4(d, o.methods, o.watch, u, o.mpOptions, { registerNative: s }),
		runtimeApp: d
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/define/initialComputed.mjs
var i$4 = class extends Error {};
function a$4(e) {
	if (typeof e == `function`) return e;
	let t = e?.get;
	return typeof t == `function` ? t : void 0;
}
function o$4(e) {
	return e.startsWith(`__wv_bind_`) || e.startsWith(`__wv_cls_`) || e.startsWith(`__wv_style_`);
}
function s$4(e, t) {
	if (!e.startsWith(`__wv_bind_`)) return !1;
	try {
		return !/\bthis\b/.test(Function.prototype.toString.call(t));
	} catch {
		return !1;
	}
}
function c$3(t) {
	if (t === "__wvOwnerId") return ``;
	if (t.startsWith(`__wv_bind_`)) return null;
	if (t.startsWith(`__wv_cls_`) || t.startsWith(`__wv_style_`)) return ``;
}
function l$3(e, r, i) {
	let a = /* @__PURE__ */ new Set([...Array.isArray(r?.pick) ? r.pick : [], ...i?.bindings.map((e) => e.outputPath) ?? []]);
	if (!a.size) return;
	let { shouldIncludeKey: o } = e$11(r), s = {};
	for (let n of a) {
		if (!o(n) || i$19(e, n) || n.includes(`.`) || n.includes(`[`)) continue;
		let r = c$3(n);
		r !== void 0 && (s[n] = r);
	}
	return Object.keys(s).length ? s : void 0;
}
function u$6(e) {
	let { data: c, computed: l, methods: u, setData: d } = e, f = l ? Object.keys(l) : [];
	if (!f.length) return;
	let { includeComputed: p, shouldIncludeKey: m, toPlainMaxDepth: h, toPlainMaxKeys: g, includeFunctions: _, functionPaths: v } = e$11(d);
	if (!p) return;
	let y = {}, b = /* @__PURE__ */ new Set(), x, S = (e) => {
		if (i$19(c, e) || !m(e)) return { ok: !1 };
		if (i$19(y, e)) return {
			ok: !0,
			value: y[e]
		};
		if (b.has(e)) return { ok: !1 };
		let n = a$4(l[e]);
		if (!n) return { ok: !1 };
		b.add(e);
		try {
			let t = n.call(x);
			if (t === void 0) return { ok: !1 };
			let i = u$14(t, /* @__PURE__ */ new WeakMap(), {
				maxDepth: h,
				maxKeys: g,
				includeFunctions: _,
				functionPaths: v,
				_path: e
			});
			return i === void 0 ? { ok: !1 } : (y[e] = i, {
				ok: !0,
				value: i
			});
		} catch {
			return { ok: !1 };
		} finally {
			b.delete(e);
		}
	};
	x = new Proxy(c, {
		get(e, n, r) {
			if (typeof n == `string`) {
				if (n === `data` || n === `$state`) return c;
				if (n === `props` || n === `$props` || n === `$attrs`) throw new i$4();
				if (i$19(c, n)) return Reflect.get(e, n, r);
				if (u && i$19(u, n)) {
					let e = u[n];
					return typeof e == `function` ? e.bind(x) : e;
				}
				if (l && i$19(l, n)) {
					let e = S(n);
					if (e.ok) return e.value;
					throw new i$4();
				}
				throw new i$4();
			}
			return Reflect.get(e, n, r);
		},
		has(e, n) {
			return Reflect.has(e, n) || typeof n == `string` && !!(l && i$19(l, n));
		}
	});
	for (let e of f) {
		let t = a$4(l[e]);
		(!o$4(e) || t && s$4(e, t)) && S(e);
	}
	return Object.keys(y).length ? y : void 0;
}
function d$6(e, t, n, r, i) {
	if (e !== void 0 && (!e || typeof e != `object`)) return e;
	let a = e ?? {}, o = e === void 0 ? void 0 : u$6({
		data: a,
		computed: t,
		methods: r,
		setData: n
	}), s = l$3(a, n, i);
	return o || s ? {
		...a,
		...s,
		...o
	} : e;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/define/options.mjs
var e$1 = [
	`components`,
	`computed`,
	`directives`,
	`inject`,
	`methods`,
	`props`,
	`provide`
];
var t$1 = /* @__PURE__ */ new Set(/* @__PURE__ */ `activated.attached.beforeCreate.beforeDestroy.beforeMount.beforeUnmount.beforeUpdate.created.deactivated.destroyed.detached.errorCaptured.hide.mounted.moved.onAddToFavorites.onHide.onLoad.onPageScroll.onPullDownRefresh.onReachBottom.onReady.onResize.onRouteDone.onSaveExitState.onShareAppMessage.onShareTimeline.onShow.onTabItemTap.onUnload.ready.renderTracked.renderTriggered.serverPrefetch.show.unmounted.updated`.split(`.`));
function n$1(e) {
	return e && typeof e == `object` && !Array.isArray(e) ? e : void 0;
}
function r$2(e, t) {
	return typeof e == `function` ? typeof t == `function` ? function(...n) {
		return e.apply(this, n), t.apply(this, n);
	} : e : t;
}
function i$3(e, t) {
	let i = n$1(e), a = n$1(t);
	if (!i) return a;
	if (!a) return i;
	let o = {
		...i,
		...a
	};
	for (let e of /* @__PURE__ */ new Set([...Object.keys(i), ...Object.keys(a)])) o[e] = r$2(i[e], a[e]);
	return o;
}
function a$3(e, t) {
	return e === void 0 ? t : t === void 0 ? e : function() {
		let r = typeof e == `function` ? e.call(this) : e, i = typeof t == `function` ? t.call(this) : t;
		return {
			...n$1(r) ?? {},
			...n$1(i) ?? {}
		};
	};
}
function o$3(e, t) {
	if (typeof e == `function`) return e;
	if (typeof e == `string`) {
		let n = t[e];
		return typeof n == `function` ? n : void 0;
	}
	let r = n$1(e);
	return r ? o$3(r.handler, t) : void 0;
}
function s$3(e, t) {
	if (e === void 0) return t;
	if (t === void 0) return e;
	let r = n$1(e), i = n$1(t);
	return {
		...r ?? {},
		...i ?? {},
		handler(...n) {
			return o$3(e, this)?.apply(this, n), o$3(t, this)?.apply(this, n);
		},
		immediate: !!(r?.immediate || i?.immediate),
		deep: !!(r?.deep || i?.deep)
	};
}
function c$2(e, t) {
	let r = n$1(e), i = n$1(t);
	if (!r) return i;
	if (!i) return r;
	let a = {
		...r,
		...i
	};
	for (let e of /* @__PURE__ */ new Set([...Object.keys(r), ...Object.keys(i)])) a[e] = s$3(r[e], i[e]);
	return a;
}
function l$2(e, t) {
	let n = [...Array.isArray(e) ? e : [], ...Array.isArray(t) ? t : []];
	return [...new Set(n)];
}
function u$5(o, s) {
	let u = {
		...o,
		...s
	};
	for (let t of e$1) {
		let e = n$1(o[t]), r = n$1(s[t]);
		(e || r) && (u[t] = {
			...e ?? {},
			...r ?? {}
		});
	}
	u.data = a$3(o.data, s.data), u.watch = c$2(o.watch, s.watch), u.lifetimes = i$3(o.lifetimes, s.lifetimes), u.pageLifetimes = i$3(o.pageLifetimes, s.pageLifetimes);
	for (let e of /* @__PURE__ */ new Set([...Object.keys(o), ...Object.keys(s)])) t$1.has(e) && (u[e] = r$2(o[e], s[e]));
	return (Array.isArray(o.emits) || Array.isArray(s.emits)) && (u.emits = l$2(o.emits, s.emits)), (Array.isArray(o.expose) || Array.isArray(s.expose)) && (u.expose = l$2(o.expose, s.expose)), u;
}
function d$5(e, t, r) {
	let i = n$1(t);
	if (!i || r.has(i)) return e;
	r.add(i);
	let a = e;
	if (a = d$5(a, i.extends, r), Array.isArray(i.mixins)) for (let e of i.mixins) a = d$5(a, e, r);
	let { extends: o, mixins: s, ...c } = i;
	return u$5(a, c);
}
function f$5(e) {
	return d$5({}, e, /* @__PURE__ */ new WeakSet());
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/define/optionsApi.mjs
var r$1 = Symbol(`wevu-missing-options-api-injection`);
function i$2(t) {
	if (typeof t == `string` || typeof t == `symbol`) return { from: t };
	if (!t || typeof t != `object`) return;
	let n = t;
	return {
		from: n.from,
		hasDefault: i$19(n, `default`),
		defaultValue: n.default
	};
}
function a$2(e, t) {
	return typeof e == `function` ? e.call(t) : e;
}
function o$2(e, n) {
	let o = {};
	if (Array.isArray(e)) {
		for (let n of e) (typeof n == `string` || typeof n == `symbol`) && (o[n] = l$4(n));
		return o;
	}
	if (!e || typeof e != `object`) return o;
	for (let [s, c] of Object.entries(e)) {
		let e = i$2(c);
		if (!e || e.from == null) continue;
		let l = l$4(e.from, r$1);
		o[s] = l === r$1 && e.hasDefault ? a$2(e.defaultValue, n) : l === r$1 ? void 0 : l;
	}
	return o;
}
function s$2(e, t) {
	let r = typeof e == `function` ? e.call(t) : e;
	if (r && typeof r == `object`) for (let e of Reflect.ownKeys(r)) c$6(e, Reflect.get(r, e));
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/define/props.mjs
var o$1 = `__wevu_allowNullPropInput`;
var s$1 = `allowNullPropInput`;
var c$1 = /* @__PURE__ */ new Map([
	[String, String],
	[Number, Number],
	[Boolean, Boolean],
	[Object, Object],
	[Array, Array],
	[Function, Function],
	[`String`, String],
	[`Number`, Number],
	[`Boolean`, Boolean],
	[`Object`, Object],
	[`Array`, Array],
	[`Function`, Function],
	[null, null],
	[`null`, null],
	[`Null`, null]
]);
function l$1(e) {
	return c$1.get(e);
}
function u$4(e, t = []) {
	if (Array.isArray(e)) {
		for (let n of e) u$4(n, t);
		return t;
	}
	let n = l$1(e);
	return n !== void 0 && !t.includes(n) && t.push(n), t;
}
function d$4(e) {
	if (e === void 0) return [];
	let t = u$4(e).filter((e) => e !== null);
	return t.length > 0 ? t : [null];
}
function f$4(e, t) {
	let n = d$4(t);
	if (n.length !== 0 && (e.type = n[0], n.length > 1)) {
		let t = [];
		for (let e of n.slice(1)) t.includes(e) || t.push(e);
		t.length > 0 && (e.optionalTypes = t);
	}
}
function p$5(e) {
	i$19(e, `value`) || (e.type === String ? e.value = `` : e.type === Number ? e.value = 0 : e.type === Boolean ? e.value = !1 : e.type === Array && (e.value = []));
}
function m$5(e, t, n) {
	if (!n || e.type === null) return;
	let r = t && typeof t == `object` && !Array.isArray(t) ? t : void 0, i = u$4(r ? [r.type, r.optionalTypes] : t), a = i.includes(null), o = i.filter((e) => e !== null).length > 1, s = r?.required !== !0;
	(a || o || s) && (a || p$5(e), e.type = null, delete e.optionalTypes);
}
function h$6(e, t) {
	let n = {};
	return e && Object.entries(e).forEach(([e, r]) => {
		if (r !== void 0) {
			if (r === null) n[e] = { type: null };
			else if (Array.isArray(r) || typeof r == `function`) {
				let i = {};
				f$4(i, r), i$19(i, `type`) || (i.type = null), m$5(i, r, t), n[e] = i;
			} else if (typeof r == `object`) {
				if (e.endsWith(`Modifiers`) && Object.keys(r).length === 0) {
					n[e] = {
						type: Object,
						value: {}
					};
					return;
				}
				let i = {};
				if (`type` in r && r.type !== void 0 && f$4(i, r.type), Array.isArray(r.optionalTypes)) {
					let e = r.optionalTypes.map((e) => l$1(e)).filter((e) => e != null);
					if (e.length > 0) {
						let t = Array.isArray(i.optionalTypes) ? i.optionalTypes : [];
						for (let n of e) n !== i.type && (t.includes(n) || t.push(n));
						t.length > 0 && (i.optionalTypes = t);
					}
				}
				`observer` in r && (typeof r.observer == `function` || typeof r.observer == `string`) && (i.observer = r.observer);
				let o = `default` in r ? r.default : r.value;
				o !== void 0 && (i.value = typeof o == `function` ? o() : o), i$19(i, `type`) || (i.type = null), m$5(i, r, t), n[e] = i;
			}
		}
	}), n;
}
function g$6(c, l, u) {
	let d = !!(c[o$1] ?? c[s$1]), { [o$1]: f, [s$1]: p, ...m } = c, g = c.properties, _ = g && typeof g == `object` && Object.keys(g).length > 0 ? g : void 0, v = u ?? _, y = !!(l || v), b = (o) => {
		let s = { ...o ?? {} };
		return c["__wevuNativeSlotContext"] !== !0 || (s["__wv_nativeDeclaration"] = {
			type: Array,
			value: []
		}), y && (i$19(s, "__wvSlotOwnerId") || (s["__wvSlotOwnerId"] = {
			type: String,
			value: ``
		}), i$19(s, "__wvSlotScope") || (s["__wvSlotScope"] = {
			type: null,
			value: null
		}), i$19(s, "vueSlots") || (s["vueSlots"] = {
			type: null,
			value: null
		})), s;
	};
	if (v) {
		let { properties: e, ...t } = m, n = v, r = h$6(l, d);
		return {
			...t,
			properties: b({
				...r,
				...n
			})
		};
	}
	return {
		...m,
		properties: b(h$6(l, d))
	};
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/define.mjs
var S$4 = /* @__PURE__ */ new WeakMap();
function C$3(e, t) {
	let n = { ...t ?? {} };
	if (!e || typeof e != `object`) return n;
	for (let [t, r] of Object.entries(e)) r && typeof r == `object` && i$19(r, `value`) && (n[t] = r.value);
	return n;
}
function w$2(e, t) {
	return Array.isArray(e?.pick) && e.pick.includes("__wvOwnerId") || t?.features?.scopedSlots === !0 && c$15(t, "__wvOwnerId");
}
function T(e) {
	return !!e.__wevu_isPage;
}
function E(e) {
	let t = e.properties;
	return !!(t && typeof t == `object` && ("__wvSlotOwnerId" in t || "__wvSlotScope" in t));
}
function D(e, t) {
	return t?.strategy !== `patch` || !E(e) ? t : {
		...t,
		strategy: `diff`
	};
}
function O(e, t = !1) {
	let { lifecycleDefinition: n, runtimeApp: r } = o$5(e, t), i = {
		__wevu_runtime: r,
		__wevu_options: e
	};
	return S$4.set(i, n), i;
}
function k$1(e) {
	return A$1(e, !0);
}
function A$1(r, o) {
	let { __typeProps: s, [WEVU_SCOPED_SLOT_OWNER_REQUIRED_KEY]: c, data: l, computed: p, methods: S, setData: E, watch: k, setup: A, props: j, inject: M, provide: N, allowFunctionProps: P, [WEVU_BINDING_MANIFEST_KEY]: F, [WEVU_CSS_MODULES_KEY]: I, ...L } = f$5(l$10(r)), R = s$15(F), z = L[WEVU_FUNCTION_PROP_PATHS_KEY], B = Array.isArray(z) ? [...new Set(z.filter((e) => typeof e == `string` && e.length > 0))] : [];
	delete L[WEVU_FUNCTION_PROP_PATHS_KEY];
	let V = D(L, P === !0 ? {
		...E ?? {},
		includeFunctions: !0,
		functionPaths: B
	} : P === !1 ? E : B.length ? {
		...E ?? {},
		functionPaths: B
	} : E), H = g$6(L, j, L.properties), U = C$3(H.properties, S), W = typeof l == `function` ? () => l.call(U) : l, G = typeof A == `function` || M != null || N != null || I ? ((e, n) => {
		I && typeof I == `object` && (n.instance["__wevuCssModules"] = I);
		let r = n?.proxy ?? n?.instance ?? Object.create(null), i = o$2(M, r), a = typeof A == `function` ? e$5(A, e, n) : void 0, o = o$8({
			...i,
			...I ?? {}
		}, a);
		n && Object.keys(o).length && c$8(n.runtime, n.instance, o), N != null && s$2(N, r);
	}) : void 0, K = typeof W == `function` ? W() : W, q = K && typeof K == `object` ? Reflect.get(K, WEVU_SLOT_OWNER_ID_KEY) : void 0, J = w$2(V, R), Y = J ? a$16(`scopedSlots`, `defineComponent(scoped-slot owner metadata)`) : void 0, Z = d$6(J ? {
		...K && typeof K == `object` ? K : {},
		[WEVU_SLOT_OWNER_ID_KEY]: T(L) ? q || Y?.allocateOwnerId() : q || ``
	} : K, p, V, S, R), Q = Z === void 0 ? H : {
		...H,
		data: Z
	};
	return O({
		scopedSlotOwnerRequired: c === !0,
		data: W,
		computed: p,
		methods: S,
		setData: V,
		bindingManifest: R,
		watch: k,
		setup: G,
		mpOptions: Q
	}, o);
}
function P(e) {
	let t = e[WEVU_NATIVE_DOM_COMPONENT_KEY];
	if (typeof t == `function`) {
		t();
		return;
	}
	let n = e.allowNullPropInput ?? !0;
	k$1({
		...e,
		allowNullPropInput: n,
		__wevu_allowNullPropInput: n
	});
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/inlineDataset.mjs
var e = /&amp;/g;
var t = /&quot;/g;
var n = /&#34;/g;
var r = /&apos;/g;
var i$1 = /&#39;/g;
var a$1 = /&lt;/g;
var o = /&gt;/g;
var s = /^(?:0|[1-9]\d*)$/;
var c = /[^a-z0-9]+/gi;
var l = /^-+|-+$/g;
var u$3 = /-([a-z0-9])/g;
var d$3 = /[-_]/g;
function f$3(e) {
	if (typeof e == `number` && Number.isFinite(e)) return e;
	if (typeof e == `string` && e.trim()) {
		let t = e.trim();
		return s.test(t) ? Number(t) : t;
	}
}
function p$4(e) {
	return e.trim().replace(c, `-`).replace(l, ``).toLowerCase();
}
function m$4(e, t) {
	let n = t.replace(d$3, ``).toLowerCase();
	for (let [t, r] of Object.entries(e)) if (t.replace(d$3, ``).toLowerCase() === n) return r;
}
function h$5(e, t) {
	let n = p$4(t && typeof t == `object` && `type` in t && typeof t.type == `string` ? t.type : ``);
	if (!n) return;
	let r = n.replace(u$3, (e, t) => t.toUpperCase());
	if (r) return `${e}${r[0].toUpperCase()}${r.slice(1)}`;
}
var g$5 = {
	wvEventDetail: [`wd`, `wvEventDetail`],
	wvHandler: [`wh`, `wvHandler`],
	wvInlineId: [`wi`, `wvInlineId`]
};
function _$4(s) {
	return s.replace(e, `&`).replace(t, `"`).replace(n, `"`).replace(r, `'`).replace(i$1, `'`).replace(a$1, `<`).replace(o, `>`);
}
function v$3(e, t, n) {
	let r = g$5[t] ?? [t];
	for (let t of r) {
		let r = h$5(t, n);
		if (r && e[r] !== void 0) return e[r];
		if (r) {
			let t = m$4(e, r);
			if (t !== void 0) return t;
		}
	}
	for (let t of r) {
		if (e[t] !== void 0) return e[t];
		let n = m$4(e, t);
		if (n !== void 0) return n;
	}
}
function y$4(e) {
	return f$3(e);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/templateRefs/helpers.mjs
function u$2(e) {
	return e.kind === `component`;
}
function d$2(e) {
	return new Proxy(e, {
		get(e, t, n) {
			let r = Reflect.get(e, t, n);
			return s$18(r) ? r.value : r;
		},
		set(e, t, n, r) {
			let a = e[t];
			return s$18(a) && !s$18(n) ? (a.value = n, !0) : Reflect.set(e, t, n, r);
		}
	});
}
function f$2(e, t) {
	let n = e.__wevuExposeProxy;
	if (n && e.__wevuExposeRaw === t) return n;
	let r = d$2(t);
	try {
		Object.defineProperty(e, "__wevuExposeProxy", {
			value: r,
			configurable: !0,
			enumerable: !1,
			writable: !1
		}), Object.defineProperty(e, "__wevuExposeRaw", {
			value: t,
			configurable: !0,
			enumerable: !1,
			writable: !1
		});
	} catch {
		e.__wevuExposeProxy = r, e.__wevuExposeRaw = t;
	}
	return r;
}
function p$3(e, t, n) {
	if ((!t || typeof t != `object`) && !n) return e;
	let r = t && typeof t == `object` ? t : Object.create(null), i = () => {
		let e = n?.();
		return e && typeof e == `object` ? e : r;
	};
	L$1(e);
	return t$10(new Proxy(e, {
		get(e, t, n) {
			if (t === `__r_raw`) return e;
			if (t === `__r_isReactive` || t === `__r_isReadonly`) return !1;
			if (Reflect.has(e, t)) return Reflect.get(e, t, n);
			let r = i(), a = r[t];
			return typeof a == `function` ? a.bind(r) : a;
		},
		set(e, t, n, r) {
			if (Reflect.has(e, t)) return Reflect.set(e, t, n, r);
			let a = i();
			return t in a, a[t] = n, !0;
		},
		has(e, t) {
			return Reflect.has(e, t) || t in i();
		},
		ownKeys(e) {
			return [.../* @__PURE__ */ new Set([...Reflect.ownKeys(e), ...Reflect.ownKeys(i())])];
		},
		getOwnPropertyDescriptor(e, t) {
			if (Reflect.has(e, t)) return Object.getOwnPropertyDescriptor(e, t);
			let n = Object.getOwnPropertyDescriptor(i(), t);
			return n && {
				...n,
				configurable: !0
			};
		}
	}));
}
function m$3(r) {
	if (!r || typeof r != `object`) return r ?? null;
	let i = r;
	if (i.__wevu && !i["__wevuReadyCalled"]) return null;
	let a = i[WEVU_EXPOSED_KEY];
	return a && typeof a == `object` ? f$2(i, a) : i["$wevu"]?.proxy ? i[WEVU_PUBLIC_RUNTIME_KEY].proxy : r;
}
function h$4(e) {
	return e[WEVU_TEMPLATE_REF_MAP_KEY];
}
function g$4(e, t, n) {
	if (!e) return;
	let r = e.get(t);
	r && (r.value = n);
}
function _$3(e, t, n = e) {
	let r = n.__wevu?.proxy ?? n, a;
	if (t.get) try {
		a = t.get.call(r);
	} catch {
		a = void 0;
	}
	if (a == null && t.name) {
		let n = e.__wevu?.setupState?.[t.name];
		(s$18(n) || typeof n == `function`) && (a = n);
	}
	return a == null && t.name && (a = t.name), typeof a == `function` ? {
		type: `function`,
		fn: a
	} : s$18(a) ? {
		type: `ref`,
		ref: a
	} : typeof a == `string` && a ? {
		type: `name`,
		name: a
	} : t.name ? {
		type: `name`,
		name: t.name
	} : { type: `skip` };
}
function v$2(e) {
	let t = e.__wevu?.state ?? e, n = t.$refs;
	if (n && typeof n == `object`) return n;
	let r = t$10(Object.create(null));
	return Object.defineProperty(t, "$refs", {
		value: r,
		configurable: !0,
		enumerable: !1,
		writable: !1
	}), r;
}
function y$3(e) {
	let t = e;
	if (t && typeof t.createSelectorQuery == `function`) return t.createSelectorQuery();
	if (!o$22(`globalCreateSelectorQuery`)) return null;
	let n = f$15();
	if (n && typeof n.createSelectorQuery == `function`) {
		let e = n.createSelectorQuery();
		return e ? m$15().selectorQueryScopeByIn && typeof e.in == `function` ? e.in(t) : e : null;
	}
	return null;
}
function b$3(e, t, n, r, i) {
	let a = y$3(e);
	return a ? (r(n.multiple ? a.selectAll(t) : a.select(t)), new Promise((e) => {
		a.exec((t) => {
			let r = Array.isArray(t) ? t[0] : null;
			n.index != null && Array.isArray(r) && (r = r[n.index] ?? null), i && i(r ?? null), e(r ?? null);
		});
	})) : (i && i(null), Promise.resolve(null));
}
function x$3(e, t, n) {
	return t$10({
		selector: t,
		boundingClientRect: (r) => b$3(e, t, n, (e) => e.boundingClientRect(), r),
		scrollOffset: (r) => b$3(e, t, n, (e) => e.scrollOffset(), r),
		fields: (r, i) => b$3(e, t, n, (e) => e.fields(r), i),
		node: (r) => b$3(e, t, n, (e) => e.node(), r)
	});
}
function S$3(e, t) {
	let n = e;
	if (!n) return t.inFor ? t$10([]) : null;
	if (t.inFor) {
		if (typeof n.selectAllComponents == `function`) {
			let r = n.selectAllComponents(t.selector);
			return t$10((Array.isArray(r) ? r : []).map((r, i) => p$3(x$3(e, t.selector, {
				multiple: !0,
				index: i
			}), m$3(r), () => {
				let e = n.selectAllComponents(t.selector);
				return m$3(Array.isArray(e) ? e[i] : null);
			})));
		}
		return t$10([]);
	}
	let r = x$3(e, t.selector, { multiple: !1 });
	if (typeof n.selectComponent != `function`) return r;
	let i = n.selectComponent(t.selector);
	if (!i) return null;
	let a = m$3(i);
	return a ? p$3(r, a, () => m$3(n.selectComponent(t.selector))) : null;
}
function C$2(e, t, n) {
	if (t.inFor) return t$10((Array.isArray(n) ? n : []).map((n, r) => x$3(e, t.selector, {
		multiple: !0,
		index: r
	})));
	return n ? x$3(e, t.selector, { multiple: !1 }) : null;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/layoutBridge.mjs
function u$1(e) {
	return Array.from(new Set(Array.isArray(e) ? e : [e])).filter((e) => typeof e == `string` && e.length > 0);
}
function d$1(e) {
	if (!e || typeof e != `object`) return [];
	let t = [], n = typeof e.route == `string` ? e.route.replace(/^\/+/, ``) : ``;
	n && t.push(`route:${n}`);
	for (let [n, r] of [[`webview`, `__wxWebviewId__`], [`exparser`, `__wxExparserNodeId__`]]) {
		let i = e[r];
		(typeof i == `number` || typeof i == `string`) && t.push(`${n}:${String(i)}`);
	}
	return Array.from(new Set(t));
}
function f$1() {
	let e = /* @__PURE__ */ new Map();
	function t(t, n, r) {
		let i = u$1(t);
		if (i.length === 0 || r.length === 0) return null;
		for (let t of r) {
			let r = e.get(t) ?? /* @__PURE__ */ new Map();
			for (let e of i) r.set(e, n);
			e.set(t, r);
		}
		return i;
	}
	function n(t, n, r) {
		let i = u$1(t);
		if (i.length === 0 || r.length === 0) return !1;
		let a = !1;
		for (let t of r) {
			let r = e.get(t);
			if (r) {
				for (let e of i) r.get(e) === n && (r.delete(e), a = !0);
				r.size === 0 && e.delete(t);
			}
		}
		return a;
	}
	function r(t, n) {
		return n.map((n) => e.get(n)?.get(t)).find(Boolean);
	}
	function i(e, t, n) {
		let i = r(e, t);
		return i ? n(i, e) ?? null : null;
	}
	function a(e, t, n, r = {}) {
		let o = r.retries ?? 20, s = r.interval ?? 16, c = i(e, t(), n);
		return c || o <= 0 ? Promise.resolve(c) : new Promise((i) => {
			setTimeout(() => {
				i(a(e, t, n, {
					...r,
					retries: o - 1
				}));
			}, s);
		});
	}
	return {
		register: t,
		resolveBridge: r,
		resolveHost: i,
		unregister: n,
		waitForHost: a
	};
}
var p$2 = f$1();
function m$2() {
	let e = s$20();
	return e[e.length - 1];
}
function h$3(e) {
	return d$1(e);
}
function g$3(e) {
	if (!e || typeof e != `object`) return;
	let r = e[WEVU_PUBLIC_RUNTIME_KEY]?.state?.[WEVU_NATIVE_INSTANCE_KEY];
	if (r && typeof r == `object`) return r;
	let i = e.$state?.[WEVU_NATIVE_INSTANCE_KEY];
	return i && typeof i == `object` ? i : e["__wevuNativeInstance"] && typeof e["__wevuNativeInstance"] == `object` ? e[WEVU_NATIVE_INSTANCE_KEY] : e;
}
function _$2(e, t = /* @__PURE__ */ new Set()) {
	if (!e || typeof e != `object` || t.has(e)) return m$2();
	if (t.add(e), typeof e.__wevuSetPageLayout == `function`) return e;
	let n = g$3(e);
	if (n && n !== e) {
		let e = _$2(n, t);
		if (e) return e;
	}
	let r = e.$;
	if (r && typeof r == `object`) {
		let e = _$2(r, t);
		if (e) return e;
	}
	let i = n ?? e, a = i.selectOwnerComponent;
	if (typeof a == `function`) try {
		let e = a.call(i);
		if (e && e !== i) {
			let n = _$2(e, t);
			if (n) return n;
		}
	} catch {}
	return m$2();
}
function y$2(e, t) {
	return e.find((e) => e.key === t);
}
function b$2(e, t) {
	let n = e?.selectComponent;
	if (typeof n != `function`) return null;
	try {
		return n.call(e, t) ?? null;
	} catch {
		return null;
	}
}
function x$2(e, t) {
	if (!e.refName) return null;
	let r = h$4(t), i = t["$wevu"]?.state?.$refs ?? t.__wevu?.state?.$refs ?? t.$state?.$refs ?? t.$refs, a = r?.get(e.refName)?.value ?? i?.[e.refName];
	return Array.isArray(a) ? a[0] ?? null : a ?? null;
}
function S$2(e, t) {
	let n = g$3(t), r = n && typeof n == `object` ? Object.create(n) : {};
	return Object.assign(r, { selectComponent(r) {
		let i = y$2(e, r);
		return i && (i.kind === `component` || !i.kind) ? x$2(i, t) || (b$2(n, i.selector) ?? b$2(m$2(), i.selector) ?? null) : null;
	} });
}
function C$1(t, n) {
	let r = n ?? s$19(), a = _$2(r), o = h$3(a);
	return !r || !a || o.length === 0 || !p$2.register(t, r, o) ? !1 : (r[WEVU_LAYOUT_BRIDGE_PAGE_KEYS] = o, !0);
}
function w$1(t, n) {
	let r = n ?? s$19(), a = _$2(r), o = r?.["__wevuLayoutBridgePageKeys"] ?? h$3(a);
	if (!r || !Array.isArray(o) || o.length === 0) return !1;
	let s = p$2.unregister(t, r, o);
	return delete r[WEVU_LAYOUT_BRIDGE_PAGE_KEYS], s;
}
function k(e, t) {
	if (!e.length) return null;
	let n = t ?? s$19();
	if (!n) return null;
	let r = S$2(e, n);
	return C$1(e.map((e) => e.key), r), r;
}
function A(e, t) {
	if (!e.length) return !1;
	let n = t ?? s$19();
	return n ? w$1(e.map((e) => e.key), n) : !1;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/pageLayout.mjs
function u() {
	let e = l$5();
	if (e) return e;
	let t = s$20();
	return t[t.length - 1];
}
function p$1(e, t, n) {
	let r = e.__wevuPageLayoutState;
	r && (r.name = t, r.props = { ...n });
}
function h$2(e, t) {
	let n = s$19()?.[WEVU_PAGE_LAYOUT_SETTER_KEY];
	if (typeof n == `function`) {
		n(e, t);
		return;
	}
	let i = u()?.[WEVU_PAGE_LAYOUT_SETTER_KEY];
	if (typeof i == `function`) i(e, t);
	else throw Error(`setPageLayout() 未找到当前页面实例。请在页面 setup()、事件回调或当前页面上下文中调用。`);
}
function g$2(e) {
	return e === !1 ? WEVU_PAGE_LAYOUT_NONE : e;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/templateRefs.mjs
var m$1 = /* @__PURE__ */ new WeakMap();
function h$1(e) {
	let t = m$1.get(e);
	return t || (t = { generation: 0 }, m$1.set(e, t)), t;
}
function g$1(e, t) {
	let n = h$1(e), r = h$1(t), i = {
		target: e,
		assignmentTarget: t,
		runtime: e.__wevu,
		assignmentRuntime: t.__wevu,
		owner: n,
		assignmentOwner: r,
		assignmentGeneration: r.generation,
		completions: [],
		settled: !1
	};
	return n.current = i, i;
}
function _$1(e) {
	return !e.settled && e.owner.current === e && e.target.__wevu === e.runtime && e.assignmentTarget.__wevu === e.assignmentRuntime && e.assignmentOwner.generation === e.assignmentGeneration;
}
function v$1(e, t = !1, n) {
	if (e.settled) return;
	e.settled = !0, e.owner.current === e && (e.owner.current = void 0);
	let r = t && !e.completions.length, i = n;
	for (let a of e.completions) try {
		t ? a.onRejected ? a.onRejected(n) : r || (r = !0, i = n) : a.onResolved?.();
	} catch (e) {
		r || (r = !0, i = e);
	}
	if (e.completions.length = 0, r) throw i;
}
function y$1(n) {
	let { target: r, assignmentTarget: a } = n;
	try {
		let m = r[WEVU_TEMPLATE_REFS_KEY];
		if (!_$1(n) || !m?.length || !r["__wevuReadyCalled"] || !r.__wevu) {
			v$1(n);
			return;
		}
		let h = h$4(a), g = m.filter((e) => !u$2(e)), y = m.filter((e) => u$2(e)).map((e) => ({
			binding: e,
			value: S$3(r, e)
		})), b = (e) => {
			if (!_$1(n)) return;
			let t = v$2(a), o = /* @__PURE__ */ new Map(), s = /* @__PURE__ */ new Set(), l = n.runtime?.proxy ?? r;
			for (let { binding: t, value: i } of e) {
				if (!_$1(n)) return;
				let e = _$3(a, t, r);
				if (!_$1(n)) return;
				if (e.type === `function`) {
					if (t.inFor && Array.isArray(i) && i.length) for (let t of i) {
						if (!_$1(n)) return;
						e.fn.call(l, t);
					}
					else e.fn.call(l, t.inFor && Array.isArray(i) ? null : i ?? null);
				} else if (e.type === `ref`) e.ref.value = i;
				else if (e.type === `name`) {
					s.add(e.name);
					let n = o.get(e.name) ?? {
						values: [],
						count: 0,
						hasFor: !1
					};
					n.count += 1, n.hasFor = n.hasFor || t.inFor, t.inFor ? Array.isArray(i) && n.values.push(...i) : i != null && n.values.push(i), o.set(e.name, n);
				}
			}
			for (let [e, r] of o) {
				if (!_$1(n)) return;
				let a;
				if (a = r.values.length ? r.hasFor || r.values.length > 1 || r.count > 1 ? t$10(r.values) : r.values[0] : r.hasFor ? t$10([]) : null, t[e] = a, !_$1(n)) return;
				g$4(h, e, a);
			}
			for (let e of Object.keys(t)) {
				if (!_$1(n)) return;
				s.has(e) || delete t[e];
			}
		}, x = g.length ? y$3(r) : null;
		if (!x) {
			b(y), v$1(n);
			return;
		}
		for (let e of g) (e.inFor ? x.selectAll(e.selector) : x.select(e.selector)).boundingClientRect();
		x.exec((e) => {
			if (!n.settled) {
				try {
					if (_$1(n)) {
						let t = g.map((t, n) => ({
							binding: t,
							value: C$2(r, t, Array.isArray(e) ? e[n] : null)
						}));
						b([...y, ...t]);
					}
				} catch (e) {
					v$1(n, !0, e);
					return;
				}
				v$1(n);
			}
		});
	} catch (e) {
		if (n.settled) throw e;
		v$1(n, !0, e);
	}
}
function b$1(e, t) {
	let n = m$1.get(e);
	n && (n.current = void 0), t?.();
}
function x$1(e, i, a = e, o) {
	if (!e["__wevuTemplateRefs"]?.length) {
		b$1(e, i);
		return;
	}
	let s = h$1(e), c = s.pending;
	if (c && c.assignmentTarget === a && _$1(c)) {
		(i || o) && c.completions.push({
			onResolved: i,
			onRejected: o
		});
		return;
	}
	let l = g$1(e, a);
	(i || o) && l.completions.push({
		onResolved: i,
		onRejected: o
	}), s.pending = l, e[WEVU_TEMPLATE_REFS_PENDING_KEY] = !0, u$23(() => {
		s.pending === l && (s.pending = void 0, e["__wevuTemplateRefsPending"] = !1), y$1(l);
	});
}
function S$1(e, r = e) {
	let o = m$1.get(e);
	o && (o.generation += 1, o.current = void 0, o.pending = void 0, e["__wevuTemplateRefsPending"] = !1);
	let s = e[WEVU_TEMPLATE_REFS_KEY];
	if (!s || !s.length) return;
	let u = v$2(r), d = e.__wevu?.proxy ?? e, h = /* @__PURE__ */ new Set(), g = h$4(r);
	e$6([...s.map((t) => () => {
		let n = _$3(r, t, e), a = t.inFor ? t$10([]) : null;
		n.type === `function` ? n.fn.call(d, null) : n.type === `ref` ? n.ref.value = a : n.type === `name` && (h.add(n.name), u[n.name] = a, g$4(g, n.name, a));
	}), () => {
		for (let e of Object.keys(u)) h.has(e) || delete u[e];
	}]);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/features/templateRefs.mjs
var i = {
	attachBindings(t, n) {
		Object.defineProperty(t, WEVU_TEMPLATE_REFS_KEY, {
			value: n,
			configurable: !0,
			enumerable: !1,
			writable: !1
		});
	},
	hasBindings(t) {
		let n = t[WEVU_TEMPLATE_REFS_KEY];
		return Array.isArray(n) && n.length > 0;
	},
	schedule: x$1,
	scheduleOwner(e) {
		let t = e.selectOwnerComponent;
		if (typeof t == `function`) try {
			let n = t.call(e);
			n && n !== e && x$1(n);
		} catch {}
	},
	clear: S$1
};
function a() {
	i$18(`templateRefs`, i);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/features/layout.mjs
var d = {
	attachPageSetter(e) {
		e[WEVU_PAGE_LAYOUT_SETTER_KEY] = (r, i) => {
			let a = e.__wevu?.state;
			if (!a || typeof a != `object`) return;
			a[WEVU_PAGE_LAYOUT_NAME_KEY] = g$2(r);
			let o = r === !1 ? {} : i ?? {};
			a[WEVU_PAGE_LAYOUT_PROPS_KEY] = o, p$1(e, r, o);
		};
	},
	attachHosts(t, n) {
		if (!t.length || n["__wevuLayoutHostBridge"]) return;
		let r = k(t, n);
		r && (n["__wevuLayoutHostBridge"] = r);
	},
	detachHosts(t, n) {
		let r = n[WEVU_LAYOUT_HOST_BRIDGE_KEY];
		t.length && r && e$6([() => A(t, r), () => {
			delete n["__wevuLayoutHostBridge"];
		}]);
	}
};
function f() {
	a(), i$18(`layout`, d);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/scopedSlots.mjs
function p() {
	let e = p$17() ?? Object.create(null);
	return e["__wevuScopedSlotOwnerStore"] instanceof Map || (e["__wevuScopedSlotOwnerStore"] = /* @__PURE__ */ new Map()), typeof e["__wevuScopedSlotOwnerSeed"] != `number` && (e["__wevuScopedSlotOwnerSeed"] = 0), {
		globalObject: e,
		ownerStore: e[WEVU_SCOPED_SLOT_OWNER_STORE_KEY]
	};
}
function m() {
	let { globalObject: e } = p();
	return e[WEVU_SCOPED_SLOT_OWNER_SEED_KEY] += 1, `wv${e[WEVU_SCOPED_SLOT_OWNER_SEED_KEY]}`;
}
function h(e, t, n, r) {
	let { ownerStore: i } = p(), a = i.get(e) ?? {
		snapshot: {},
		proxy: n,
		subscribers: /* @__PURE__ */ new Set()
	}, o = !c$13(a.snapshot, t, 20, { keys: 1e4 }), s = a.proxy !== n;
	if (a.snapshot = t, a.proxy = n, a.target = r ?? a.target, i.set(e, a), (o || s) && a.subscribers.size) for (let e of a.subscribers) try {
		e(t, n);
	} catch {}
}
function g(e) {
	let { ownerStore: t } = p();
	t.delete(e);
}
function _(e, t) {
	let { ownerStore: n } = p(), r = n.get(e) ?? {
		snapshot: {},
		proxy: void 0,
		subscribers: /* @__PURE__ */ new Set()
	};
	return r.subscribers.add(t), n.set(e, r), () => {
		let r = n.get(e);
		r && r.subscribers.delete(t);
	};
}
function v(e) {
	let { ownerStore: t } = p();
	return t.get(e)?.proxy;
}
function y(e) {
	let { ownerStore: t } = p();
	return t.get(e)?.snapshot;
}
function b(e) {
	let { ownerStore: t } = p();
	return t.get(e)?.target;
}
function x(e) {
	let t = e.__wevu_cloneDispatchedSnapshot;
	return typeof t == `function` ? t() : typeof e.snapshot == `function` ? e.snapshot() : {};
}
var S = /* @__PURE__ */ new Set([
	WEVU_SLOT_OWNER_ID_KEY,
	WEVU_SLOT_OWNER_ID_PROP,
	WEVU_SLOT_OWNER_KEY,
	WEVU_SLOT_OWNER_PROXY_KEY,
	WEVU_SLOT_PROPS_DATA_KEY,
	WEVU_SLOT_PROPS_KEY,
	WEVU_SLOT_SCOPE_KEY
]);
function C(e, t) {
	if (t && typeof t == `object`) for (let [n, r] of Object.entries(t)) S.has(n) || (e[n] = r);
}
function w(n, r, a, o) {
	try {
		n[WEVU_RUNTIME_OWNER_ID_KEY] = a;
	} catch {}
	try {
		r.state[WEVU_SLOT_OWNER_ID_KEY] = a;
	} catch {}
	try {
		n[WEVU_SLOT_OWNER_ID_KEY] = a;
	} catch {}
	try {
		let e = n.data;
		e && typeof e == `object` && (e["__wvOwnerId"] = a);
	} catch {}
	let s = o?.deferSnapshot ? {} : x(r);
	C(s, n["__wevuProps"] ?? n.properties), h(a, s, r.proxy, n);
}
Object.defineProperty(exports, "C", {
	enumerable: true,
	get: function() {
		return C;
	}
});
Object.defineProperty(exports, "P", {
	enumerable: true,
	get: function() {
		return P;
	}
});
Object.defineProperty(exports, "WEVU_BINDING_MANIFEST_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_BINDING_MANIFEST_KEY;
	}
});
Object.defineProperty(exports, "WEVU_INLINE_HANDLER", {
	enumerable: true,
	get: function() {
		return WEVU_INLINE_HANDLER;
	}
});
Object.defineProperty(exports, "WEVU_INLINE_MAP_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_INLINE_MAP_KEY;
	}
});
Object.defineProperty(exports, "WEVU_LAYOUT_HOSTS_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_LAYOUT_HOSTS_KEY;
	}
});
Object.defineProperty(exports, "WEVU_NATIVE_SLOT_CONTEXT_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_NATIVE_SLOT_CONTEXT_KEY;
	}
});
Object.defineProperty(exports, "WEVU_OWNER_HANDLER", {
	enumerable: true,
	get: function() {
		return WEVU_OWNER_HANDLER;
	}
});
Object.defineProperty(exports, "WEVU_PROPS_DERIVED_KEYS_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_PROPS_DERIVED_KEYS_KEY;
	}
});
Object.defineProperty(exports, "WEVU_PROPS_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_PROPS_KEY;
	}
});
Object.defineProperty(exports, "WEVU_PUBLIC_RUNTIME_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_PUBLIC_RUNTIME_KEY;
	}
});
Object.defineProperty(exports, "WEVU_RUNTIME_OWNER_ID_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_RUNTIME_OWNER_ID_KEY;
	}
});
Object.defineProperty(exports, "WEVU_SCOPED_SLOT_CREATOR_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_SCOPED_SLOT_CREATOR_KEY;
	}
});
Object.defineProperty(exports, "WEVU_SCOPED_SLOT_OWNER_REQUIRED_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_SCOPED_SLOT_OWNER_REQUIRED_KEY;
	}
});
Object.defineProperty(exports, "WEVU_SLOT_FUNCTION_TOKEN", {
	enumerable: true,
	get: function() {
		return WEVU_SLOT_FUNCTION_TOKEN;
	}
});
Object.defineProperty(exports, "WEVU_SLOT_OWNER_ID_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_SLOT_OWNER_ID_KEY;
	}
});
Object.defineProperty(exports, "WEVU_SLOT_OWNER_ID_PROP", {
	enumerable: true,
	get: function() {
		return WEVU_SLOT_OWNER_ID_PROP;
	}
});
Object.defineProperty(exports, "WEVU_SLOT_OWNER_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_SLOT_OWNER_KEY;
	}
});
Object.defineProperty(exports, "WEVU_SLOT_OWNER_PROXY_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_SLOT_OWNER_PROXY_KEY;
	}
});
Object.defineProperty(exports, "WEVU_SLOT_PROPS_DATA_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_SLOT_PROPS_DATA_KEY;
	}
});
Object.defineProperty(exports, "WEVU_SLOT_PROPS_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_SLOT_PROPS_KEY;
	}
});
Object.defineProperty(exports, "WEVU_SLOT_SCOPE_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_SLOT_SCOPE_KEY;
	}
});
Object.defineProperty(exports, "WEVU_TEMPLATE_REFS_KEY", {
	enumerable: true,
	get: function() {
		return WEVU_TEMPLATE_REFS_KEY;
	}
});
Object.defineProperty(exports, "_", {
	enumerable: true,
	get: function() {
		return _;
	}
});
Object.defineProperty(exports, "_$1", {
	enumerable: true,
	get: function() {
		return _$4;
	}
});
Object.defineProperty(exports, "_$2", {
	enumerable: true,
	get: function() {
		return _$6;
	}
});
Object.defineProperty(exports, "a", {
	enumerable: true,
	get: function() {
		return a;
	}
});
Object.defineProperty(exports, "a$1", {
	enumerable: true,
	get: function() {
		return a$16;
	}
});
Object.defineProperty(exports, "b", {
	enumerable: true,
	get: function() {
		return b;
	}
});
Object.defineProperty(exports, "c", {
	enumerable: true,
	get: function() {
		return c$13;
	}
});
Object.defineProperty(exports, "e", {
	enumerable: true,
	get: function() {
		return e$6;
	}
});
Object.defineProperty(exports, "e$1", {
	enumerable: true,
	get: function() {
		return e$17;
	}
});
Object.defineProperty(exports, "f", {
	enumerable: true,
	get: function() {
		return f;
	}
});
Object.defineProperty(exports, "g", {
	enumerable: true,
	get: function() {
		return g;
	}
});
Object.defineProperty(exports, "g$1", {
	enumerable: true,
	get: function() {
		return g$7;
	}
});
Object.defineProperty(exports, "h", {
	enumerable: true,
	get: function() {
		return h;
	}
});
Object.defineProperty(exports, "h$1", {
	enumerable: true,
	get: function() {
		return h$2;
	}
});
Object.defineProperty(exports, "i", {
	enumerable: true,
	get: function() {
		return i$18;
	}
});
Object.defineProperty(exports, "i$1", {
	enumerable: true,
	get: function() {
		return i$19;
	}
});
Object.defineProperty(exports, "l", {
	enumerable: true,
	get: function() {
		return l$5;
	}
});
Object.defineProperty(exports, "l$1", {
	enumerable: true,
	get: function() {
		return l$16;
	}
});
Object.defineProperty(exports, "m", {
	enumerable: true,
	get: function() {
		return m;
	}
});
Object.defineProperty(exports, "m$1", {
	enumerable: true,
	get: function() {
		return m$8;
	}
});
Object.defineProperty(exports, "o", {
	enumerable: true,
	get: function() {
		return o$12;
	}
});
Object.defineProperty(exports, "o$1", {
	enumerable: true,
	get: function() {
		return o$14;
	}
});
Object.defineProperty(exports, "p", {
	enumerable: true,
	get: function() {
		return p$17;
	}
});
Object.defineProperty(exports, "r", {
	enumerable: true,
	get: function() {
		return r$11;
	}
});
Object.defineProperty(exports, "s", {
	enumerable: true,
	get: function() {
		return s$8;
	}
});
Object.defineProperty(exports, "s$1", {
	enumerable: true,
	get: function() {
		return s$18;
	}
});
Object.defineProperty(exports, "s$2", {
	enumerable: true,
	get: function() {
		return s$19;
	}
});
Object.defineProperty(exports, "s$3", {
	enumerable: true,
	get: function() {
		return s$20;
	}
});
Object.defineProperty(exports, "t", {
	enumerable: true,
	get: function() {
		return t$14;
	}
});
Object.defineProperty(exports, "v", {
	enumerable: true,
	get: function() {
		return v;
	}
});
Object.defineProperty(exports, "v$1", {
	enumerable: true,
	get: function() {
		return v$3;
	}
});
Object.defineProperty(exports, "w", {
	enumerable: true,
	get: function() {
		return w;
	}
});
Object.defineProperty(exports, "x", {
	enumerable: true,
	get: function() {
		return x;
	}
});
Object.defineProperty(exports, "y", {
	enumerable: true,
	get: function() {
		return y;
	}
});
Object.defineProperty(exports, "y$1", {
	enumerable: true,
	get: function() {
		return y$4;
	}
});
