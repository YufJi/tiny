const require_common = require("./wevu-runtime.js");
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/register/inline.mjs
function i$1(e, t) {
	let r = require_common.v$1(e, `wvEventDetail`, t);
	return r === !0 || r === 1 || r === `1` || r === `true`;
}
function a(e, t) {
	if (!i$1(t, e)) return e;
	if (e && typeof e == `object` && `detail` in e) return e.detail;
}
function o(t, n) {
	if (!n) return;
	let r = n.split(`.`).filter(Boolean), i = require_common.s$1(t) ? t.value : t;
	for (let t of r) {
		if (require_common.s$1(i) && (i = i.value), i == null) return;
		i = i[t];
	}
	return require_common.s$1(i) ? i.value : i;
}
function s(e) {
	return e;
}
function c(e, i, c, l) {
	let u = c?.currentTarget?.dataset ?? c?.target?.dataset ?? {}, d = a(c, u), f = require_common.v$1(u, `wvInlineId`, c);
	if (typeof f == `string` && f && l) {
		let t = l[f];
		if (t && typeof t.fn == `function`) {
			let n = {}, i = Array.isArray(t.keys) ? t.keys : [];
			for (let e = 0; e < i.length; e += 1) {
				let t = i[e];
				n[t] = u?.[`wvS${e}`];
			}
			let a = Array.isArray(t.indexKeys) ? t.indexKeys : [];
			for (let e = 0; e < a.length; e += 1) {
				let t = a[e], i = require_common.y$1(u?.[`wvI${e}`]);
				i !== void 0 && (n[t] = i);
			}
			let c = Array.isArray(t.scopeResolvers) ? t.scopeResolvers : [];
			for (let t = 0; t < i.length; t += 1) {
				let r = i[t], a = c[t];
				try {
					let t;
					if (typeof a == `function`) t = a(e, n, d);
					else if (a && typeof a == `object` && a.type === `for-item`) {
						let r = n[a.indexKey];
						t = o(e, a.path)?.[r];
					} else continue;
					t !== void 0 && (n[r] = s(t));
				} catch {}
			}
			let l = t.fn(e, n, d);
			return typeof l == `function` ? l.call(e, d) : l;
		}
	}
	let p = require_common.v$1(u, `wvHandler`, c), m = typeof i == `string` && i ? i : typeof p == `string` ? p : void 0;
	if (!m) return;
	let h = require_common.v$1(u, `wvArgs`, c), g = [];
	if (Array.isArray(h)) g = h;
	else if (typeof h == `string`) try {
		g = JSON.parse(h);
	} catch {
		try {
			g = JSON.parse(require_common._$1(h));
		} catch {
			g = [];
		}
	}
	Array.isArray(g) || (g = []);
	let _$2 = g.map((e) => e === `$event` ? d : e), v$3 = e?.[m];
	if (typeof v$3 == `function`) return v$3.apply(e, _$2);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/features/inlineEvents.mjs
var r = {
	handler(t) {
		let r = this.__wevu, i = r?.proxy ?? this, a = r?.methods?.[require_common.WEVU_INLINE_MAP_KEY];
		return c(i, void 0, t, a && typeof a == `object` && !Array.isArray(a) ? a : void 0);
	},
	run: c
};
function i() {
	require_common.i(`inlineEvents`, r);
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/define/scopedSlotOptions.mjs
var A = [
	require_common.WEVU_SLOT_OWNER_ID_KEY,
	require_common.WEVU_SLOT_OWNER_ID_PROP,
	require_common.WEVU_SLOT_OWNER_PROXY_KEY,
	require_common.WEVU_SLOT_OWNER_KEY,
	require_common.WEVU_SLOT_PROPS_DATA_KEY,
	require_common.WEVU_SLOT_PROPS_KEY,
	require_common.WEVU_SLOT_SCOPE_KEY
];
function j(e) {
	let t = e?.currentTarget?.dataset ?? e?.target?.dataset ?? {}, n = require_common.v$1(t, `wvArgs`, e), r = [];
	if (Array.isArray(n)) r = n;
	else if (typeof n == `string`) try {
		r = JSON.parse(n);
	} catch {
		try {
			r = JSON.parse(require_common._$1(n));
		} catch {
			r = [];
		}
	}
	return Array.isArray(r) || (r = []), r.map((t) => t === `$event` ? e : t);
}
function M(e) {
	if (!e || typeof e != `object`) return {};
	if (Array.isArray(e)) {
		let t = {};
		for (let n = 0; n < e.length; n += 2) {
			let r = e[n];
			typeof r == `string` && r && (t[r] = e[n + 1]);
		}
		return t;
	}
	return e;
}
function N(e) {
	return Array.isArray(e) && e[0] === "__wv_slot_function__" && typeof e[1] == `string`;
}
function P(e, n) {
	return (...r) => {
		let i = e?.selectOwnerComponent?.(), a = i?.[require_common.WEVU_INLINE_HANDLER];
		if (typeof a != `function`) return;
		let o = {
			wd: 1,
			wi: n[1]
		}, s = Array.isArray(n[2]) ? n[2] : [], c = Array.isArray(n[3]) ? n[3] : [];
		s.forEach((e, t) => o[`wvS${t}`] = e), c.forEach((e, t) => o[`wvI${t}`] = e);
		let l = {
			type: `wv-slot-function`,
			detail: r,
			currentTarget: { dataset: o },
			target: { dataset: o }
		};
		return a.call(i, l);
	};
}
function F(e, t) {
	let n = {};
	for (let [r, i] of Object.entries(t)) n[r] = N(i) ? P(e, i) : i;
	return n;
}
function I(e) {
	return e?.__wevu?.proxy ?? e?.["$wevu"]?.proxy ?? e;
}
function L(e, t) {
	if (!t || Object.keys(t).length === 0) return;
	let n = I(e), r = {};
	for (let [e, i] of Object.entries(t)) try {
		let t;
		typeof i == `function` ? t = i.call(n) : typeof i?.get == `function` && (t = i.get.call(n)), t !== void 0 && (r[e] = t);
	} catch {}
	return r;
}
function R(e) {
	e?.__wevu?.__wevu_flushSetupSnapshotSync?.();
}
function z(e, t, n) {
	R(e);
	let r = L(e, t);
	if (!r || typeof e?.setData != `function`) return;
	let i = require_common.i$1(e, `__wvScopedSlotComputedSnapshot`), a = e.__wvScopedSlotComputedSnapshot ?? {}, o = {}, s = {};
	for (let [e, t] of Object.entries(r)) o[e] = require_common.o$1(t), !n?.force && i && require_common.i$1(a, e) && require_common.c(a[e], t, 20, { keys: 1e4 }) || (s[e] = t);
	for (let e of Object.keys(a)) require_common.i$1(r, e) || (s[e] = null);
	e.__wvScopedSlotComputedSnapshot = o, Object.keys(s).length > 0 && e.setData(s);
}
function B(e, t) {
	let n = require_common.i$1(t ?? {}, "__wvSlotScope") ? t[require_common.WEVU_SLOT_SCOPE_KEY] : e?.properties?.[require_common.WEVU_SLOT_SCOPE_KEY], r = require_common.i$1(t ?? {}, "__wvSlotProps") ? t[require_common.WEVU_SLOT_PROPS_KEY] : e?.properties?.[require_common.WEVU_SLOT_PROPS_KEY], i = M(n), a = M(r), o = {
		...i,
		...a
	}, s = !require_common.i$1(e, `__wvSlotPropsSnapshot`) || !require_common.c(e.__wvSlotPropsSnapshot ?? {}, o, 20, { keys: 1e4 }), c = s || !e["__wvSlotPropsData"] ? F(e, o) : e[require_common.WEVU_SLOT_PROPS_DATA_KEY];
	s && (e.__wvSlotPropsSnapshot = require_common.o$1(o)), e[require_common.WEVU_SLOT_PROPS_DATA_KEY] = c;
	let l = e?.__wevu?.state, u = !(!l || typeof l != `object` || require_common.i$1(l, "__wvSlotPropsData") && require_common.c(l["__wvSlotPropsData"] ?? {}, o, 20, { keys: 1e4 }));
	return l && typeof l == `object` && (l["__wvSlotPropsData"] = c), {
		merged: c,
		runtimeSnapshotChanged: u,
		snapshot: o,
		snapshotChanged: s
	};
}
function V(e, t, n) {
	let { runtimeSnapshotChanged: r, snapshot: i, snapshotChanged: a } = B(e, n);
	(a || r) && typeof e?.setData == `function` && e.setData({ ["__wvSlotPropsData"]: i }), a && z(e, t);
}
function H(e, t) {
	let n = !1;
	e["__wvOwnerProxy"] !== t && (e["__wvOwnerProxy"] = t, n = !0);
	let r = e?.data;
	if (r && typeof r == `object` && r["__wvOwnerProxy"] !== t) {
		try {
			Object.defineProperty(r, require_common.WEVU_SLOT_OWNER_PROXY_KEY, {
				value: t,
				configurable: !0,
				enumerable: !1,
				writable: !0
			});
		} catch {
			r[require_common.WEVU_SLOT_OWNER_PROXY_KEY] = t;
		}
		n = !0;
	}
	let i = e?.__wevu?.state;
	return i && typeof i == `object` && i["__wvOwnerProxy"] !== t && (i["__wvOwnerProxy"] = t, n = !0), n;
}
function U(e) {
	if (!e || typeof e != `object`) return !1;
	let t = Object.getPrototypeOf(e);
	return t === Object.prototype || t === null;
}
function W(e, t, n, r) {
	if (typeof e == `function`) {
		n[t] = e;
		return;
	}
	if (typeof e != `object` || !e) return e;
	if (r.has(e)) return;
	if (Array.isArray(e)) {
		r.add(e);
		let i = e.map((e, i) => {
			let a = W(e, `${t}.${i}`, n, r);
			return a === void 0 ? null : a;
		});
		return r.delete(e), i;
	}
	if (!U(e)) return require_common.o$1(e);
	r.add(e);
	let i = {};
	for (let [a, o] of Object.entries(e)) {
		let e = W(o, `${t}.${a}`, n, r);
		e !== void 0 && (i[a] = e);
	}
	return r.delete(e), i;
}
function G(e) {
	let t = {}, n = W(e, require_common.WEVU_SLOT_OWNER_KEY, t, /* @__PURE__ */ new WeakSet());
	return {
		[require_common.WEVU_SLOT_OWNER_KEY]: n,
		...t
	};
}
function K(e, t, n, r) {
	let i = H(e, n), { snapshotChanged: a } = B(e), o = t || {}, s = !require_common.i$1(e, `__wvOwnerSnapshot`) || !require_common.c(e.__wvOwnerSnapshot ?? {}, o, 20, { keys: 1e4 });
	if (s) {
		e.__wvOwnerSnapshot = require_common.o$1(o), e[require_common.WEVU_SLOT_OWNER_KEY] = o;
		let t = e?.__wevu?.state;
		t && typeof t == `object` && (t["__wvOwner"] = o);
	}
	s && typeof e?.setData == `function` && e.setData(G(o)), (s || i || a) && z(e, r);
}
function q(e, t, n) {
	if (!t) {
		typeof e?.__wvOwnerUnsub == `function` && e.__wvOwnerUnsub(), e.__wvOwnerUnsub = void 0, e.__wvOwnerBoundId = ``, H(e, void 0);
		return;
	}
	let r = (t, r) => {
		K(e, t, r, n);
	};
	e.__wvOwnerBoundId !== t && (typeof e.__wvOwnerUnsub == `function` && e.__wvOwnerUnsub(), e.__wvOwnerBoundId = t, e.__wvOwnerUnsub = require_common._(t, r));
	let i = require_common.y(t);
	i && r(i, require_common.v(t));
}
function J(e) {
	return e?.properties?.["__wvSlotOwnerId"] ?? e?.properties?.["__wvOwnerId"] ?? ``;
}
function Y(e, t) {
	V(e, t);
	let n = J(e);
	n && q(e, n, t);
}
function X() {
	let e = {
		[require_common.WEVU_SLOT_OWNER_KEY]: {},
		[require_common.WEVU_SLOT_PROPS_DATA_KEY]: {}
	};
	return Object.defineProperty(e, require_common.WEVU_SLOT_OWNER_PROXY_KEY, {
		value: void 0,
		configurable: !0,
		enumerable: !1,
		writable: !0
	}), e;
}
function Z(t) {
	let s = t?.computed, l = t?.layoutHosts, f = t?.templateRefs;
	f?.length && require_common.a$1(`templateRefs`, `createWevuScopedSlotComponent(templateRefs)`);
	let m = !!(t?.inlineMap && Object.keys(t.inlineMap).length);
	m && require_common.a$1(`inlineEvents`, `createWevuScopedSlotComponent(inlineMap)`), l?.length && require_common.a$1(`layout`, `createWevuScopedSlotComponent(layoutHosts)`);
	let v$2 = (e) => {
		let t = J(e);
		return t ? require_common.b(t) : void 0;
	}, y = {
		[require_common.WEVU_NATIVE_SLOT_CONTEXT_KEY]: t?.[require_common.WEVU_NATIVE_SLOT_CONTEXT_KEY],
		[require_common.WEVU_SCOPED_SLOT_OWNER_REQUIRED_KEY]: !0,
		options: { virtualHost: !0 },
		setData: { omit: A },
		[require_common.WEVU_PROPS_DERIVED_KEYS_KEY]: A,
		properties: {
			[require_common.WEVU_SLOT_OWNER_ID_PROP]: {
				type: String,
				value: ``,
				observer(e) {
					q(this, e || ``, s);
				}
			},
			[require_common.WEVU_SLOT_OWNER_ID_KEY]: {
				type: String,
				value: ``,
				observer(e) {
					q(this, e || ``, s);
				}
			},
			[require_common.WEVU_SLOT_PROPS_KEY]: {
				type: null,
				value: null,
				observer(e) {
					V(this, s, { [require_common.WEVU_SLOT_PROPS_KEY]: e });
				}
			},
			[require_common.WEVU_SLOT_SCOPE_KEY]: {
				type: null,
				value: null,
				observer(e) {
					V(this, s, { [require_common.WEVU_SLOT_SCOPE_KEY]: e });
				}
			}
		},
		data: X,
		lifetimes: {
			attached() {
				Y(this, s);
			},
			ready() {
				Y(this, s), z(this, s, { force: !0 });
				let e = v$2(this);
				e && f?.length && require_common.r.templateRefs?.schedule(this, void 0, e);
			},
			detached() {
				let e$3 = v$2(this);
				require_common.e([
					() => {
						e$3 && f?.length && require_common.r.templateRefs?.clear(this, e$3);
					},
					() => {
						typeof this.__wvOwnerUnsub == `function` && this.__wvOwnerUnsub();
					},
					() => {
						this.__wvOwnerUnsub = void 0, this.__wvOwnerBoundId = ``;
					},
					() => H(this, void 0)
				]);
			}
		},
		methods: { [require_common.WEVU_OWNER_HANDLER](e) {
			let t = this[require_common.WEVU_SLOT_OWNER_PROXY_KEY], r = this.__wevu?.methods?.[require_common.WEVU_INLINE_MAP_KEY];
			if (m) {
				let n = require_common.r.inlineEvents?.run(t, void 0, e, r);
				if (n !== void 0) return n;
			}
			if (!t) return;
			let i = e?.currentTarget?.dataset ?? e?.target?.dataset ?? {}, a = require_common.v$1(i, `wvHandler`, e);
			if (typeof a != `string` || !a) return;
			let o = t?.[a];
			if (typeof o != `function`) return;
			let s = j(e);
			return o.apply(t, s);
		} }
	};
	return t?.computed && Object.keys(t.computed).length > 0 && (y.computed = t.computed), t?.inlineMap && Object.keys(t.inlineMap).length > 0 && (y.methods = {
		...y.methods,
		["__weapp_vite_inline_map"]: t.inlineMap
	}), f?.length && (y["__wevuTemplateRefs"] = f), l?.length && (y["__wevuLayoutHosts"] = l), t?.["__wevuBindingManifest"] && (y["__wevuBindingManifest"] = t["__wevuBindingManifest"]), y;
}
// node_modules/.pnpm/wevu@7.13.0_rolldown@1.3.4_rollup@4.69.3_typescript@6.0.3/node_modules/wevu/dist/runtime/features/scopedSlots.mjs
var x = {
	prepareMount(e) {
		let t$1 = require_common.t(e);
		if (t$1) return t$1;
		let n = e.data?.[require_common.WEVU_SLOT_OWNER_ID_KEY], o = typeof n == `string` && n ? n : require_common.m(), s = {
			ownerId: o,
			shouldFlushNativeOwnerId: typeof n == `string` && n !== o
		};
		return Object.defineProperty(e, require_common.e$1, {
			value: s,
			configurable: !0,
			enumerable: !1,
			writable: !1
		}), s;
	},
	attachMount(e, t, n, r) {
		require_common.w(e, t, n.ownerId, { deferSnapshot: r });
	},
	refresh(t, n) {
		let r = t.__wevu;
		if (!r) return;
		let i = require_common.x(r), a = t["__wevuProps"] ?? t.properties;
		require_common.C(i, a), require_common.h(n.ownerId, i, r.proxy, t);
	},
	syncNativeOwnerId(e, t) {
		if (!t.shouldFlushNativeOwnerId) return;
		try {
			e.data && typeof e.data == `object` && (e.data["__wvOwnerId"] = t.ownerId);
		} catch {}
		let n = require_common.m$1(e);
		n && require_common.g$1(e, n, { ["__wvOwnerId"]: t.ownerId });
	},
	teardown(e$2) {
		let n = require_common.t(e$2), o = e$2, s = n?.ownerId ?? o["__wevuRuntimeOwnerId"] ?? o["__wvOwnerId"];
		require_common.e([() => {
			typeof s == `string` && s && require_common.g(s);
		}, () => {
			delete o[require_common.e$1];
		}]);
	},
	resolveLifecycleProxy(e) {
		let n = e, i = n["__wevuRuntimeOwnerId"] ?? n["__wvOwnerId"] ?? e.data?.["__wvOwnerId"] ?? e.properties?.["__wvOwnerId"];
		return typeof i == `string` && i ? require_common.v(i) : void 0;
	},
	allocateOwnerId: require_common.m
};
function S(e) {
	require_common.a$1(`scopedSlots`, `createWevuScopedSlotComponent`);
	let t = Z(e);
	require_common.P(t);
}
function C() {
	require_common.i(`scopedSlots`, x);
	let e = require_common.p();
	e && e["__weapp_vite_createScopedSlotComponent"] !== S && (e["__weapp_vite_createScopedSlotComponent"] = S);
}
Object.defineProperty(exports, "C", {
	enumerable: true,
	get: function() {
		return C;
	}
});
Object.defineProperty(exports, "i", {
	enumerable: true,
	get: function() {
		return i;
	}
});
