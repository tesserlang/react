// Comprehensive React-compatibility test suite for tesserlang/react (DOM + Hooks + LIS + Context + SSR + JSX).

import assert from "node:assert/strict";
import {
  createElement as h,
  Fragment,
  createRoot,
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
} from "../js/index.mjs";
import { jsx, jsxs } from "../js/jsx-runtime.mjs";

// --- Minimal spec-accurate DOM with mutation counters (for verifying LIS minimal moves) ---

class MockNode {
  constructor(nodeType, doc) {
    this.nodeType = nodeType;
    this.ownerDocument = doc;
    this.parentNode = null;
    this.childNodes = [];
  }
}

class MockText extends MockNode {
  constructor(data, doc) {
    super(3, doc);
    this._data = String(data);
  }
  get data() { return this._data; }
  set data(v) { this._data = String(v); this.ownerDocument.stats.setText++; }
  toHTML() { return this._data; }
}

class MockElement extends MockNode {
  constructor(tag, doc) {
    super(1, doc);
    this.tagName = tag.toUpperCase();
    this.localName = tag.toLowerCase();
    this.attrs = new Map();
    this.listeners = new Map();
    this.innerHTML = "";
    this.value = "";
    this.disabled = false;
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); this.ownerDocument.stats.setAttr++; }
  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  removeAttribute(k) { this.attrs.delete(k); this.ownerDocument.stats.removeAttr++; }
  addEventListener(ev, fn) { this.listeners.set(ev, fn); }
  removeEventListener(ev, fn) { if (this.listeners.get(ev) === fn) this.listeners.delete(ev); }
  dispatchEvent(evName, payload) {
    const fn = this.listeners.get(evName);
    if (fn) fn(payload || { type: evName, target: this });
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child, true);
    child.parentNode = this;
    this.childNodes.push(child);
    this.ownerDocument.stats.inserts++;
    return child;
  }
  insertBefore(child, ref) {
    if (!ref) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child, true);
    const idx = this.childNodes.indexOf(ref);
    if (idx < 0) return this.appendChild(child);
    child.parentNode = this;
    this.childNodes.splice(idx, 0, child);
    this.ownerDocument.stats.inserts++;
    return child;
  }
  removeChild(child, isMove = false) {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
      if (!isMove) this.ownerDocument.stats.removes++;
    }
    return child;
  }
  get textContent() {
    if (this.innerHTML) return this.innerHTML;
    return this.childNodes.map((c) => (c.nodeType === 3 ? c.data : c.textContent)).join("");
  }
  toHTML() {
    let attrs = "";
    for (const [k, v] of this.attrs.entries()) attrs += ` ${k}="${v}"`;
    const body = this.innerHTML || this.childNodes.map((c) => c.toHTML()).join("");
    return `<${this.localName}${attrs}>${body}</${this.localName}>`;
  }
}

class MockDocument {
  constructor() {
    this.stats = { creates: 0, createTexts: 0, setText: 0, setAttr: 0, removeAttr: 0, inserts: 0, removes: 0 };
  }
  resetStats() {
    this.stats = { creates: 0, createTexts: 0, setText: 0, setAttr: 0, removeAttr: 0, inserts: 0, removes: 0 };
  }
  createElement(tag) { this.stats.creates++; return new MockElement(tag, this); }
  createTextNode(t) { this.stats.createTexts++; return new MockText(t, this); }
}

