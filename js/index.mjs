// Drop-in React-compatible public API backed by Tesser's pure-safe VDOM, Hooks, LIS Reconciler & SSR.

import * as tsr from "../build/tesser_react.mjs";
import {
  allocVal,
  getVal,
  setVal,
  registerCompFn,
  registerRootNode,
  setDocument,
  setFlushCallback,
  setSyncFlush,
  setVNodeNormalizer,
  flushNow,
} from "./dom_host.mjs";

export const Fragment = Symbol.for("tesser.react.fragment");

const _runtime = tsr.rt_create();
setFlushCallback(() => tsr.rt_flush_dirty(_runtime));

let _nextRootId = -10;
let _nextCtxId = 1;

function camelToKebab(s) {
  return s.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
}

function styleObjToCss(obj) {
  if (typeof obj === "string") return obj;
  let out = "";
  for (const k in obj) {
    const v = obj[k];
    if (v != null && v !== false) {
      out += (out ? ";" : "") + camelToKebab(k) + ":" + v;
    }
  }
  return out;
}

function normalizeChildren(raw, out) {
  if (raw == null || raw === false || raw === true) return;
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) normalizeChildren(raw[i], out);
    return;
  }
  if (typeof raw === "string" || typeof raw === "number") {
    out.push(tsr.vnode_text(String(raw)));
    return;
  }
  if (raw && raw.__enum === "VNode") {
    out.push(raw);
    return;
  }
  out.push(tsr.vnode_text(String(raw)));
}

function normalizeVNode(raw) {
  if (raw == null || raw === false || raw === true) return tsr.vnode_empty();
  if (raw.__enum === "VNode") return raw;
  if (typeof raw === "string" || typeof raw === "number") return tsr.vnode_text(String(raw));
  if (Array.isArray(raw)) {
    const ch = [];
    normalizeChildren(raw, ch);
    return tsr.vnode_frag("", ch);
  }
  return tsr.vnode_text(String(raw));
}
setVNodeNormalizer(normalizeVNode);

const BOOL_PROPS = new Set([
  "disabled", "checked", "selected", "hidden", "readonly", "readOnly",
  "multiple", "required", "autofocus", "autoFocus", "open", "novalidate",
]);

export function createElement(type, props, ...children) {
  const key = props && props.key != null ? String(props.key) : "";

  if (type === Fragment) {
    const ch = [];
    if (children.length > 0) normalizeChildren(children, ch);
    else if (props && props.children !== undefined) normalizeChildren(props.children, ch);
    return tsr.vnode_frag(key, ch);
  }

  if (typeof type === "function") {
    const fnId = registerCompFn(type);
    const compProps = props ? { ...props } : {};
    if (children.length === 1) compProps.children = children[0];
    else if (children.length > 1) compProps.children = children;
    const propsId = allocVal(compProps);
    return tsr.vnode_comp(fnId, key, propsId);
  }

  const tsrProps = [];
  if (props) {
    for (const k in props) {
      if (k === "key" || k === "children" || k === "ref") continue;
      const v = props[k];
      if (v === undefined || v === null) continue;
      if (k === "dangerouslySetInnerHTML" && v && typeof v.__html === "string") {
        tsrProps.push(tsr.prop_html(v.__html));
      } else if (k === "style") {
        tsrProps.push(tsr.prop_style(styleObjToCss(v)));
      } else if (k.length > 2 && k[0] === "o" && k[1] === "n" && typeof v === "function") {
        const ev = k.slice(2).toLowerCase();
        tsrProps.push(tsr.prop_event(ev, allocVal(v)));
      } else if (k === "value" || k === "defaultValue") {
        tsrProps.push(tsr.prop_value("value", String(v)));
      } else if (BOOL_PROPS.has(k) || typeof v === "boolean") {
        tsrProps.push(tsr.prop_bool(k.toLowerCase(), Boolean(v)));
      } else {
        tsrProps.push(tsr.prop_attr(k, String(v)));
      }
    }
  }

  const ch = [];
  if (children.length > 0) normalizeChildren(children, ch);
  else if (props && props.children !== undefined) normalizeChildren(props.children, ch);
  return tsr.vnode_el(String(type), key, tsrProps, ch);
}

export function isValidElement(x) {
  return Boolean(x && x.__enum === "VNode");
}

// --- React Hooks ---

