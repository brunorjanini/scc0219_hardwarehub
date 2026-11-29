/**
 * @file Administrator tools: sales dashboard, stock and product management,
 * and the user list. They are only registered for a logged-in administrator
 * and reuse the validation of the admin product form, so an agent cannot save
 * anything the admin page would reject.
 */
import { createProduct, deleteProduct, listProducts, updateProduct } from "../../api/products";
import { listOrders } from "../../api/orders";
import { listUsers } from "../../api/users";
import { CATEGORIES, categoryLabel } from "../../utils/categories";
import { dashboardStats } from "../../utils/dashboardStats";
import { notifyDataChanged } from "../../utils/dataChanged";
import {
  isServiceCategory,
  specFieldLabel,
  specFields,
  toFormValues,
  toProductRecord,
  validateProduct,
} from "../../utils/productForm";
import { LOW_STOCK_THRESHOLD } from "../../utils/stock";
import { optionalEnum, optionalNumber, optionalString, requireEnum, requireNumber, requireString } from "../input";
import { ToolError } from "../errors";
import { describeProduct, summarizeProduct, userView } from "../views";
import { updateStockVisibly } from "./flows";
import { CONSEQUENTIAL, READ_ONLY, WRITES, fetchProduct, readPage } from "./shared";

const CATEGORY_SLUGS = CATEGORIES.map((category) => category.slug);

/** Most rows a list tool returns. */
const MAX_ROWS = 50;

/** JSON Schema of the `specs` object: free keys, the category decides which are valid. */
const SPECS_SCHEMA = {
  type: "object",
  description:
    "Technical specs of the category, by key (list_categories shows the keys; text such as socket, numbers " +
    "such as cores or tdp, formFactor as a list). Unknown keys are rejected.",
  additionalProperties: true,
};

/** Product fields shared by create_product and update_product. */
const PRODUCT_PROPERTIES = {
  name: { type: "string" },
  brand: { type: "string" },
  description: { type: "string" },
  photo: { type: "string", description: "Path like /products/photo.jpg or an http(s) URL; empty uses a placeholder" },
  price: { type: "number", description: "Price in BRL, greater than zero" },
  stock: { type: "integer", minimum: 0, description: "Units in stock (services have no stock)" },
  specs: SPECS_SCHEMA,
};

/**
 * Converts the specs an agent sent into the text/array/boolean values the
 * admin form works with, rejecting keys the category does not use.
 * @param {string} category Category slug.
 * @param {unknown} specs Raw `specs` input.
 * @returns {Record<string, unknown>} Specs in form format.
 * @throws {ToolError} When a key does not belong to the category.
 */
function parseSpecs(category, specs) {
  if (specs === undefined || specs === null) return {};
  if (typeof specs !== "object" || Array.isArray(specs)) throw new ToolError('"specs" deve ser um objeto.');

  const fields = specFields(category);
  const result = {};
  for (const [key, value] of Object.entries(specs)) {
    const field = fields.find((candidate) => candidate.key === key);
    if (!field) {
      const valid = fields.map((f) => `${f.key} (${specFieldLabel(f)})`).join(", ") || "nenhuma";
      throw new ToolError(`"${key}" não é uma especificação de ${categoryLabel(category)}. Campos válidos: ${valid}.`);
    }
    if (field.kind === "multi") result[key] = Array.isArray(value) ? value.map(String) : [String(value)];
    else if (field.kind === "boolean") result[key] = Boolean(value);
    else result[key] = value === null || value === undefined ? "" : String(value);
  }
  return result;
}

/**
 * Applies the fields an agent sent on top of form values.
 * @param {ReturnType<typeof toFormValues>} values Current form values.
 * @param {object} input Tool input (only sent fields change).
 * @returns {ReturnType<typeof toFormValues>} New form values.
 */
function applyChanges(values, input) {
  const next = { ...values, specs: { ...values.specs } };
  for (const key of ["name", "brand", "description", "photo"]) {
    if (input[key] !== undefined) next[key] = String(input[key] ?? "").trim();
  }
  if (input.category !== undefined) next.category = input.category;
  if (input.price !== undefined) next.price = String(input.price);
  if (input.oldPrice !== undefined) next.oldPrice = input.oldPrice === null ? "" : String(input.oldPrice);
  if (input.stock !== undefined) next.stock = String(input.stock);
  Object.assign(next.specs, parseSpecs(next.category, input.specs));
  return next;
}

