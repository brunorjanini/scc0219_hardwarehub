/* eslint-disable react-refresh/only-export-components --
   test helper: it is never hot-reloaded, so mixing a small component with
   helper functions is fine */
// Test helpers for the WebMCP module: a fake `document.modelContext` that
// records the tools a page registers (and drops them when their signal
// aborts, like the browser does), and a renderer that mounts the whole app
// with <WebMCP /> next to the router.
import { render } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { RouterProvider } from "react-router/dom";
import AuthProvider from "../contexts/AuthContext";
import CartProvider from "../contexts/CartContext";
import { SESSION_KEY } from "../contexts/auth";
import { useAuth } from "../contexts/useAuth";
import { routes } from "../routes";
import { preloadLazyPages } from "../utils/lazyPage";
import WebMCP from "../webmcp/WebMCP";
import { resetActivity, setVisible } from "../webmcp/ui/activity";
import { configureDriver, resetDriver } from "../webmcp/ui/driver";
import { vi } from "vitest";

// Registers the lazy pages before any test renders, so they appear at once
await preloadLazyPages();

// Installs a fake WebMCP API on `document`. Call uninstallModelContext() after.
// Visible mode starts OFF (tools act directly); pass { visible: true } to make
// them drive the page's real buttons, without the pauses a person would see.
export function installModelContext({ visible = false } = {}) {
  resetActivity();
  resetDriver();
  configureDriver({ delay: 0, caption: 0, typing: 0, timeout: 1500 });
  setVisible(visible);
  const tools = new Map();
  const modelContext = {
    registerTool: vi.fn((tool, { signal } = {}) => {
      if (tools.has(tool.name)) throw new Error(`duplicate tool ${tool.name}`);
      tools.set(tool.name, tool);
      signal?.addEventListener("abort", () => tools.delete(tool.name), { once: true });
    }),
    waitForToolsUntil: vi.fn(),
  };
  Object.defineProperty(document, "modelContext", { value: modelContext, configurable: true });
  return {
    modelContext,
    tools,
    names: () => [...tools.keys()].sort(),
    // Runs a tool like an agent would; rejects with the tool's error
    call: (name, input = {}, extra = {}) => {
      const tool = tools.get(name);
      if (!tool) throw new Error(`tool ${name} is not registered (have: ${[...tools.keys()].join(", ")})`);
      return tool.execute(input, extra);
    },
  };
}

// Removes the fake API and the assistant's overlay and log
export function uninstallModelContext() {
  delete document.modelContext;
  resetDriver();
  resetActivity();
}

// Buttons that log in and out of the running app (the agent never can)
function SessionButtons({ client, admin }) {
  const { login, logout } = useAuth();
  return (
    <div>
      <button onClick={() => login(client)}>test-login-client</button>
      <button onClick={() => login(admin)}>test-login-admin</button>
      <button onClick={logout}>test-logout</button>
    </div>
  );
}

// Renders the app at `path` with WebMCP mounted, optionally already logged in
export function renderWithWebMCP({ path = "/", session, client, admin } = {}) {
  if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <AuthProvider>
      <CartProvider>
        <SessionButtons client={client} admin={admin} />
        <WebMCP router={router} />
        <RouterProvider router={router} />
      </CartProvider>
    </AuthProvider>,
  );
  return { ...view, router };
}
