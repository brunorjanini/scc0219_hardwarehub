import { afterEach, describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import AuthProvider from "../contexts/AuthContext";
import CartProvider from "../contexts/CartContext";
import { installModelContext, uninstallModelContext } from "../test/webmcp";
import LazyWebMCP from "./LazyWebMCP";

const router = createMemoryRouter([{ path: "/", element: null }]);

function mount() {
  return render(
    <AuthProvider>
      <CartProvider>
        <LazyWebMCP router={router} />
      </CartProvider>
    </AuthProvider>,
  );
}

afterEach(() => {
  uninstallModelContext();
  delete navigator.modelContext;
  localStorage.clear();
});

describe("LazyWebMCP", () => {
  it("registers the tools once the module has loaded, in a browser with WebMCP", async () => {
    const agent = installModelContext();
    mount();
    await expect.poll(() => agent.names()).toContain("get_session");
  });

  it("also works with the older navigator.modelContext", async () => {
    const agent = installModelContext();
    // Same fake, exposed the old way
    Object.defineProperty(navigator, "modelContext", { value: document.modelContext, configurable: true });
    uninstallModelContext();
    mount();
    await expect.poll(() => agent.names()).toContain("get_session");
  });

  it("loads nothing and renders nothing in a browser without WebMCP", () => {
    const { container } = mount();
    expect(container).toBeEmptyDOMElement();
  });
});
