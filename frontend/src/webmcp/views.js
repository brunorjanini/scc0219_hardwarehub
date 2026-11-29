/**
 * @file Shapes store records into what agents receive. Every product, cart,
 * order and user that leaves a tool goes through these functions, so private
 * fields (such as passwords) can never leak by accident.
 */
import { keySpecsText } from "../utils/builder";
import { categoryLabel } from "../utils/categories";
import { buildCartLines, cartTotal, lineCount } from "../utils/checkout";
import { formatSpecs } from "../utils/specs";
import { stockStatus } from "../utils/stock";

/**
 * Short product view used in lists.
 * @param {object} product Product from the API.
 * @returns {object}
 */
export function summarizeProduct(product) {
  const status = stockStatus(product);
  return {
    id: String(product.id),
    name: product.name,
    type: product.type === "service" ? "service" : "product",
    category: product.category,
    categoryLabel: categoryLabel(product.category),
    brand: product.brand ?? null,
    price: Number(product.price) || 0,
    oldPrice: Number(product.oldPrice) > 0 ? Number(product.oldPrice) : null,
    stock: product.stock ?? null,
    available: status.available,
    stockLabel: status.label,
    keySpecs: keySpecsText(product),
  };
}

/**
 * Full product view: the summary plus description, sales and labeled specs.
 * @param {object} product Product from the API.
 * @returns {object}
 */
export function describeProduct(product) {
  return {
    ...summarizeProduct(product),
    description: product.description ?? "",
    sold: Number(product.sold) || 0,
    specs: product.specs ?? {},
    specsLabeled: formatSpecs(product.specs).map(({ key, label, value }) => ({ key, label, value })),
  };
}

/**
 * Cart view with today's prices and what would block the purchase.
 * @param {Array<{ productId: string, quantity: number }>} items Cart items.
 * @param {Record<string, object | null>} productsById Products by id (null = deleted).
 * @returns {object}
 */
export function cartView(items, productsById) {
  const lines = buildCartLines(items, productsById);
  const problems = lines
    .filter((line) => line.problem)
    .map((line) => `${line.product?.name ?? "Item removido"}: ${line.problem}`);
  return {
    items: lines.map((line) => ({
      productId: line.productId,
      name: line.product?.name ?? null,
      quantity: line.quantity,
      unitPrice: line.product?.price ?? null,
      subtotal: line.subtotal,
      problem: line.problem || null,
    })),
    units: lineCount(lines),
    total: cartTotal(lines),
    canCheckout: lines.length > 0 && problems.length === 0,
    problems,
  };
}

/**
 * Order view. Name and price are the ones saved at purchase time.
 * @param {object} order Order from the API.
 * @returns {object}
 */
export function orderView(order) {
  const items = (order.items ?? []).map((item) => ({
    productId: String(item.productId),
    name: item.name,
    price: Number(item.price) || 0,
    quantity: Number(item.quantity) || 0,
  }));
  return {
    id: String(order.id),
    date: order.date ?? null,
    status: order.status ?? null,
    total: Number(order.total) || 0,
    units: items.reduce((sum, item) => sum + item.quantity, 0),
    cardLast4: order.cardLast4 ?? null,
    address: order.address ?? null,
    items,
  };
}

/**
 * User view without the password (the store keeps passwords in plain text,
 * so they must never reach an agent).
 * @param {object} user User from the API.
 * @returns {object}
 */
export function userView(user) {
  return {
    id: String(user.id),
    type: user.type === "admin" ? "admin" : "user",
    name: user.name,
    email: user.email,
    username: user.username ?? null,
    phone: user.phone ?? null,
    address: user.address ?? null,
  };
}