function runTests() {
  const doc = new MockDocument();

  // 1. Mount, className/htmlFor/style/boolean/Fragment
  {
    const container = new MockElement("div", doc);
    const root = createRoot(container, doc);
    root.render(
      h(
        "section",
        { className: "hero", style: { backgroundColor: "black", fontSize: "16px" } },
        h("label", { htmlFor: "name" }, "Name"),
        h(Fragment, null, h("input", { id: "name", disabled: true, value: "Tesser" }), h("span", null, "OK"))
      )
    );
    const sec = container.childNodes[0];
    assert.equal(sec.getAttribute("class"), "hero");
    assert.equal(sec.getAttribute("style"), "background-color:black;font-size:16px");
    assert.equal(sec.childNodes.length, 3);
    assert.equal(sec.childNodes[0].getAttribute("for"), "name");
    assert.equal(sec.childNodes[1].disabled, true);
    assert.equal(sec.childNodes[1].value, "Tesser");
    assert.equal(sec.childNodes[2].textContent, "OK");
    root.unmount();
    assert.equal(container.childNodes.length, 0);
    console.log("  PASS: test_mount_props_style_fragment_unmount");
  }

  // 2. useState + events + flushSync + functional updaters + Object.is bailout
  {
    const container = new MockElement("div", doc);
    let renders = 0;
    let incFn = null;
    let noopFn = null;
    function Counter({ start }) {
      renders++;
      const [count, setCount] = useState(start);
      incFn = () => setCount((c) => c + 1);
      noopFn = () => setCount((c) => c);
      return h("button", { onClick: () => setCount(count + 1) }, `Count: ${count}`);
    }
    const root = createRoot(container, doc);
    root.render(h(Counter, { start: 10 }));
    assert.equal(container.textContent, "Count: 10");
    assert.equal(renders, 1);

    // Click triggers state update; flushSync commits immediately
    flushSync(() => container.childNodes[0].dispatchEvent("click"));
    assert.equal(container.textContent, "Count: 11");
    assert.equal(renders, 2);

    // Multiple batched updates inside one flushSync
    flushSync(() => {
      incFn();
      incFn();
    });
    assert.equal(container.textContent, "Count: 13");

    // Object.is bailout -> zero extra renders!
    const before = renders;
    flushSync(() => noopFn());
    assert.equal(renders, before);
    root.unmount();
    console.log("  PASS: test_useState_events_batching_and_bailout");
  }

  // 3. useReducer + useMemo + useCallback + useRef
  {
    const container = new MockElement("div", doc);
    let memoRuns = 0;
    let dispatchRef = null;
    let capturedRef = null;
    let capturedCb = null;

    function reducer(state, action) {
      if (action.type === "inc") return { ...state, n: state.n + 1 };
      if (action.type === "tag") return { ...state, tag: action.tag };
      return state;
    }
    function App() {
      const [s, dispatch] = useReducer(reducer, { n: 2, tag: "a" });
      dispatchRef = dispatch;
      const r = useRef(0);
      r.current += 1;
      capturedRef = r;
      const doubled = useMemo(() => {
        memoRuns++;
        return s.n * 2;
      }, [s.n]);
      const cb = useCallback(() => s.n, [s.n]);
      capturedCb = cb;
      return h("div", null, `${s.tag}:${doubled}:r${r.current}`);
    }
    const root = createRoot(container, doc);
    root.render(h(App, null));
    assert.equal(container.textContent, "a:4:r1");
    assert.equal(memoRuns, 1);
    const cb1 = capturedCb;
    const ref1 = capturedRef;

    // Changing `tag` does NOT recompute useMemo([s.n]) or recreate useCallback([s.n])
    flushSync(() => dispatchRef({ type: "tag", tag: "b" }));
    assert.equal(container.textContent, "b:4:r2");
    assert.equal(memoRuns, 1);
    assert.equal(capturedCb, cb1);
    assert.equal(capturedRef, ref1);

    // Changing `n` DOES recompute useMemo and update useCallback
    flushSync(() => dispatchRef({ type: "inc" }));
    assert.equal(container.textContent, "b:6:r3");
    assert.equal(memoRuns, 2);
    assert.notEqual(capturedCb, cb1);
    root.unmount();
    console.log("  PASS: test_useReducer_useMemo_useCallback_useRef");
  }

  // 4. useLayoutEffect & useEffect ordering + deps + cleanup + unmount cleanup
  {
    const container = new MockElement("div", doc);
    const log = [];
    let setValFn = null;

    function EffComp() {
      const [v, setV] = useState(1);
      setValFn = setV;
      useLayoutEffect(() => {
        log.push(`layout:${v}`);
        return () => log.push(`layout-clean:${v}`);
      }, [v]);
      useEffect(() => {
        log.push(`effect:${v}`);
        return () => log.push(`effect-clean:${v}`);
      }, [v]);
      return h("p", null, String(v));
    }
    const root = createRoot(container, doc);
    root.render(h(EffComp, null));
    assert.deepEqual(log, ["layout:1", "effect:1"]);

    flushSync(() => setValFn(2));
    assert.deepEqual(log, [
      "layout:1", "effect:1",
      "layout-clean:1", "layout:2",
      "effect-clean:1", "effect:2",
    ]);

    root.unmount();
    assert.ok(log.includes("layout-clean:2"));
    assert.ok(log.includes("effect-clean:2"));
    console.log("  PASS: test_useLayoutEffect_useEffect_and_cleanups");
  }

  // 5. createContext + nested Provider shadowing + useContext
  {
    const container = new MockElement("div", doc);
    const ThemeCtx = createContext("light");
    function Reader() {
      return h("span", null, useContext(ThemeCtx));
    }
    function Tree() {
      return h(
        "div",
        null,
        h(Reader, null),
        h(
          ThemeCtx.Provider,
          { value: "dark" },
          h(Reader, null),
          h(ThemeCtx.Provider, { value: "neon" }, h(Reader, null)),
          h(Reader, null)
        ),
        h(Reader, null)
      );
    }
    const root = createRoot(container, doc);
    root.render(h(Tree, null));
    assert.equal(container.textContent, "lightdarkneondarklight");
    root.unmount();
    console.log("  PASS: test_createContext_nested_provider_shadowing");
  }

  // 6. Keyed LIS reconciliation on 1,000-row table swap (0 creates, 0 removes, <= 2 moves!)
  {
    const container = new MockElement("div", doc);
    const root = createRoot(container, doc);
    const rows = Array.from({ length: 1000 }, (_, i) => ({ id: `k${i}`, label: `Row ${i}` }));
    const makeTable = (rs) =>
      h("tbody", null, rs.map((r) => h("tr", { key: r.id }, h("td", null, r.label))));

    root.render(makeTable(rows));
    const tbody = container.childNodes[0];
    assert.equal(tbody.childNodes.length, 1000);
    assert.equal(tbody.childNodes[1].textContent, "Row 1");
    assert.equal(tbody.childNodes[998].textContent, "Row 998");

    // Swap row 1 and row 998 (classic js-framework-benchmark "swap rows"!)
    const swapped = rows.slice();
    [swapped[1], swapped[998]] = [swapped[998], swapped[1]];
    doc.resetStats();
    root.render(makeTable(swapped));
    assert.equal(tbody.childNodes[1].textContent, "Row 998");
    assert.equal(tbody.childNodes[998].textContent, "Row 1");
    assert.equal(doc.stats.creates, 0, "swap must create 0 DOM elements");
    assert.equal(doc.stats.removes, 0, "swap must remove 0 DOM elements");
    assert.ok(doc.stats.inserts <= 2, `LIS swap should take <= 2 moves, took ${doc.stats.inserts}`);
    root.unmount();
    console.log(`  PASS: test_keyed_lis_1000_row_swap (0 creates, 0 removes, ${doc.stats.inserts} DOM moves!)`);
  }

  // 7. SSR renderToString + renderToStaticMarkup + XSS escaping + JSX runtime
  {
    function Card({ title, body }) {
      return jsxs("article", {
        className: "card",
        children: [
          jsx("h2", { children: title }),
          jsxs("p", { children: ["By ", body] }),
          jsx("hr", {}),
        ],
      });
    }
    const html = renderToString(jsx(Card, { title: '<img src=x onerror="1">', body: "Alice & Bob" }));
    assert.equal(
      html,
      '<article class="card"><h2>&lt;img src=x onerror=&quot;1&quot;&gt;</h2><p>By <!-- -->Alice &amp; Bob</p><hr/></article>'
    );
    const stat = renderToStaticMarkup(jsx(Card, { title: "Hi", body: "Joe" }));
    assert.equal(stat, '<article class="card"><h2>Hi</h2><p>By Joe</p><hr/></article>');
    console.log("  PASS: test_ssr_renderToString_xss_and_jsx_runtime");
  }

  console.log("ALL 7 REACT COMPATIBILITY + HOOKS + LIS + SSR + JSX SUITES PASSED!");
}

runTests();
