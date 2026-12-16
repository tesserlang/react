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
  setComponentInvoker,
  beginHydration,
  endHydration,
  flushNow,
} from "./dom_host.mjs";

export const Fragment = Symbol.for("tesser.react.fragment");

const _runtime = tsr.rt_create();
let _boundaryDirty = false;
setFlushCallback(() => {
  tsr.rt_flush_dirty(_runtime);
  let guard = 0;
  while (_boundaryDirty && guard++ < 10) {
    _boundaryDirty = false;
    tsr.rt_flush_dirty(_runtime);
  }
});

// Active ErrorBoundary / Suspense stack (depth-first scoped, identical to Context.Provider)
const _boundaryStack = [];
let _ssrStreamingCtx = null;
const _utf8Encoder = new TextEncoder();

function _isThenable(x) {
  return x != null && (typeof x === "object" || typeof x === "function") && typeof x.then === "function";
}

setComponentInvoker((fn, props) => {
  try {
    return fn(props);
  } catch (thrown) {
    if (_isThenable(thrown)) {
      for (let i = _boundaryStack.length - 1; i >= 0; i--) {
        if (_boundaryStack[i].kind === "suspense") {
          return _boundaryStack[i].onSuspend(thrown);
        }
      }
      throw thrown;
    }
    for (let i = _boundaryStack.length - 1; i >= 0; i--) {
      if (_boundaryStack[i].kind === "error") {
        return _boundaryStack[i].onError(thrown);
      }
    }
    throw thrown;
  }
});

function _BoundaryPop() {
  _boundaryStack.pop();
  return null;
}

export function ErrorBoundary(props) {
  // During SSR (no mounted hook instance), handle errors inline via a scoped boundary entry
  if (_ssrStreamingCtx !== null || _ssrSyncActive) {
    let caught = null;
    const entry = {
      kind: "error",
      onError(err) {
        caught = err;
        if (typeof props.onError === "function") props.onError(err);
        const fb = props.fallback;
        return typeof fb === "function" ? fb(err, () => {}) : (fb ?? null);
      },
    };
    _boundaryStack.push(entry);
    return createElement(Fragment, null, props.children, createElement(_BoundaryPop, null));
  }

  const [errState, setErrState] = useState(null);
  if (errState !== null) {
    const reset = () => setErrState(null);
    const fb = props.fallback;
    return typeof fb === "function" ? fb(errState, reset) : (fb ?? null);
  }
  const entry = {
    kind: "error",
    onError(err) {
      if (typeof props.onError === "function") props.onError(err);
      _boundaryDirty = true;
      setErrState(err);
      return null;
    },
  };
  _boundaryStack.push(entry);
  return createElement(Fragment, null, props.children, createElement(_BoundaryPop, null));
}

const _attachedPromises = new WeakSet();

export function Suspense(props) {
  if (_ssrStreamingCtx !== null) {
    const ctx = _ssrStreamingCtx;
    const bid = ctx.nextId++;
    const fbNode = props.fallback ?? null;
    const entry = {
      kind: "suspense",
      onSuspend(promise) {
        ctx.pending.push({ id: bid, promise, children: props.children });
        const fbHtml = _renderSsrInner(fbNode);
        return mkElement("span", "", [mkProp(_PROP_HTML, "", `<!--$?--><template id="B:${bid}"></template>${fbHtml}<!--/$-->`, false, -1)], EMPTY_ARR);
      },
    };
    _boundaryStack.push(entry);
    return createElement(Fragment, null, props.children, createElement(_BoundaryPop, null));
  }
  if (_ssrSyncActive) {
    const fbNode = props.fallback ?? null;
    const entry = {
      kind: "suspense",
      onSuspend(_promise) {
        return fbNode;
      },
    };
    _boundaryStack.push(entry);
    return createElement(Fragment, null, props.children, createElement(_BoundaryPop, null));
  }

  const [suspState, setSuspState] = useState({ suspended: false, tick: 0 });
  if (suspState.suspended) {
    return props.fallback ?? null;
  }
  const entry = {
    kind: "suspense",
    onSuspend(promise) {
      _boundaryDirty = true;
      setSuspState((prev) => ({ suspended: true, tick: prev.tick }));
      if (!_attachedPromises.has(promise)) {
        _attachedPromises.add(promise);
        promise.then(
          () => setSuspState((prev) => ({ suspended: false, tick: prev.tick + 1 })),
          () => setSuspState((prev) => ({ suspended: false, tick: prev.tick + 1 })),
        );
      }
      return null;
    },
  };
  _boundaryStack.push(entry);
  return createElement(Fragment, null, props.children, createElement(_BoundaryPop, null));
}