/**
 * Runs the admin form validation and fails with its message.
 * @param {ReturnType<typeof toFormValues>} values Values to validate.
 * @throws {ToolError} With the first problem the form would show.
 */
function assertValid(values) {
  const problem = validateProduct(values);
  if (problem) throw new ToolError(`${problem.message}.`);
}

/** Tool: the sales dashboard. */
export const getDashboardStats = {
  name: "dashboard_stats",
  title: "Painel de vendas",
  description:
    "Sales dashboard numbers: revenue, orders and average ticket for this and the previous month, stock health, " +
    "sales per day for the last days and the most recent orders.",
  inputSchema: { type: "object", properties: {} },
  annotations: { ...READ_ONLY, untrustedContentHint: true },
  /** @returns {Promise<object>} Dashboard figures with dates as ISO text. */
  async execute() {
    const [orders, products, users] = await Promise.all([listOrders(), listProducts(), listUsers()]);
    const stats = dashboardStats({
      orders: readPage(orders).data,
      products: readPage(products).data,
      users: readPage(users).data,
    });
    return JSON.parse(JSON.stringify(stats));
  },
};

/** Tool: products that need restocking. */
export const listLowStock = {
  name: "list_low_stock",
  title: "Estoque baixo",
  description: `List products that are out of stock and products running low (${LOW_STOCK_THRESHOLD} units or fewer), most urgent first.`,
  inputSchema: { type: "object", properties: {} },
  annotations: READ_ONLY,
  /** @returns {Promise<{ outOfStock: object[], low: object[] }>} */
  async execute() {
    const [out, low] = await Promise.all([
      listProducts({ stockLevel: "out", type: "product", sort: "name" }),
      listProducts({ stockLevel: "low", type: "product", sort: "stock" }),
    ]);
    return {
      outOfStock: readPage(out).data.slice(0, MAX_ROWS).map(summarizeProduct),
      low: readPage(low).data.slice(0, MAX_ROWS).map(summarizeProduct),
    };
  },
};

/** Tool: set the stock of a product. */
export const updateStock = {
  name: "update_stock",
  title: "Atualizar estoque",
  description: "Set the units in stock of a product (not a service). Returns the updated product.",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string", description: "Product id" }, stock: { type: "integer", minimum: 0 } },
    required: ["id", "stock"],
  },
  annotations: WRITES,
  /**
   * @param {{ id?: string, stock?: number }} input Tool input.
   * @returns {Promise<object>} The updated product.
   */
  async execute(input, ctx) {
    const id = requireString(input.id, "id");
    const stock = requireNumber(input.stock, "stock", { min: 0, integer: true });
    const product = await fetchProduct(id);
    if (isServiceCategory(product.category)) {
      throw new ToolError(`"${product.name}" é um serviço e não tem estoque.`);
    }
    // Visible mode: type the number and press "Salvar estoque" in the admin list.
    // If the page could not do it, the stock is saved directly (harmless to repeat)
    const savedByPage = ctx.ui.visible && (await ctx.ui.run(() => updateStockVisibly(ctx, product, stock)));
    const updated = savedByPage ? await fetchProduct(id) : await updateProduct(id, { stock });
    notifyDataChanged();
    return summarizeProduct(updated);
  },
};

/** Tool: create a product or service. */
export const createProductTool = {
  name: "create_product",
  title: "Cadastrar produto",
  description:
    "Create a product or service, with the same validation as the admin form (required specs depend on the " +
    "category: list_categories). Services have no stock. Returns the new product.",
  inputSchema: {
    type: "object",
    properties: {
      category: { type: "string", enum: CATEGORY_SLUGS },
      oldPrice: { type: "number", description: "Previous price; when greater than price the item is an offer" },
      ...PRODUCT_PROPERTIES,
    },
    required: ["name", "category", "brand", "description", "price"],
  },
  annotations: WRITES,
  /**
   * @param {object} input Tool input.
   * @returns {Promise<object>} The created product.
   */
  async execute(input) {
    const category = requireEnum(input.category, "category", CATEGORY_SLUGS);
    const values = applyChanges(toFormValues({ category }), {
      ...input,
      category,
      name: requireString(input.name, "name"),
      brand: requireString(input.brand, "brand"),
      description: requireString(input.description, "description"),
      price: requireNumber(input.price, "price", { min: 0 }),
    });
    assertValid(values);
    const created = await createProduct(toProductRecord(values, { isNew: true }));
    notifyDataChanged();
    return describeProduct(created);
  },
};

