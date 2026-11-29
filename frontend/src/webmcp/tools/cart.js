/**
 * @file Cart tools (clients only). Changes go through the store's own
 * CartContext, so they are saved on the server in order, follow the stock
 * rules of the cart page and update the cart badge on screen at once.
 */
import { ASSEMBLY_SERVICE_ID, addBlockReason, buildCartEntries } from "../../utils/builder";
import { addItems as addEntries, setItemQuantity } from "../../utils/cart";
import { analyzeCompatibility } from "../../utils/compatibility";
import { fetchProducts } from "../../utils/checkout";
import { optionalBoolean, parseParts, requireNumber, requireString } from "../input";
import { ToolError } from "../errors";
import { cartView } from "../views";
import { PARTS_SCHEMA } from "./builder";
import {
  addBuildToCartVisibly,
  addToCartVisibly,
  chooseBuildVisibly,
  clearCartVisibly,
  setCartQuantityVisibly,
} from "./flows";
import { CONSEQUENTIAL, READ_ONLY, WRITES, fetchProduct, loadParts } from "./shared";

/** Most distinct products one `add_to_cart` call may add. */
export const MAX_CART_LINES = 20;

/** Longest wait for the cart to finish loading, in milliseconds. */
const CART_WAIT_MS = 3000;

/**
 * Waits until the cart is loaded from the server.
 * @param {object} ctx Tool context.
 * @returns {Promise<object>} The ready cart context value.
 * @throws {ToolError} When the cart could not be loaded.
 */
async function readyCart(ctx) {
  const deadline = Date.now() + CART_WAIT_MS;
  let cart = ctx.latest().cart;
  while (cart.status === "loading" && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    cart = ctx.latest().cart;
  }
  if (cart.status !== "ready") {
    throw new ToolError(cart.error || "Não foi possível carregar o carrinho. Recarregue a página.");
  }
  return cart;
}

/**
 * Cart view with today's prices.
 * @param {Array<{ productId: string, quantity: number }>} items Cart items.
 * @returns {Promise<object>}
 */
async function loadCartView(items) {
  const byId = await fetchProducts(items.map((item) => item.productId));
  return cartView(items, byId);
}

/**
 * Unwraps the result of a CartContext change.
 * @param {{ items?: object[], error?: string }} outcome Result of cart.addItems() and friends.
 * @returns {object[]} The new cart items.
 * @throws {ToolError} When the store rejected the change.
 */
function itemsOrThrow(outcome) {
  if (outcome.error) throw new ToolError(outcome.error);
  return outcome.items;
}

/** Tool: read the cart. */
export const getCart = {
  name: "get_cart",
  title: "Ver carrinho",
  description:
    "Show the client's cart with today's prices, the total and anything that would block the purchase " +
    "(out of stock, removed product). canCheckout tells whether the payment page can be completed.",
  inputSchema: { type: "object", properties: {} },
  annotations: READ_ONLY,
  /** @returns {Promise<object>} Cart view. */
  async execute(_input, ctx) {
    const cart = await readyCart(ctx);
    return loadCartView(cart.items);
  },
};

/** Tool: add products to the cart. */
export const addToCart = {
  name: "add_to_cart",
  title: "Adicionar ao carrinho",
  description:
    "Add products to the client's cart, merging with lines already there. All or nothing: if one product " +
    "cannot be added (no stock, per-item limit) nothing changes and the error names it. Returns the new cart.",
  inputSchema: {
    type: "object",
    properties: {
      items: {
        type: "array",
        minItems: 1,
        maxItems: MAX_CART_LINES,
        items: {
          type: "object",
          properties: {
            productId: { type: "string" },
            quantity: { type: "integer", minimum: 1, description: "Units to add (default 1)" },
          },
          required: ["productId"],
        },
      },
    },
    required: ["items"],
  },
  annotations: WRITES,
  /**
   * @param {{ items?: Array<{ productId: string, quantity?: number }> }} input Tool input.
   * @returns {Promise<object>} The new cart view.
   */
  async execute(input, ctx) {
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new ToolError('Informe "items": uma lista com pelo menos um produto.');
    }
    if (input.items.length > MAX_CART_LINES) {
      throw new ToolError(`Adicione no máximo ${MAX_CART_LINES} produtos por chamada.`);
    }
    const wanted = input.items.map((item) => ({
      id: requireString(item?.productId, "productId"),
      quantity: item.quantity === undefined ? 1 : requireNumber(item.quantity, "quantity", { min: 1, integer: true }),
    }));

    const cart = await readyCart(ctx);
    const byId = await fetchProducts(wanted.map((item) => item.id));
    const entries = wanted.map(({ id, quantity }) => {
      const product = byId[id];
      if (!product) throw new ToolError(`Produto "${id}" não encontrado.`);
      return { product, quantity };
    });

    // Dry run: checks stock and limits of every product before anything is clicked
    const check = addEntries(cart.items, entries);
    if (check.error) throw new ToolError(check.error);

    // Visible mode: open each product page and press its "Adicionar" button
    if (ctx.ui.visible) {
      return ctx.ui.run(async () => {
        for (const entry of entries) {
          // A page without the button is handled directly
          if (!(await addToCartVisibly(ctx, entry))) itemsOrThrow(await ctx.latest().cart.addItems([entry]));
        }
        return loadCartView(ctx.latest().cart.items);
      });
    }

    const items = itemsOrThrow(await cart.addItems(entries));
    return cartView(items, byId);
  },
};