let _ssrSyncActive = false;
function _renderSsrInner(element) {
  const prevSync = _ssrSyncActive;
  const prevStream = _ssrStreamingCtx;
  _ssrSyncActive = true;
  _ssrStreamingCtx = null;
  try {
    return tsr.rt_render_to_string(normalizeVNode(element));
  } finally {
    _ssrSyncActive = prevSync;
    _ssrStreamingCtx = prevStream;
  }
}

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

const EMPTY_ARR = Object.freeze([]);
const VNODE_EMPTY = tsr.vnode_empty();
const _PROP_ATTR = tsr.PROP_ATTR;
const _PROP_BOOL = tsr.PROP_BOOL;
const _PROP_STYLE = tsr.PROP_STYLE;
const _PROP_EVENT = tsr.PROP_EVENT;
const _PROP_HTML = tsr.PROP_HTML;
const _PROP_VALUE = tsr.PROP_VALUE;

function mkProp(kind, name, val, bool_val, handler_id) {
  return { __type: "Prop", __struct: true, kind, name, val, bool_val, handler_id };
}
function mkText(s) {
  return { __enum: "VNode", __tag: "Text", __args: [s] };
}
function mkElement(tag, key, props, children) {
  return { __enum: "VNode", __tag: "Element", __args: [tag, key, props, children] };
}
function mkFragment(key, children) {
  return { __enum: "VNode", __tag: "Fragment", __args: [key, children] };
}
function mkComp(fnId, key, propsId) {
  return { __enum: "VNode", __tag: "Comp", __args: [fnId, key, propsId] };
}

function normalizeChildren(raw, out) {
  if (raw == null || raw === false || raw === true) return;
  if (typeof raw === "string") {
    out.push(mkText(raw));
    return;
  }
  if (typeof raw === "number") {
    out.push(mkText(String(raw)));
    return;
  }
  if (raw.__enum === "VNode") {
    out.push(raw);
    return;
  }
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) normalizeChildren(raw[i], out);
    return;
  }
  out.push(mkText(String(raw)));
}

function normalizeVNode(raw) {
  if (raw == null || raw === false || raw === true) return VNODE_EMPTY;
  if (raw.__enum === "VNode") return raw;
  if (typeof raw === "string") return mkText(raw);
  if (typeof raw === "number") return mkText(String(raw));
  if (Array.isArray(raw)) {
    const ch = [];
    normalizeChildren(raw, ch);
    return mkFragment("", ch);
  }
  return mkText(String(raw));
}
setVNodeNormalizer(normalizeVNode);

const BOOL_PROPS = new Set([
  "disabled", "checked", "selected", "hidden", "readonly", "readOnly",
  "multiple", "required", "autofocus", "autoFocus", "open", "novalidate",
]);

