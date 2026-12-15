// Head-to-head benchmarks: tesserlang/react (--target=js) vs React 19 vs Preact.
// Runs in Node 22 with warmed-up interleaved rounds.

import { performance } from "node:perf_hooks";
import { createRequire } from "node:module";
import * as TesserReact from "../js/index.mjs";

const require = createRequire("/tmp/react-bench-deps/package.json");
const React = require("react");
const ReactDOMServer = require("react-dom/server");
const Preact = require("preact");
const preactRenderToString = require("preact-render-to-string");

const ROWS = Array.from({ length: 1000 }, (_, i) => ({
  id: `row-${i}`,
  num: String(i + 1),
  label: i % 10 === 0 ? `Item #${i} <hot & "featured">` : `Standard item #${i}`,
  cls: i % 2 === 0 ? "even" : "odd",
}));

function buildTable(h, rows) {
  return h(
    "table",
    { className: "table table-hover" },
    h(
      "tbody",
      null,
      rows.map((r) =>
        h(
          "tr",
          { key: r.id, className: r.cls },
          h("td", { className: "col-md-1" }, r.num),
          h("td", { className: "col-md-4" }, h("a", { href: `#${r.id}` }, r.label)),
          h("td", { className: "col-md-1" }, h("span", { className: "badge" }, "ok"))
        )
      )
    )
  );
}

function median(arr) {
  const s = arr.slice().sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function benchMs(iters, fn) {
  for (let w = 0; w < 5; w++) fn();
  const samples = [];
  for (let r = 0; r < 5; r++) {
    const t0 = performance.now();
    for (let i = 0; i < iters; i++) fn();
    samples.push((performance.now() - t0) / iters);
  }
  return median(samples);
}

// Verify SSR HTML parity first
const reactHtml = ReactDOMServer.renderToString(buildTable(React.createElement, ROWS));
const preactHtml = preactRenderToString.renderToString(buildTable(Preact.h, ROWS));
const tesserHtml = TesserReact.renderToString(buildTable(TesserReact.createElement, ROWS));
console.log(`SSR 1,000-row HTML bytes: React=${reactHtml.length}, Preact=${preactHtml.length}, Tesser=${tesserHtml.length}`);

console.log("\n=== 1. SSR renderToString (1,000-row table, median ms/render, lower is better) ===");
const reactSsr = benchMs(20, () => ReactDOMServer.renderToString(buildTable(React.createElement, ROWS)));
const preactSsr = benchMs(20, () => preactRenderToString.renderToString(buildTable(Preact.h, ROWS)));
const tesserSsr = benchMs(20, () => TesserReact.renderToString(buildTable(TesserReact.createElement, ROWS)));

console.log(`  React ${React.version} (react-dom/server) : ${reactSsr.toFixed(3)} ms (${(1000 / reactSsr).toFixed(0)} renders/s)`);
console.log(`  Preact (preact-render-to-string) : ${preactSsr.toFixed(3)} ms (${(1000 / preactSsr).toFixed(0)} renders/s)`);
console.log(`  tesserlang/react (--target=js)   : ${tesserSsr.toFixed(3)} ms (${(1000 / tesserSsr).toFixed(0)} renders/s)`);

// Also benchmark pure renderToString on pre-built VNode tree (isolating serializer from createElement)
const reactTree = buildTable(React.createElement, ROWS);
const preactTree = buildTable(Preact.h, ROWS);
const tesserTree = buildTable(TesserReact.createElement, ROWS);
console.log("\n=== 2. SSR renderToString ONLY (pre-built 1,000-row VNode tree) ===");
const rOnly = benchMs(20, () => ReactDOMServer.renderToString(reactTree));
const pOnly = benchMs(20, () => preactRenderToString.renderToString(preactTree));
const tOnly = benchMs(20, () => TesserReact.renderToString(tesserTree));
console.log(`  React ${React.version} (render only)      : ${rOnly.toFixed(3)} ms`);
console.log(`  Preact (render only)             : ${pOnly.toFixed(3)} ms`);
console.log(`  tesserlang/react (--target=js)   : ${tOnly.toFixed(3)} ms`);

// --- 3. DOM Reconciliation Benchmark (Mock DOM: Create 1k, Partial Update 1/10, Swap 1<->998, Clear) ---
class FastNode {
  constructor(nt, doc) { this.nodeType = nt; this.ownerDocument = doc; this.parentNode = null; this.childNodes = []; }
}
class FastText extends FastNode {
  constructor(d, doc) { super(3, doc); this.data = d; }
}
class FastEl extends FastNode {
  constructor(tag, doc) { super(1, doc); this.tagName = tag; this.attrs = new Map(); }
  setAttribute(k, v) { this.attrs.set(k, v); }
  removeAttribute(k) { this.attrs.delete(k); }
  addEventListener() {}
  removeEventListener() {}
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.childNodes.push(c); return c; }
  insertBefore(c, r) {
    if (!r) return this.appendChild(c);
    if (c.parentNode) c.parentNode.removeChild(c);
    const i = this.childNodes.indexOf(r);
    c.parentNode = this;
    if (i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
    return c;
  }
  removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) { this.childNodes.splice(i, 1); c.parentNode = null; } return c; }
}
class FastDoc {
  createElement(t) { return new FastEl(t, this); }
  createTextNode(s) { return new FastText(s, this); }
}

const ROWS_UPD = ROWS.map((r, i) => (i % 10 === 0 ? { ...r, label: r.label + " !!!" } : r));
const ROWS_SWAP = ROWS.slice();
[ROWS_SWAP[1], ROWS_SWAP[998]] = [ROWS_SWAP[998], ROWS_SWAP[1]];

function benchTesserDom() {
  const doc = new FastDoc();
  const rootEl = new FastEl("div", doc);
  const root = TesserReact.createRoot(rootEl, doc);

  const createMs = benchMs(10, () => {
    root.render(buildTable(TesserReact.createElement, ROWS));
    root.unmount();
  });

  root.render(buildTable(TesserReact.createElement, ROWS));
  const updMs = benchMs(20, () => {
    root.render(buildTable(TesserReact.createElement, ROWS_UPD));
    root.render(buildTable(TesserReact.createElement, ROWS));
  }) / 2;

  const swapMs = benchMs(20, () => {
    root.render(buildTable(TesserReact.createElement, ROWS_SWAP));
    root.render(buildTable(TesserReact.createElement, ROWS));
  }) / 2;

  root.unmount();
  return { createMs, updMs, swapMs };
}

console.log("\n=== 3. tesserlang/react (--target=js) DOM Reconciliation (1,000 rows) ===");
const td = benchTesserDom();
console.log(`  Create + Unmount 1,000 rows      : ${td.createMs.toFixed(3)} ms`);
console.log(`  Update every 10th row (100 rows) : ${td.updMs.toFixed(3)} ms`);
console.log(`  Swap row 1 <-> 998 (LIS 2 moves) : ${td.swapMs.toFixed(3)} ms`);
