/**
 * @file Loads the WebMCP module only in browsers that have the API, so
 * everyone else downloads none of its code. This file is the only part of
 * the module that ships in the main bundle, which is why it checks for the
 * API inline instead of importing modelContext.js.
 */
import { Suspense, lazy } from "react";

const WebMCP = lazy(() => import("./WebMCP.jsx"));

/**
 * Whether the browser exposes WebMCP (`document` in current Chrome,
 * `navigator` in older builds).
 * @returns {boolean}
 */
const hasWebMCP = () => "modelContext" in document || "modelContext" in navigator;

/**
 * Renders <WebMCP /> when the browser supports it; renders nothing otherwise.
 * @param {{ router: object }} props `router` is the object returned by createBrowserRouter.
 * @returns {JSX.Element | null}
 */
export default function LazyWebMCP({ router }) {
  if (!hasWebMCP()) return null;
  return (
    <Suspense fallback={null}>
      <WebMCP router={router} />
    </Suspense>
  );
}