export function createElement(type, props) {
  const argLen = arguments.length;
  const key = props != null && props.key != null ? (typeof props.key === "string" ? props.key : String(props.key)) : "";

  if (type === Fragment) {
    let ch;
    if (argLen === 3) {
      const c = arguments[2];
      if (c == null || c === false || c === true) ch = EMPTY_ARR;
      else if (typeof c === "string") ch = [mkText(c)];
      else if (c.__enum === "VNode") ch = [c];
      else { ch = []; normalizeChildren(c, ch); }
    } else if (argLen > 3) {
      ch = [];
      for (let i = 2; i < argLen; i++) normalizeChildren(arguments[i], ch);
    } else if (props != null && props.children !== undefined) {
      ch = [];
      normalizeChildren(props.children, ch);
    } else {
      ch = EMPTY_ARR;
    }
    return mkFragment(key, ch);
  }

  if (typeof type === "function") {
    const fnId = registerCompFn(type);
    const compProps = props ? { ...props } : {};
    if (argLen === 3) compProps.children = arguments[2];
    else if (argLen > 3) {
      const arr = new Array(argLen - 2);
      for (let i = 2; i < argLen; i++) arr[i - 2] = arguments[i];
      compProps.children = arr;
    }
    const propsId = allocVal(compProps);
    return mkComp(fnId, key, propsId);
  }

  let tsrProps = EMPTY_ARR;
  if (props != null) {
    for (const k in props) {
      if (k === "key" || k === "children" || k === "ref") continue;
      const v = props[k];
      if (v === undefined || v === null) continue;
      if (tsrProps === EMPTY_ARR) tsrProps = [];
      if (typeof v === "string") {
        if (k === "className") {
          tsrProps.push(mkProp(_PROP_ATTR, "class", v, false, -1));
        } else if (k === "htmlFor") {
          tsrProps.push(mkProp(_PROP_ATTR, "for", v, false, -1));
        } else if (k === "style") {
          tsrProps.push(mkProp(_PROP_STYLE, "style", v, false, -1));
        } else if (k === "value" || k === "defaultValue") {
          tsrProps.push(mkProp(_PROP_VALUE, "value", v, false, -1));
        } else if (BOOL_PROPS.has(k)) {
          tsrProps.push(mkProp(_PROP_BOOL, k.toLowerCase(), "", Boolean(v), -1));
        } else {
          tsrProps.push(mkProp(_PROP_ATTR, k, v, false, -1));
        }
      } else if (typeof v === "function" && k.length > 2 && k.charCodeAt(0) === 111 && k.charCodeAt(1) === 110) {
        tsrProps.push(mkProp(_PROP_EVENT, k.slice(2).toLowerCase(), "", false, allocVal(v)));
      } else if (k === "style") {
        tsrProps.push(mkProp(_PROP_STYLE, "style", styleObjToCss(v), false, -1));
      } else if (k === "dangerouslySetInnerHTML" && v && typeof v.__html === "string") {
        tsrProps.push(mkProp(_PROP_HTML, "", v.__html, false, -1));
      } else if (k === "value" || k === "defaultValue") {
        tsrProps.push(mkProp(_PROP_VALUE, "value", String(v), false, -1));
      } else if (typeof v === "boolean" || BOOL_PROPS.has(k)) {
        tsrProps.push(mkProp(_PROP_BOOL, k.toLowerCase(), "", Boolean(v), -1));
      } else {
        tsrProps.push(mkProp(_PROP_ATTR, k, String(v), false, -1));
      }
    }
  }

  let ch;
  if (argLen === 3) {
    const c = arguments[2];
    if (c == null || c === false || c === true) ch = EMPTY_ARR;
    else if (typeof c === "string") ch = [mkText(c)];
    else if (typeof c === "number") ch = [mkText(String(c))];
    else if (c.__enum === "VNode") ch = [c];
    else { ch = []; normalizeChildren(c, ch); }
  } else if (argLen > 3) {
    ch = [];
    for (let i = 2; i < argLen; i++) {
      const c = arguments[i];
      if (c != null && typeof c === "object" && c.__enum === "VNode") ch.push(c);
      else normalizeChildren(c, ch);
    }
  } else if (props != null && props.children !== undefined) {
    const c = props.children;
    if (c == null || c === false || c === true) ch = EMPTY_ARR;
    else if (typeof c === "string") ch = [mkText(c)];
    else if (c.__enum === "VNode") ch = [c];
    else { ch = []; normalizeChildren(c, ch); }
  } else {
    ch = EMPTY_ARR;
  }
  return mkElement(typeof type === "string" ? type : String(type), key, tsrProps, ch);
}

export function isValidElement(x) {
  return Boolean(x && x.__enum === "VNode");
}

// --- React Hooks ---