/** Tool: change fields of a product. */
export const updateProductTool = {
  name: "update_product",
  title: "Editar produto",
  description:
    "Change fields of an existing product; fields not sent stay as they are and `specs` is merged key by key. " +
    "Send oldPrice as null to end an offer. Sales are never changed. Returns the updated product.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", description: "Product id" },
      oldPrice: { type: ["number", "null"], description: "Previous price (offer); null ends the offer" },
      ...PRODUCT_PROPERTIES,
    },
    required: ["id"],
  },
  annotations: WRITES,
  /**
   * @param {object} input Tool input.
   * @returns {Promise<object>} The updated product.
   */
  async execute(input) {
    const id = requireString(input.id, "id");
    const product = await fetchProduct(id);
    if (input.category !== undefined && input.category !== product.category) {
      throw new ToolError("A categoria de um produto existente não pode ser alterada. Cadastre um novo produto.");
    }
    optionalString(input.name, "name");
    optionalNumber(input.price, "price", { min: 0 });
    optionalNumber(input.stock, "stock", { min: 0, integer: true });
    if (input.oldPrice !== null) optionalNumber(input.oldPrice, "oldPrice", { min: 0 });

    const values = applyChanges(toFormValues(product), input);
    assertValid(values);
    const updated = await updateProduct(id, toProductRecord(values));
    notifyDataChanged();
    return describeProduct(updated);
  },
};

/** Tool: delete a product after the admin approves. */
export const deleteProductTool = {
  name: "delete_product",
  title: "Excluir produto",
  description:
    "Delete a product from the catalog. The user is asked to approve it on screen first; if they decline " +
    "nothing changes and deleted is false. Past orders keep their own copy of the product data.",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string", description: "Product id" } },
    required: ["id"],
  },
  annotations: CONSEQUENTIAL,
  /**
   * @param {{ id?: string }} input Tool input.
   * @returns {Promise<{ deleted: boolean, reason?: string, id?: string }>}
   */
  async execute(input, ctx, extra) {
    const id = requireString(input.id, "id");
    const product = await fetchProduct(id);
    const approved = await ctx.approve({
      title: `Excluir "${product.name}"?`,
      lines: [
        "O assistente quer excluir este produto do catálogo. Esta ação não pode ser desfeita.",
        "Pedidos já feitos continuam com os dados do produto.",
      ],
      confirmLabel: "Excluir",
      signal: extra.signal,
    });
    if (!approved) return { deleted: false, reason: "O usuário não autorizou." };

    await deleteProduct(id);
    notifyDataChanged();
    return { deleted: true, id };
  },
};

/** Tool: list store users. */
export const listUsersTool = {
  name: "list_users",
  title: "Usuários",
  description: "List clients and administrators with filters. Passwords are never included. Results are paginated.",
  inputSchema: {
    type: "object",
    properties: {
      type: { type: "string", enum: ["user", "admin"], description: "user = client, admin = administrator" },
      search: { type: "string", description: "Part of the name, e-mail or username" },
      page: { type: "integer", minimum: 1 },
      perPage: { type: "integer", minimum: 1, maximum: MAX_ROWS },
    },
  },
  annotations: { ...READ_ONLY, untrustedContentHint: true },
  /**
   * @param {object} input Tool input.
   * @returns {Promise<object>} Page of users.
   */
  async execute(input) {
    const page = optionalNumber(input.page, "page", { min: 1, integer: true }) ?? 1;
    const perPage = optionalNumber(input.perPage, "perPage", { min: 1, max: MAX_ROWS, integer: true }) ?? 10;
    const result = readPage(
      await listUsers({
        type: optionalEnum(input.type, "type", ["user", "admin"]),
        search: optionalString(input.search, "search"),
        sort: "name",
        page,
        perPage,
      }),
    );
    return { page, perPage, total: result.items, pages: result.pages, users: result.data.map(userView) };
  },
};

export const adminTools = [
  getDashboardStats,
  listLowStock,
  updateStock,
  createProductTool,
  updateProductTool,
  deleteProductTool,
  listUsersTool,
];