/** Tool: change the quantity of a cart line. */
export const updateCartItem = {
  name: "update_cart_item",
  title: "Alterar quantidade",
  description: "Set the quantity of a product in the cart. A quantity of 0 removes the line. Returns the new cart.",
  inputSchema: {
    type: "object",
    properties: {
      productId: { type: "string" },
      quantity: { type: "integer", minimum: 0, description: "New quantity; 0 removes the product" },
    },
    required: ["productId", "quantity"],
  },
  annotations: WRITES,
  /**
   * @param {{ productId?: string, quantity?: number }} input Tool input.
   * @returns {Promise<object>} The new cart view.
   */
  async execute(input, ctx) {
    const productId = requireString(input.productId, "productId");
    const quantity = requireNumber(input.quantity, "quantity", { min: 0, integer: true });
    const cart = await readyCart(ctx);

    // The product is only needed to find its row; removing works for a deleted one too
    let product = null;
    try {
      product = await fetchProduct(productId);
    } catch (error) {
      if (quantity !== 0) throw error;
    }

    if (quantity > 0) {
      const check = setItemQuantity(cart.items, product, quantity);
      if (check.error) throw new ToolError(check.error);
    }

    // Visible mode: type the quantity (or press "Remover") on the cart page
    if (ctx.ui.visible && product && (await ctx.ui.run(() => setCartQuantityVisibly(ctx, product, quantity)))) {
      return loadCartView(ctx.latest().cart.items);
    }

    if (quantity === 0) return loadCartView(itemsOrThrow(await cart.removeItem(productId)));
    return loadCartView(itemsOrThrow(await cart.setQuantity(product, quantity)));
  },
};

/** Tool: empty the cart after the user approves. */
export const clearCart = {
  name: "clear_cart",
  title: "Esvaziar carrinho",
  description:
    "Remove every product from the client's cart. The user is asked to approve it on screen first; if they " +
    "decline, nothing changes and cleared is false.",
  inputSchema: { type: "object", properties: {} },
  annotations: CONSEQUENTIAL,
  /**
   * @returns {Promise<{ cleared: boolean, reason?: string }>}
   */
  async execute(_input, ctx, extra) {
    const cart = await readyCart(ctx);
    if (cart.items.length === 0) return { cleared: true, reason: "O carrinho já estava vazio." };

    const units = cart.count;
    const approved = await ctx.approve({
      title: "Esvaziar o carrinho?",
      lines: [`O assistente quer remover tudo do seu carrinho (${units} ${units === 1 ? "unidade" : "unidades"}).`],
      confirmLabel: "Esvaziar",
      signal: extra.signal,
    });
    if (!approved) return { cleared: false, reason: "O usuário não autorizou." };

    // Visible mode: press the page's own "Esvaziar carrinho" and confirm
    if (ctx.ui.visible && (await ctx.ui.run(() => clearCartVisibly(ctx)))) return { cleared: true };

    itemsOrThrow(await ctx.latest().cart.clearCart());
    return { cleared: true };
  },
};

/** Tool: add a whole build to the cart. */
export const addBuildToCart = {
  name: "add_build_to_cart",
  title: "Adicionar montagem ao carrinho",
  description:
    "Add every part of a complete PC build (all seven slots), and optionally the assembly service, to the cart " +
    "in one step. Same rules as the Builder page: incompatibilities and out-of-stock parts block it. Returns " +
    "the new cart.",
  inputSchema: {
    type: "object",
    properties: {
      parts: PARTS_SCHEMA,
      withAssembly: { type: "boolean", description: "Also add the PC assembly service (default false)" },
    },
    required: ["parts"],
  },
  annotations: WRITES,
  /**
   * @param {{ parts?: object, withAssembly?: boolean }} input Tool input.
   * @returns {Promise<object>} The new cart view.
   */
  async execute(input, ctx) {
    const products = await loadParts(parseParts(input.parts));
    const reason = addBlockReason(analyzeCompatibility(products), products, { isAdmin: false });
    if (reason) throw new ToolError(reason);

    let assembly = null;
    if (optionalBoolean(input.withAssembly, "withAssembly")) {
      assembly = await fetchProduct(ASSEMBLY_SERVICE_ID).catch(() => null);
      if (assembly?.category !== "service") {
        throw new ToolError("O serviço de montagem não está disponível no momento.");
      }
    }

    const cart = await readyCart(ctx);

    // Visible mode: fill the Builder and press "Adicionar configuração ao carrinho"
    if (ctx.ui.visible) {
      const done = await ctx.ui.run(
        async () =>
          (await chooseBuildVisibly(ctx, products)) && (await addBuildToCartVisibly(ctx, products, Boolean(assembly))),
      );
      if (done) return loadCartView(ctx.latest().cart.items);
    }

    const items = itemsOrThrow(await cart.addItems(buildCartEntries(products, assembly)));
    return loadCartView(items);
  },
};

export const cartTools = [getCart, addToCart, updateCartItem, clearCart, addBuildToCart];
