/**
 * @file Account tools (clients only): saved builds and order history.
 * Everything is scoped to the logged-in client; an agent can never read
 * another customer's data through these tools.
 */
import { createBuild, listBuildsByUser } from "../../api/builds";
import { getOrder, listOrdersByUser } from "../../api/orders";
import { sameId } from "../../api/http";
import { BUILDER_CATEGORIES, categoryLabel } from "../../utils/categories";
import { fetchProducts } from "../../utils/checkout";
import { buildTotal } from "../../utils/builder";
import { toBuildRecord, validateBuildName } from "../../utils/savedBuilds";
import { parseParts, requireString } from "../input";
import { ToolError } from "../errors";
import { orderView, summarizeProduct } from "../views";
import { PARTS_SCHEMA } from "./builder";
import { READ_ONLY, WRITES, loadParts } from "./shared";

/** Most orders `list_my_orders` returns. */
const MAX_ORDERS = 20;

/** Tool: save a build to the client's account. */
export const saveBuild = {
  name: "save_build",
  title: "Salvar montagem",
  description:
    "Save a PC build to the logged-in client's account, like the Save button of the Builder page. At least " +
    "one part is required; the build does not have to be complete or compatible.",
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "Name of the build, as shown in the account page" },
      parts: PARTS_SCHEMA,
    },
    required: ["name", "parts"],
  },
  annotations: WRITES,
  /**
   * @param {{ name?: string, parts?: object }} input Tool input.
   * @returns {Promise<object>} The saved build.
   */
  async execute(input, ctx) {
    const name = requireString(input.name, "name");
    const nameError = validateBuildName(name);
    if (nameError) throw new ToolError(nameError);

    const products = await loadParts(parseParts(input.parts));
    if (Object.keys(products).length === 0) throw new ToolError("Escolha pelo menos uma peça para salvar a montagem.");

    const saved = await createBuild(toBuildRecord({ userId: ctx.user.id, name, parts: products }));
    return { id: String(saved.id), name: saved.name, total: saved.total, savedAt: saved.createdAt ?? null };
  },
};

/** Tool: list the client's saved builds. */
export const listSavedBuilds = {
  name: "list_saved_builds",
  title: "Montagens salvas",
  description:
    "List the builds the logged-in client saved, newest first, with the parts of each and their price today " +
    "(products can change price or leave the catalog after a build is saved).",
  inputSchema: { type: "object", properties: {} },
  annotations: READ_ONLY,
  /** @returns {Promise<{ builds: object[] }>} */
  async execute(_input, ctx) {
    const builds = await listBuildsByUser(ctx.user.id);
    const ids = builds.flatMap((build) => Object.values(build.parts ?? {}));
    const byId = await fetchProducts(ids);
    return {
      builds: builds.map((build) => {
        const parts = Object.fromEntries(
          BUILDER_CATEGORIES.filter((slot) => build.parts?.[slot]).map((slot) => [
            slot,
            byId[String(build.parts[slot])] ?? null,
          ]),
        );
        return {
          id: String(build.id),
          name: build.name,
          savedAt: build.createdAt ?? null,
          totalWhenSaved: build.total ?? null,
          totalToday: buildTotal(Object.fromEntries(Object.entries(parts).filter(([, product]) => product))),
          parts: Object.entries(parts).map(([slot, product]) => ({
            slot,
            slotLabel: categoryLabel(slot),
            productId: String(build.parts[slot]),
            product: product ? summarizeProduct(product) : null,
          })),
        };
      }),
    };
  },
};

/** Tool: the client's order history. */
export const listMyOrders = {
  name: "list_my_orders",
  title: "Meus pedidos",
  description: `List the logged-in client's orders, newest first (up to ${MAX_ORDERS}), with items, total and status.`,
  inputSchema: { type: "object", properties: {} },
  annotations: READ_ONLY,
  /** @returns {Promise<{ orders: object[] }>} */
  async execute(_input, ctx) {
    const orders = await listOrdersByUser(ctx.user.id);
    return { orders: orders.slice(0, MAX_ORDERS).map(orderView) };
  },
};

/** Tool: one order of the client. */
export const getMyOrder = {
  name: "get_order",
  title: "Detalhes do pedido",
  description: "Get one of the logged-in client's orders by id.",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string", description: "Order id" } },
    required: ["id"],
  },
  annotations: READ_ONLY,
  /**
   * @param {{ id?: string }} input Tool input.
   * @returns {Promise<object>} Order view.
   */
  async execute(input, ctx) {
    const id = requireString(input.id, "id");
    let order;
    try {
      order = await getOrder(id);
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    // Another customer's order looks exactly like a missing one
    if (!order || !sameId(order.userId, ctx.user.id)) throw new ToolError(`Pedido "${id}" não encontrado.`);
    return orderView(order);
  },
};

export const accountTools = [saveBuild, listSavedBuilds, listMyOrders, getMyOrder];
