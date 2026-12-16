// Thin JavaScript DOM & value-registry host imported by `react.dom_abi` via `extern "js"`.
// Holds real DOM node references, JS functional component functions, hook values, and event listeners.

const domNodes = new Map();       // dom_id -> DOM Node (browser Element/Text or mock DOM)
const domListeners = new Map();   // dom_id -> Map<eventName, fn>
const compFns = new Map();        // fn -> fn_id
const compFnById = [];            // fn_id -> fn
const jsVals = [];                // val_id -> arbitrary JS value (props, state, ref, deps, effect)

let activeDoc = typeof document !== "undefined" ? document : null;
let flushCallback = null;
let flushScheduled = false;
let syncFlushing = false;

// Hydration state (active only during hydrateRoot initial pass)
let hydratingRootId = null;
let hydrateCursors = null; // Map<domId, { nodes: Node[], idx: number }>
let hydrateStats = null;   // { claimed: number, created: number, textClaimed: number, eventsBound: number }

export function beginHydration(rootDomId) {
  hydratingRootId = rootDomId;
  hydrateCursors = new Map();
  hydrateStats = { claimed: 0, created: 0, textClaimed: 0, eventsBound: 0 };
}

export function endHydration() {
  const stats = hydrateStats;
  hydratingRootId = null;
  hydrateCursors = null;
  hydrateStats = null;
  return stats;
}

function getHydrateCursor(parentDomId) {
  let cur = hydrateCursors.get(parentDomId);
  if (!cur) {
    const parent = domNodes.get(parentDomId);
    const list = parent && parent.childNodes ? Array.from(parent.childNodes) : [];
    cur = { nodes: list, idx: 0 };
    hydrateCursors.set(parentDomId, cur);
  }
  // Skip SSR hydration comment markers (`<!-- -->`, `<!--$-->`, etc.)
  while (cur.idx < cur.nodes.length && cur.nodes[cur.idx].nodeType === 8) {
    cur.idx++;
  }
  return cur;
}

export function setDocument(doc) {
  activeDoc = doc;
}

export function setFlushCallback(cb) {
  flushCallback = cb;
}

export function registerRootNode(rootDomId, domNode) {
  domNodes.set(rootDomId, domNode);
}

export function getDomNode(domId) {
  return domNodes.get(domId);
}

export function registerCompFn(fn) {
  let id = compFns.get(fn);
  if (id === undefined) {
    id = compFnById.length;
    compFnById.push(fn);
    compFns.set(fn, id);
  }
  return id;
}

export function allocVal(v) {
  const id = jsVals.length;
  jsVals.push(v);
  return id;
}

export function getVal(id) {
  return id >= 0 && id < jsVals.length ? jsVals[id] : undefined;
}

export function setVal(id, v) {
  jsVals[id] = v;
}

export function setSyncFlush(enabled) {
  syncFlushing = enabled;
}

export function flushNow() {
  flushScheduled = false;
  if (flushCallback) flushCallback();
}

// --- Exports called directly by Tesser `extern "js" from "./dom_host.mjs"` ---

let _componentInvoker = null;
export function setComponentInvoker(fn) {
  _componentInvoker = fn;
}

export function host_invoke_component(fn_id, props_id) {
  const fn = compFnById[fn_id];
  const props = jsVals[props_id] || {};
  const res = _componentInvoker ? _componentInvoker(fn, props) : fn(props);
  // Normalize null / undefined / boolean / string / number / array returns via registered normalizer
  return _vnodeNormalizer(res);
}

let _vnodeNormalizer = (x) => x;
export function setVNodeNormalizer(fn) {
  _vnodeNormalizer = fn;
}

export function host_schedule_flush() {
  if (syncFlushing) {
    if (flushCallback) flushCallback();
    return;
  }
  if (!flushScheduled) {
    flushScheduled = true;
    queueMicrotask(() => {
      if (flushScheduled) {
        flushScheduled = false;
        if (flushCallback) flushCallback();
      }
    });
  }
}

export function host_run_cleanup(cleanup_id) {
  const fn = jsVals[cleanup_id];
  if (typeof fn === "function") fn();
}

export function host_run_effect(effect_id) {
  const fn = jsVals[effect_id];
  if (typeof fn !== "function") return -1;
  const cleanup = fn();
  if (typeof cleanup === "function") {
    return allocVal(cleanup);
  }
  return -1;
}

