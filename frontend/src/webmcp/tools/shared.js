/**
 * @file Helpers shared by several tools: product lookups, page
 * normalization and the annotations every tool declares.
 */
import { getProduct } from "../../api/products";
import { categoryLabel } from "../../utils/categories";
import { fetchProducts } from "../../utils/checkout";
import { ToolError } from "../errors";

/** Annotations of tools that only read data. */
export const READ_ONLY = { readOnlyHint: true, consequentialHint: false };

/** Annotations of tools that change data but are easy to undo. */
export const WRITES = { readOnlyHint: false, consequentialHint: false };

/** Annotations of tools whose effect is hard to undo (the user approves them). */
export const CONSEQUENTIAL = { readOnlyHint: false, consequentialHint: true };

/**
 * Fetches one product, turning a 404 into a readable error.
 * @param {string} id Product id.
 * @returns {Promise<object>} The product.
 * @throws {ToolError} When the product does not exist.
 */
export async function fetchProduct(id) {
  try {
    return await getProduct(id);
  } catch (error) {
    if (error.status === 404) throw new ToolError(`Produto "${id}" não encontrado.`);
    throw error;
  }
}

/**
 * Normalizes a list response: the API answers with an array, or with
 * `{ data, items, pages }` when a page was requested.
 * @param {unknown} result Response body.
 * @returns {{ data: object[], items: number, pages: number }}
 */
export function readPage(result) {
  if (Array.isArray(result)) return { data: result, items: result.length, pages: 1 };
  const data = Array.isArray(result?.data) ? result.data : [];
  return { data, items: Number(result?.items ?? data.length), pages: Number(result?.pages ?? 1) };
}

/**
 * Loads the products of a build and checks each one fits its slot.
 * @param {Record<string, string>} parts Product id per slot.
 * @returns {Promise<Record<string, object>>} Product per filled slot.
 * @throws {ToolError} When a product is missing or sits in the wrong slot.
 */
export async function loadParts(parts) {
  const entries = Object.entries(parts);
  const byId = await fetchProducts(entries.map(([, id]) => id));
  const result = {};
  for (const [slot, id] of entries) {
    const product = byId[String(id)];
    if (!product) throw new ToolError(`Produto "${id}" não encontrado.`);
    if (product.category !== slot) {
      throw new ToolError(
        `O produto "${product.name}" (id ${id}) é da categoria ${categoryLabel(product.category)} ` +
          `e não pode ocupar a posição ${categoryLabel(slot)}.`,
      );
    }
    result[slot] = product;
  }
  return result;
}
