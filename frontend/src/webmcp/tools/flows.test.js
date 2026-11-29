// Fallback contract of the flows: when a button or field is not on the page
// they answer `false` without clicking anything, so the tool can act directly.
import { describe, expect, it, vi } from "vitest";
import { ToolError } from "../errors";
import {
  addBuildToCartVisibly,
  addToCartVisibly,
  chooseBuildVisibly,
  clearCartVisibly,
  searchVisibly,
  setCartQuantityVisibly,
  updateStockVisibly,
} from "./flows";

// A page with nothing on it, and a driver that records what it was asked to do
function emptyPage({ cartItems = [] } = {}) {
  const ui = {
    visible: true,
    say: vi.fn(),
    find: vi.fn(() => null),
    waitFor: vi.fn(async (find) => find() || null),
    click: vi.fn(async () => true),
    type: vi.fn(),
    choose: vi.fn(async () => true),
    toggle: vi.fn(async () => true),
  };
  const ctx = {
    ui,
    navigate: vi.fn(async () => {}),
    currentPath: () => "/somewhere",
    latest: () => ({ cart: { items: cartItems } }),
  };
  return { ctx, ui };
}

const product = { id: "13", name: "GeForce RTX 4070 SUPER 12GB" };

describe("flows give up cleanly when the page lacks what they need", () => {
  it("addToCartVisibly: no add button -> false, nothing clicked or typed", async () => {
    const { ctx, ui } = emptyPage();
    expect(await addToCartVisibly(ctx, { product, quantity: 2 })).toBe(false);
    expect(ui.click).not.toHaveBeenCalled();
    expect(ui.type).not.toHaveBeenCalled();
  });

  it("setCartQuantityVisibly: no row -> false, for both typing and removing", async () => {
    const { ctx, ui } = emptyPage();
    expect(await setCartQuantityVisibly(ctx, product, 3)).toBe(false);
    expect(await setCartQuantityVisibly(ctx, product, 0)).toBe(false);
    expect(ui.click).not.toHaveBeenCalled();
  });

  it("clearCartVisibly: no Esvaziar button -> false", async () => {
    const { ctx, ui } = emptyPage();
    expect(await clearCartVisibly(ctx)).toBe(false);
    expect(ui.click).not.toHaveBeenCalled();
  });

  it("chooseBuildVisibly: Builder not ready -> false", async () => {
    const { ctx } = emptyPage();
    expect(await chooseBuildVisibly(ctx, { cpu: product })).toBe(false);
  });

  it("addBuildToCartVisibly: no assembly box when one is wanted, or no add button -> false", async () => {
    const { ctx, ui } = emptyPage();
    expect(await addBuildToCartVisibly(ctx, { cpu: product }, true)).toBe(false);
    expect(await addBuildToCartVisibly(ctx, { cpu: product }, false)).toBe(false);
    expect(ui.click).not.toHaveBeenCalled();
  });

  it("updateStockVisibly: no stock field -> false", async () => {
    const { ctx, ui } = emptyPage();
    expect(await updateStockVisibly(ctx, product, 9)).toBe(false);
    expect(ui.type).not.toHaveBeenCalled();
  });

  it("searchVisibly: no filter form, or an offers-only search -> false", async () => {
    const { ctx } = emptyPage();
    expect(await searchVisibly(ctx, { search: "ryzen" })).toBe(false);
    expect(await searchVisibly(ctx, { onSale: true })).toBe(false);
  });
});

describe("once the final button is pressed, a flow never answers false", () => {
  it("addToCartVisibly throws when the page does not confirm, instead of letting the tool add it again", async () => {
    const { ctx, ui } = emptyPage();
    ui.find.mockImplementation((name) =>
      typeof name === "string" && name.startsWith("Adicionar") ? { id: "add" } : null,
    );
    await expect(addToCartVisibly(ctx, { product, quantity: 1 })).rejects.toBeInstanceOf(ToolError);
    expect(ui.click).toHaveBeenCalledTimes(1);
  });

  it("clearCartVisibly throws when the cart is not empty afterwards", async () => {
    const { ctx, ui } = emptyPage({ cartItems: [{ productId: "13", quantity: 1 }] });
    ui.find.mockImplementation((name) =>
      name === "Esvaziar carrinho" || name === "Sim, esvaziar" ? { id: name } : null,
    );
    await expect(clearCartVisibly(ctx)).rejects.toThrow(/não confirmou/);
  });
});