export function host_apply_ops(ops) {
  const doc = activeDoc;
  const isHydrating = hydratingRootId !== null;
  let childParent = null;
  let claimedIds = null;
  if (isHydrating) {
    childParent = new Map();
    claimedIds = new Set();
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      if (op.__tag === "AppendChild" || op.__tag === "InsertBefore") {
        childParent.set(op.__args[1], op.__args[0]);
      }
    }
  }
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i];
    const tag = op.__tag;
    const a = op.__args;
    switch (tag) {
      case "CreateEl": {
        if (isHydrating) {
          const pid = childParent.get(a[0]);
          if (pid !== undefined) {
            const cur = getHydrateCursor(pid);
            const candidate = cur.idx < cur.nodes.length ? cur.nodes[cur.idx] : null;
            if (
              candidate &&
              candidate.nodeType === 1 &&
              String(candidate.tagName).toLowerCase() === String(a[1]).toLowerCase()
            ) {
              cur.idx++;
              domNodes.set(a[0], candidate);
              claimedIds.add(a[0]);
              hydrateStats.claimed++;
              break;
            }
          }
          hydrateStats.created++;
        }
        const el = doc.createElement(a[1]);
        domNodes.set(a[0], el);
        break;
      }
      case "CreateText": {
        if (isHydrating) {
          const pid = childParent.get(a[0]);
          if (pid !== undefined) {
            const cur = getHydrateCursor(pid);
            const candidate = cur.idx < cur.nodes.length ? cur.nodes[cur.idx] : null;
            if (candidate && candidate.nodeType === 3) {
              cur.idx++;
              if (candidate.data !== a[1]) candidate.data = a[1];
              domNodes.set(a[0], candidate);
              claimedIds.add(a[0]);
              hydrateStats.claimed++;
              hydrateStats.textClaimed++;
              break;
            }
          }
          hydrateStats.created++;
        }
        const tn = doc.createTextNode(a[1]);
        domNodes.set(a[0], tn);
        break;
      }
      case "SetAttr": {
        const el = domNodes.get(a[0]);
        if (el) {
          const name = a[1] === "className" ? "class" : a[1] === "htmlFor" ? "for" : a[1];
          if (isHydrating && claimedIds.has(a[0]) && typeof el.getAttribute === "function" && el.getAttribute(name) === a[2]) {
            break;
          }
          el.setAttribute(name, a[2]);
        }
        break;
      }
      case "SetBoolAttr": {
        const el = domNodes.get(a[0]);
        if (el) {
          if (a[2]) el.setAttribute(a[1], "");
          else el.removeAttribute(a[1]);
          if (a[1] in el) el[a[1]] = a[2];
        }
        break;
      }
      case "SetPropVal": {
        const el = domNodes.get(a[0]);
        if (el) {
          el[a[1]] = a[2];
          el.setAttribute(a[1], a[2]);
        }
        break;
      }
      case "SetInnerHtml": {
        const el = domNodes.get(a[0]);
        if (el) el.innerHTML = a[1];
        break;
      }
      case "RemoveAttr": {
        const el = domNodes.get(a[0]);
        if (el) {
          const name = a[1] === "className" ? "class" : a[1] === "htmlFor" ? "for" : a[1];
          el.removeAttribute(name);
        }
        break;
      }
      case "SetEvent": {
        const el = domNodes.get(a[0]);
        if (el) {
          let map = domListeners.get(a[0]);
          if (!map) {
            map = new Map();
            domListeners.set(a[0], map);
          }
          const prev = map.get(a[1]);
          if (prev) el.removeEventListener(a[1], prev);
          const fn = jsVals[a[2]];
          if (typeof fn === "function") {
            el.addEventListener(a[1], fn);
            map.set(a[1], fn);
            if (isHydrating) hydrateStats.eventsBound++;
          }
        }
        break;
      }
      case "RemoveEvent": {
        const el = domNodes.get(a[0]);
        const map = domListeners.get(a[0]);
        if (el && map) {
          const prev = map.get(a[1]);
          if (prev) {
            el.removeEventListener(a[1], prev);
            map.delete(a[1]);
          }
        }
        break;
      }
      case "SetText": {
        const tn = domNodes.get(a[0]);
        if (tn) tn.data = a[1];
        break;
      }
      case "AppendChild": {
        if (isHydrating && claimedIds.has(a[1])) break;
        const parent = domNodes.get(a[0]);
        const child = domNodes.get(a[1]);
        if (parent && child) parent.appendChild(child);
        break;
      }
      case "InsertBefore": {
        if (isHydrating && claimedIds.has(a[1])) break;
        const parent = domNodes.get(a[0]);
        const child = domNodes.get(a[1]);
        const ref = a[2] >= 0 ? domNodes.get(a[2]) : null;
        if (parent && child) parent.insertBefore(child, ref || null);
        break;
      }
      case "RemoveNode": {
        const node = domNodes.get(a[0]);
        if (node && node.parentNode) node.parentNode.removeChild(node);
        domNodes.delete(a[0]);
        domListeners.delete(a[0]);
        break;
      }
    }
  }
}