export function useState(initialState) {
  if (_ssrSyncActive || _ssrStreamingCtx !== null) {
    const resolved = typeof initialState === "function" ? initialState() : initialState;
    return [resolved, () => {}];
  }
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
  if (_ssrSyncActive || _ssrStreamingCtx !== null) {
    return { current: initialValue };
  }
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
  if (_ssrSyncActive || _ssrStreamingCtx !== null) {
    return factory();
  }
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
  if (_ssrSyncActive || _ssrStreamingCtx !== null) return;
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

function _commitRender(rootId, element) {
  _boundaryDirty = false;
  tsr.rt_render(_runtime, rootId, normalizeVNode(element));
  let guard = 0;
  while (_boundaryDirty && guard++ < 10) {
    _boundaryDirty = false;
    tsr.rt_flush_dirty(_runtime);
  }
}

export function createRoot(container, doc) {
  if (doc) setDocument(doc);
  else if (container && container.ownerDocument) setDocument(container.ownerDocument);
  const rootId = _nextRootId--;
  registerRootNode(rootId, container);
  return {
    render(element) {
      _commitRender(rootId, element);
    },
    unmount() {
      tsr.rt_unmount(_runtime, rootId);
    },
  };
}

export function hydrateRoot(container, initialElement, doc) {
  if (doc) setDocument(doc);
  else if (container && container.ownerDocument) setDocument(container.ownerDocument);
  const rootId = _nextRootId--;
  registerRootNode(rootId, container);
  beginHydration(rootId);
  let hydrationStats;
  try {
    _commitRender(rootId, initialElement);
  } finally {
    hydrationStats = endHydration();
  }
  return {
    hydrationStats,
    render(element) {
      _commitRender(rootId, element);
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
  const prev = _ssrSyncActive;
  _ssrSyncActive = true;
  const depthBefore = _boundaryStack.length;
  try {
    return tsr.rt_render_to_string(normalizeVNode(element));
  } finally {
    _boundaryStack.length = depthBefore;
    _ssrSyncActive = prev;
  }
}

export function renderToStaticMarkup(element) {
  const prev = _ssrSyncActive;
  _ssrSyncActive = true;
  const depthBefore = _boundaryStack.length;
  try {
    return tsr.rt_render_to_static_markup(normalizeVNode(element));
  } finally {
    _boundaryStack.length = depthBefore;
    _ssrSyncActive = prev;
  }
}

const STREAM_SWAP_BOOTSTRAP = `<script>function __tsrSwap(id){var s=document.getElementById("S:"+id),b=document.getElementById("B:"+id);if(!s||!b||!b.parentNode)return;var p=b.parentNode,n=b.nextSibling;while(n&&!(n.nodeType===8&&n.data==="/$")){var nx=n.nextSibling;p.removeChild(n);n=nx;}while(s.firstChild)p.insertBefore(s.firstChild,b);p.removeChild(b);if(n)p.removeChild(n);if(s.parentNode)s.parentNode.removeChild(s);}</script>`;

export async function renderToReadableStream(element, options = {}) {
  const ctx = { nextId: 0, pending: [] };
  const prevStream = _ssrStreamingCtx;
  const depthBefore = _boundaryStack.length;
  let shellHtml;
  _ssrStreamingCtx = ctx;
  try {
    shellHtml = tsr.rt_render_to_string(normalizeVNode(element));
  } finally {
    _boundaryStack.length = depthBefore;
    _ssrStreamingCtx = prevStream;
  }

  let resolveAllReady;
  const allReady = new Promise((r) => { resolveAllReady = r; });

  const stream = new ReadableStream({
    async start(controller) {
      try {
        if (options.bootstrapPrefix) {
          controller.enqueue(_utf8Encoder.encode(options.bootstrapPrefix));
        }
        controller.enqueue(_utf8Encoder.encode(shellHtml));
        if (ctx.pending.length > 0) {
          controller.enqueue(_utf8Encoder.encode(STREAM_SWAP_BOOTSTRAP));
          let idx = 0;
          while (idx < ctx.pending.length) {
            const batch = ctx.pending.slice(idx);
            idx = ctx.pending.length;
            await Promise.all(
              batch.map(async (item) => {
                try {
                  await item.promise;
                } catch (_) {
                  // Let re-render surface or hit ErrorBoundary
                }
                const prevS = _ssrStreamingCtx;
                const d0 = _boundaryStack.length;
                _ssrStreamingCtx = ctx;
                let resolvedHtml;
                try {
                  resolvedHtml = tsr.rt_render_to_string(normalizeVNode(item.children));
                } finally {
                  _boundaryStack.length = d0;
                  _ssrStreamingCtx = prevS;
                }
                const chunk = `<div hidden id="S:${item.id}">${resolvedHtml}</div><script>__tsrSwap(${item.id})</script>`;
                controller.enqueue(_utf8Encoder.encode(chunk));
              })
            );
          }
        }
        if (options.bootstrapSuffix) {
          controller.enqueue(_utf8Encoder.encode(options.bootstrapSuffix));
        }
        controller.close();
        resolveAllReady();
      } catch (err) {
        if (typeof options.onError === "function") options.onError(err);
        controller.error(err);
        resolveAllReady();
      }
    },
  });
  stream.allReady = allReady;
  return stream;
}

export default {
  Fragment,
  ErrorBoundary,
  Suspense,
  createElement,
  isValidElement,
  createRoot,
  hydrateRoot,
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
  renderToReadableStream,
};
