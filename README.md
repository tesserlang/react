# tesserlang/react

A React-compatible UI library — **Virtual DOM, Hooks, O(n log n) Keyed LIS Reconciler, Context, Hydration (`hydrateRoot`), `ErrorBoundary`, `Suspense`, Streaming SSR (`renderToReadableStream`), JSX Runtime, and XSS-Safe SSR (`renderToString`)** — written in [Tesser](https://tesserlang.github.io/) with a **100% pure-safe core** (`0` `unsafe`, `0` `extern`, `{}` effects) compiling to **both browser-ready ES2022 JavaScript (`--target=js --lib`, zero `node:*` imports) and native ARM64 (`--target=llvm`)**.

## Architecture

`tesser.toml` enforces strict trust tiers audited by `tesser verify`:

- **Pure-Safe Core (`react.core.*`)** — `allow_unsafe = false`, `allow_extern = []`, `allow_effects = []`:
  - `src/core/vnode.tsr` — Virtual DOM AST (`Empty`, `Text`, `Element`, `Fragment`, `Comp`), typed Props, and flat `DomOp` patch stream.
  - `src/core/lis.tsr` — O(n log n) Longest Increasing Subsequence (`compute_lis_indices`) for theoretical-minimum keyed DOM moves.
  - `src/core/hooks.tsr` — Component instance slab and Hooks state store (`useState`, `useReducer`, `useRef`, `useMemo`, `useCallback`, `useEffect`, `useLayoutEffect`, `useContext`, dirty batch queue, unmount cleanups).
  - `src/core/reconciler.tsr` — Pure-safe VDOM tree reconciler (prop diffing, prefix/suffix trim + keyed LIS middle diff, Fragment flattening, effect-free component work trampoline).
  - `src/core/ssr.tsr` — React-compatible `renderToString` & `renderToStaticMarkup` with byte-for-byte React 19.3.1 HTML parity, XSS escaping, fast void-tag/name validation, attribute normalization, and `<!-- -->` hydration markers.
- **Quarantined JS/DOM Bridge (`react.dom_abi` + `js/`)** — `allow_unsafe = true`, `allow_extern = ["js"]` (only 10 `unsafe` blocks, 5 `extern "js"` imports):
  - `src/dom_abi/runtime.tsr` — Depth-first component expansion, effect/layout-effect flush ordering, dirty re-render scheduler, and zero-clone SSR fast path.
  - `js/dom_host.mjs` — Thin browser/Node DOM patch applier, in-place SSR hydration cursor (`beginHydration` / `endHydration`), and JS value/event registry.
  - `js/index.mjs` & `js/jsx-runtime.mjs` — Drop-in React API (`createElement`, `Fragment`, `createRoot`, `hydrateRoot`, `ErrorBoundary`, `Suspense`, `flushSync`, all core hooks, `createContext`, `renderToString`, `renderToStaticMarkup`, `renderToReadableStream`) + React 17+ automatic JSX runtime.
  - `examples/browser-demo.html` — Zero-bundler native ESM browser demo exercising `hydrateRoot`, `useState`/`useContext`, 1,000-row LIS swap, `ErrorBoundary`, and `Suspense`.

## Verification & Benchmarks (Apple Silicon ARM64, Node 22, Tesser PR #127)

- **`tesser verify --human .`:** VERIFIED — **160/160 Tier-1 witnesses**, 5 pure core modules (0 `unsafe`, 0 `extern`, `{}` effects), 1 quarantined `react.dom_abi` (10 `unsafe` blocks).
- **Tests:** `tesser test --target=llvm src/core/*.tsr` (5/5 PASS), `node tests/test_react_compat.mjs` (**11/11 suites PASS** — covering DOM, Hooks, Context, 1,000-row LIS keyed swap with **0 creates, 0 removes, 2 DOM moves**, `hydrateRoot` in-place claiming with **0 creates, 0 inserts**, `ErrorBoundary` client + SSR recovery, `Suspense`, and `renderToReadableStream` out-of-order streaming chunks).
- **Bundle & compile speed:** `--target=js --lib` builds `build/tesser_react.mjs` (**94.8 KB unminified, 0 `node:*` imports, 0 `__callMethod`, 0 `__getField`, 0 `try/catch` in user code**) in **16 ms**.
- **Byte-for-byte SSR parity:** 1,000-row table produces **175,229 bytes**, matching **React 19.3.1** (`175,229 bytes`) identically.

| Benchmark (1,000-row table, 3-run median ms, lower is better) | React 19.3.1 | Preact | `tesserlang/react` (`--target=js`) | `tesserlang/react` (`--target=llvm`) |
|---|---:|---:|---:|---:|
| **SSR `renderToString` (build + render)** | 6.46 ms | 0.95 ms | **1.46 ms** *(4.41× faster than React 19)* | — |
| **SSR `renderToString` (pre-built VNode tree)** | 3.23 ms | 0.63 ms | **0.58 ms** *(1.08× faster than Preact, 5.53× faster than React 19!)* | **0.30 ms** *(2.1× faster than Preact, pure byte-scan)* |
| **DOM Create + Unmount 1,000 rows** | — | — | **6.39 ms** | — |
| **DOM Update every 10th row (100 rows)** | — | — | **2.62 ms** | — |
| **DOM Swap row 1 ↔ 998 (LIS: 2 moves)** | — | — | **2.87 ms** | — |

## Building, Testing & Browser Demo

```sh
make all
# Serve the repo root and open examples/browser-demo.html (no bundler required):
python3 -m http.server 8080
```
