// In-memory fake of the store API for page tests (cart, checkout, orders).
// Tests call vi.mock() on the api modules and then installStore(...) to
// make the mocked functions read and write this fake database.
import { getProduct, listProducts, updateProduct } from "../api/products";
import { createCart, getCartByUser, saveCartItems } from "../api/carts";
import {  getOrder, listOrdersByUser } from "../api/orders";
import { findUsersByEmail, getUser, updateUser } from "../api/users";
import { ApiError } from "../api/http";
import { vi } from "vitest";
import { submitCheckout } from "../api/checkout";
import { validateCoupon } from "../api/coupons";

const notFound = () => new ApiError("Erro na requisição (404)", 404);

// Copies the given data and wires every mocked API function to it.
// Returns the live database so tests can inspect the final state.
export function installStore({ products = [], cartItems = null, users = [], orders = [], coupons = [] } = {}) {
  const db = {
    products: Object.fromEntries(products.map((p) => [String(p.id), { ...p }])),
    cart: cartItems ? { id: "c1", userId: "1", items: cartItems.map((i) => ({ ...i })) } : null,
    users: Object.fromEntries(users.map((u) => [String(u.id), { ...u }])),
    orders: Object.fromEntries(orders.map((o) => [String(o.id), { ...o }])),
  };

  getProduct.mockReset().mockImplementation(async (id) => {
    const product = db.products[String(id)];
    if (!product) throw notFound();
    return { ...product };
  });
  updateProduct.mockReset().mockImplementation(async (id, changes) => {
    db.products[String(id)] = { ...db.products[String(id)], ...changes };
    return { ...db.products[String(id)] };
  });
  listProducts.mockReset().mockImplementation(async () => Object.values(db.products));

  getCartByUser.mockReset().mockImplementation(async () => (db.cart ? { ...db.cart } : null));
  createCart.mockReset().mockImplementation(async (userId, items) => {
    db.cart = { id: "c1", userId, items };
    return { ...db.cart };
  });
  saveCartItems.mockReset().mockImplementation(async (id, items) => {
    db.cart = { ...db.cart, items };
    return { ...db.cart };
  });

  /*
   * createOrder.mockReset().mockImplementation(async (order) => {
    const id = `o${Object.keys(db.orders).length + 1}`;
    db.orders[id] = { ...order, id };
    return { ...db.orders[id] };
  });
  */
  getOrder.mockReset().mockImplementation(async (id) => {
    const order = db.orders[String(id)];
    if (!order) throw notFound();
    return { ...order };
  });

  getUser.mockReset().mockImplementation(async (id) => {
    const user = db.users[String(id)];
    if (!user) throw notFound();
    return { ...user };
  });

  // Optional mocks: wired only when the test file mocked them
  wire(updateUser, async (id, changes) => {
    if (!db.users[String(id)]) throw notFound();
    db.users[String(id)] = { ...db.users[String(id)], ...changes };
    return { ...db.users[String(id)] };
  });
  wire(findUsersByEmail, async (email) =>
    Object.values(db.users).filter((u) => u.email === email).map((u) => ({ ...u })),
  );
  wire(listOrdersByUser, async (userId) =>
    Object.values(db.orders)
      .filter((o) => o.userId === String(userId))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((o) => ({ ...o })),
  );

  db.coupons = Object.fromEntries(
    coupons.map((c) => [
      c.code,
      { minSubtotal: 0, maxUses: null, used: 0, active: true, productIds: [], categories: [], ...c },
    ]),
  );
  const money = (n) => Math.round(n * 100) / 100;
  const eligible = (c, p) =>
    (!c.productIds.length && !c.categories.length) ||
    c.productIds.includes(String(p.id)) ||
    c.categories.includes(p.category);
  const sum = (lines) => money(lines.reduce((s, l) => s + l.product.price * l.quantity, 0));
  const linesOf = (items) =>
    items.map(({ productId, quantity }) => {
      const product = db.products[String(productId)];
      if (!product) throw new ApiError(`Produto ${productId} não encontrado`, 404);
      return { product, quantity };
    });
    const problemOf = (c, lines) => {
      if (!c || !c.active) return "Cupom inválido";
      if (c.expiresAt && new Date(c.expiresAt) < new Date()) return "Cupom expirado";
      if (c.maxUses != null && c.used >= c.maxUses) return "Cupom esgotado";
      const base = sum(lines.filter((l) => eligible(c, l.product)));
      if (base === 0) return "Este cupom não vale para os itens do carrinho";
      if (base < c.minSubtotal) return "Pedido mínimo não atingido";
      return "";
    };
    const discountOf = (c, lines) => {
      const base = sum(lines.filter((l) => eligible(c, l.product)));
      return money(Math.min(c.type === "percent" ? base * (c.value / 100) : c.value, base));
    };

    wire(validateCoupon, async (code, items) => {
      const lines = linesOf(items);
      const c = db.coupons[String(code).trim().toUpperCase()];
      const problem = problemOf(c, lines);
      if (problem) throw new ApiError(problem, 400);
      return {
        code: c.code,
        type: c.type,
        subtotal: sum(lines),
        discount: discountOf(c, lines),
        eligibleProductIds: lines.filter((l) => eligible(c, l.product)).map((l) => String(l.product.id)),
      };
    });

    wire(submitCheckout, async ({ userId, items, address, cardNumber, couponCode }) => {
      const lines = linesOf(items);
      for (const { product, quantity } of lines) {
        if (product.type !== "service" && product.stock < quantity) {
          throw new ApiError(`Estoque insuficiente para "${product.name}"`, 409);
        }
      }
      let coupon = null;
      if (couponCode) {
        coupon = db.coupons[String(couponCode).trim().toUpperCase()];
        const problem = problemOf(coupon, lines);
        if (problem) throw new ApiError(problem, 400);
      }
      const subtotal = sum(lines);
      const discount = coupon ? discountOf(coupon, lines) : 0;
      if (coupon) coupon.used += 1;

      for (const { product, quantity } of lines) {
        product.sold = (product.sold ?? 0) + quantity;
        if (product.type !== "service") product.stock -= quantity;
      }
      const id = `o${Object.keys(db.orders).length + 1}`;
      db.orders[id] = {
        id,
        userId: String(userId),
        items: lines.map(({ product, quantity }) => ({
          productId: String(product.id), name: product.name, price: product.price, quantity,
        })),
        subtotal,
        discount,
        couponCode: coupon?.code,
        total: money(subtotal - discount),
        date: new Date().toISOString(),
        cardLast4: String(cardNumber).replace(/\D/g, "").slice(-4),
        address,
        status: "Pago",
      };
      if (db.cart) db.cart = { ...db.cart, items: [] };
      return { ...db.orders[id] };
    });
    return db;
}

function wire(fn, implementation) {
  if (vi.isMockFunction(fn)) fn.mockReset().mockImplementation(implementation);
}

// The seed client (id "1"), with an address for the checkout form
export const CLIENT = {
  id: "1",
  type: "user",
  name: "Ana Souza",
  email: "user@gmail.com",
  phone: "(16) 99123-4567",
  address: { street: "Av. Trabalhador São-carlense", number: "400", city: "São Carlos", zip: "13566-590" },
};
