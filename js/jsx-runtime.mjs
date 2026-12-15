// React 17+ automatic JSX runtime (`jsxImportSource: "tesser-react"`).

import { createElement, Fragment } from "./index.mjs";

export { Fragment };

export function jsx(type, props, key) {
  if (key !== undefined) {
    props = props ? { ...props, key } : { key };
  }
  return createElement(type, props);
}

export const jsxs = jsx;
export const jsxDEV = jsx;
