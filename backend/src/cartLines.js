/** @file Turns the cart sent by a client into [{ product, quantity }], read from the DB. */
const { products } = require("./models");
const { httpError } = require("./errors");

/**
 * @param {Array<{ productId: string, quantity: number }>} items Cart items from the request.
 * @returns {Promise<Array<{ product: object, quantity: number }>>}
 * @throws {Error} HTTP 400 for an empty or invalid cart, 404 for an unknown product.
 */

async function loadLines(items) {
  if (!Array.isArray(items) || items.length === 0) throw httpError(400, "Seu carrinho está vazio.");

  // Merge repeated lines of the same product
  const quantities = new Map();
  for (const item of items) {
    const quantity = Number(item.quantity);
    if (!item.productId || !Number.isInteger(quantity) || quantity < 1) {
      throw httpError(400, "Item de carrinho inválido");
    }
    quantities.set(item.productId, (quantities.get(item.productId) || 0) + quantity);
  }

  const found = await products.find({ _id: { $in: [...quantities.keys()] } });
  const byId = new Map(found.map((p) => [p.id, p]));
  return [...quantities].map(([productId, quantity]) => {
    const product = byId.get(productId);
    if (!product) throw httpError(404, `Produto ${productId} não encontrado`);
    return { product, quantity };
  });
}

module.exports = { loadLines };
