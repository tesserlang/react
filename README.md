# tesserlang/react

A React-compatible UI library — **Virtual DOM, Hooks, O(n log n) Keyed LIS Reconciler, Context, JSX Runtime, and XSS-Safe SSR (`renderToString`)** — written in [Tesser](https://tesserlang.github.io/) (v0.9.1) with a **100% pure-safe core** (`0` `unsafe`, `0` `extern`, `{}` effects) compiling to **both JavaScript (`--target=js --emit-dts`) and native ARM64 (`--target=llvm`)**.

## Architecture

`tesser.toml` enforces strict trust tiers audited by `tesser verify`:

- **Pure-Safe Core (`react.core.*`)** — `allow_unsafe = false`, `allow_extern = []`, `allow_effects = []`:
  - `src/core/vnode.tsr` — Virtual DOM AST (`Empty`, `Text`, `Element`, `Fragment`, `Comp`), typed Props, and flat `DomOp` patch stream.
  - `src/core/lis.tsr` — O(n log n) Longest Increasing Subsequence (`compute_lis_indices`) for theoretical-minimum keyed DOM moves.
  - `src/core/hooks.tsr` — Component instance slab and Hooks state store (`useState`, `useReducer`, `useRef`, `useMemo`, `useCallback`, `useEffect`, `useLayoutEffect`, `useContext`, dirty batch queue, unmount cleanups).
  - `src/core/reconciler.tsr` — Pure-safe VDOM tree reconciler (prop diffing, prefix/suffix trim + keyed LIS middle diff, Fragment flattening, effect-free component work trampoline).
  - `src/core/ssr.tsr` — React-compatible `renderToString` & `renderToStaticMarkup` with byte-for-byte React 19.3.1 HTML parity, XSS escaping, void tags, attribute normalization, and `<!-- -->` hydration markers.
- **Quarantined JS/DOM Bridge (`react.dom_abi` + `js/`)** — `allow_unsafe = true`, `allow_extern = ["js"]` (only 10 `unsafe` blocks, 5 `extern "js"` imports):
  - `src/dom_abi/runtime.tsr` — Depth-first component expansion, effect/layout-effect flush ordering, dirty re-render scheduler, and zero-clone SSR fast path.
  - `js/dom_host.mjs` — Thin browser/Node DOM patch applier and JS value/event registry.
  - `js/index.mjs` & `js/jsx-runtime.mjs` — Drop-in React API (`createElement`, `Fragment`, `createRoot`, `flushSync`, all core hooks, `createContext`, `renderToString`) + React 17+ automatic JSX runtime.

## Verification & Benchmarks (Apple Silicon ARM64, Tesser v0.9.1, Node 22)

- **`tesser verify --human .`:** VERIFIED — **160/160 Tier-1 witnesses**, 5 pure core modules (0 `unsafe`, 0 `extern`, `{}` effects), 1 quarantined `react.dom_abi` (10 `unsafe` blocks).
- **Dual-backend tests:** `tesser test --target=llvm .` (5/5 PASS), `tesser test --target=js .` (5/5 PASS), `node tests/test_react_compat.mjs` (7/7 suites PASS — including 1,000-row keyed LIS swap with **0 creates, 0 removes, and 2 DOM moves**).
- **Compile times:** `--target=js --emit-dts` builds `tesser_react.mjs` + `tesser_react.d.ts` (18 KB) in **15.6 ms**; `--target=llvm` native binary (68 KB) builds in **129 ms**.
- **Byte-for-byte SSR parity:** 1,000-row table produces **175,229 bytes**, matching **React 19.3.1** (`175,229 bytes`) identically.

| Benchmark (1,000-row table, median ms, lower is better) | React 19.3.1 | Preact | `tesserlang/react` (`--target=js`) | `tesserlang/react` (`--target=llvm`) |
|---|---:|---:|---:|---:|
| **SSR `renderToString` (build + render)** | 6.38 ms | 0.92 ms | **8.04 ms** | — |
| **SSR `renderToString` (pre-built VNode tree)** | 3.12 ms | 0.59 ms | **6.60 ms** | **2.22 ms** *(1.41× faster than React 19)* |
| **DOM Create + Unmount 1,000 rows** | — | — | **12.01 ms** | — |
| **DOM Update every 10th row (100 rows)** | — | — | **10.85 ms** | — |
| **DOM Swap row 1 ↔ 998 (LIS: 2 moves)** | — | — | **11.18 ms** | — |

## Building & Testing

```sh
make all
```