export function useState(initialState) {
  const initId = allocVal(undefined);
  const [instId, hookIdx, curValId, isFirst] = tsr.rt_hook_state_step(_runtime, initId);
  if (isFirst) {
    const resolved = typeof initialState === "function" ? initialState() : initialState;
    setVal(initId, resolved);
  }
  const currentVal = getVal(curValId);
  const setState = (next) => {
    const prev = getVal(curValId);
    const nextVal = typeof next === "function" ? next(prev) : next;
    const changed = !Object.is(prev, nextVal);
    if (changed) {
      const nextId = allocVal(nextVal);
      tsr.rt_hook_state_set(_runtime, instId, hookIdx, nextId, true);
    }
  };
  return [currentVal, setState];
}

export function useReducer(reducer, initialArg, init) {
  const [state, setState] = useState(() => (init ? init(initialArg) : initialArg));
  const dispatch = (action) => setState((prev) => reducer(prev, action));
  return [state, dispatch];
}

export function useRef(initialValue) {
  const initId = allocVal({ current: initialValue });
  const [refId] = tsr.rt_hook_ref_step(_runtime, initId);
  return getVal(refId);
}

function depsChanged(prevDeps, nextDeps) {
  if (nextDeps === undefined || prevDeps === undefined) return true;
  if (prevDeps.length !== nextDeps.length) return true;
  for (let i = 0; i < nextDeps.length; i++) {
    if (!Object.is(prevDeps[i], nextDeps[i])) return true;
  }
  return false;
}

export function useMemo(factory, deps) {
  const [hookIdx, prevValId, prevDepsId, isFirst] = tsr.rt_hook_memo_peek(_runtime);
  const prevDeps = prevDepsId >= 0 ? getVal(prevDepsId) : undefined;
  if (isFirst || depsChanged(prevDeps, deps)) {
    const val = factory();
    const vid = allocVal(val);
    const did = deps !== undefined ? allocVal(deps) : -1;
    tsr.rt_hook_memo_store(_runtime, hookIdx, vid, did);
    return val;
  }
  return getVal(prevValId);
}

export function useCallback(fn, deps) {
  return useMemo(() => fn, deps);
}

function _useEffectImpl(effect, deps, isLayout) {
  const [hookIdx, prevDepsId, isFirst] = tsr.rt_hook_effect_peek(_runtime, isLayout);
  const prevDeps = prevDepsId >= 0 ? getVal(prevDepsId) : undefined;
  if (isFirst || depsChanged(prevDeps, deps)) {
    const eid = allocVal(effect);
    const did = deps !== undefined ? allocVal(deps) : -1;
    tsr.rt_hook_effect_schedule(_runtime, hookIdx, isLayout, eid, did);
  }
}

export function useEffect(effect, deps) {
  _useEffectImpl(effect, deps, false);
}

export function useLayoutEffect(effect, deps) {
  _useEffectImpl(effect, deps, true);
}

export function createContext(defaultValue) {
  const ctxId = _nextCtxId++;
  const defaultValId = allocVal(defaultValue);
  function Provider(props) {
    const vid = allocVal(props.value);
    tsr.rt_ctx_push(_runtime, ctxId, vid);
    // Wrap children in a component that pops context after children render
    return createElement(Fragment, null, props.children, createElement(_CtxPop, null));
  }
  function _CtxPop() {
    tsr.rt_ctx_pop(_runtime);
    return null;
  }
  return { _ctxId: ctxId, _defaultValId: defaultValId, Provider };
}

export function useContext(ctx) {
  const vid = tsr.rt_ctx_read(_runtime, ctx._ctxId, ctx._defaultValId);
  return getVal(vid);
}

// --- Rendering & SSR ---

export function flushSync(fn) {
  setSyncFlush(true);
  try {
    const r = fn();
    flushNow();
    return r;
  } finally {
    setSyncFlush(false);
  }
}

export function createRoot(container, doc) {
  if (doc) setDocument(doc);
  else if (container && container.ownerDocument) setDocument(container.ownerDocument);
  const rootId = _nextRootId--;
  registerRootNode(rootId, container);
  return {
    render(element) {
      tsr.rt_render(_runtime, rootId, normalizeVNode(element));
    },
    unmount() {
      tsr.rt_unmount(_runtime, rootId);
    },
  };
}

export function render(element, container, doc) {
  const root = createRoot(container, doc);
  root.render(element);
  return root;
}

export function renderToString(element) {
  return tsr.rt_render_to_string(normalizeVNode(element));
}

export function renderToStaticMarkup(element) {
  return tsr.rt_render_to_static_markup(normalizeVNode(element));
}

export default {
  Fragment,
  createElement,
  isValidElement,
  createRoot,
  render,
  flushSync,
  useState,
  useReducer,
  useRef,
  useMemo,
  useCallback,
  useEffect,
  useLayoutEffect,
  createContext,
  useContext,
  renderToString,
  renderToStaticMarkup,
};
