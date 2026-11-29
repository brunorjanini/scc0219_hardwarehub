/**
 * @file Catalog tools: search, product details, categories and brands.
 * They use the same filters and rules as the store pages.
 */
import { listProducts } from "../../api/products";
import { CATEGORIES } from "../../utils/categories";
import { SORT_OPTIONS, catalogPath } from "../../utils/catalogQuery";
import { specFieldLabel, specFields } from "../../utils/productForm";
import { optionalBoolean, optionalEnum, optionalNumber, optionalString, requireString } from "../input";
import { ToolError } from "../errors";
import { describeProduct, summarizeProduct } from "../views";
import { searchVisibly } from "./flows";
import { READ_ONLY, fetchProduct, readPage } from "./shared";

/** Largest page an agent may ask for. */
export const MAX_PER_PAGE = 50;

const CATEGORY_SLUGS = CATEGORIES.map((category) => category.slug);
const SORTS = SORT_OPTIONS.map((option) => option.value);

/** Tool: search the catalog and show the results in the store. */
export const searchProducts = {
  name: "search_products",
  title: "Buscar produtos",
  description:
    "Search the HardwareHub catalog (PC parts, peripherals and services) with the same filters as the store. " +
    "Prices are in BRL. Results are paginated; use get_product for full details. For clients and visitors the " +
    "store catalog page is opened with the same filters so the user sees the results (showInStore).",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: 'Part of the product name, for example "ryzen"' },
      category: { type: "string", enum: CATEGORY_SLUGS, description: "Category (list_categories shows all)" },
      brand: { type: "string", description: 'Exact brand, for example "AMD" (list_brands shows them)' },
      minPrice: { type: "number", description: "Minimum price in BRL" },
      maxPrice: { type: "number", description: "Maximum price in BRL" },
      inStock: { type: "boolean", description: "Only available items (services always count as available)" },
      onSale: { type: "boolean", description: "Only items with an old price (offers)" },
      sort: { type: "string", enum: SORTS, description: "Order: -sold (best sellers, default), price, -price or name" },
      page: { type: "integer", minimum: 1, description: "Page number, from 1" },
      perPage: { type: "integer", minimum: 1, maximum: MAX_PER_PAGE, description: "Items per page (default 10)" },
      showInStore: {
        type: "boolean",
        description: "Open the catalog page with these filters (default true, never for admins)",
      },
    },
  },
  annotations: { readOnlyHint: false, consequentialHint: false },
  /**
   * @param {object} input Tool input.
   * @returns {Promise<object>} Page of product summaries.
   */
  async execute(input, ctx) {
    const requestedSort = optionalEnum(input.sort, "sort", SORTS);
    const filters = {
      search: optionalString(input.query, "query"),
      category: optionalEnum(input.category, "category", CATEGORY_SLUGS),
      brand: optionalString(input.brand, "brand"),
      minPrice: optionalNumber(input.minPrice, "minPrice", { min: 0 }),
      maxPrice: optionalNumber(input.maxPrice, "maxPrice", { min: 0 }),
      inStock: optionalBoolean(input.inStock, "inStock"),
      onSale: optionalBoolean(input.onSale, "onSale"),
      sort: requestedSort ?? "-sold",
    };
    if (filters.minPrice !== undefined && filters.maxPrice !== undefined && filters.minPrice > filters.maxPrice) {
      throw new ToolError("minPrice não pode ser maior que maxPrice.");
    }
    const page = optionalNumber(input.page, "page", { min: 1, integer: true }) ?? 1;
    const perPage = optionalNumber(input.perPage, "perPage", { min: 1, max: MAX_PER_PAGE, integer: true }) ?? 10;

    const result = readPage(await listProducts({ ...filters, page, perPage }));

    // Show the same search on screen (the catalog reads its filters from the URL)
    const show = optionalBoolean(input.showInStore, "showInStore") ?? true;
    if (show && ctx.role !== "admin") {
      // Visible mode fills the filter form; otherwise (or when the form cannot
      // express the search) the catalog opens through its URL
      const filled = ctx.ui.visible && (await ctx.ui.run(() => searchVisibly(ctx, filters, requestedSort)));
      if (!filled) {
        await ctx.navigate(
          catalogPath({
            q: filters.search,
            category: filters.category,
            brand: filters.brand,
            minPrice: filters.minPrice,
            maxPrice: filters.maxPrice,
            inStock: filters.inStock,
            sort: filters.sort,
          }),
        );
      }
    }

    return {
      page,
      perPage,
      total: result.items,
      pages: result.pages,
      products: result.data.map(summarizeProduct),
    };
  },
};

/** Tool: full details of one product. */
export const getProduct = {
  name: "get_product",
  title: "Detalhes do produto",
  description: "Get the full details of a product: description, stock, sales and labeled technical specs.",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string", description: "Product id" } },
    required: ["id"],
  },
  annotations: READ_ONLY,
  /** @returns {Promise<object>} Full product view. */
  async execute(input) {
    return describeProduct(await fetchProduct(requireString(input.id, "id")));
  },
};

/**
 * Categories with the spec fields each one uses.
 * @returns {object[]}
 */
export function categoryList() {
  return CATEGORIES.map((category) => ({
    slug: category.slug,
    label: category.label,
    builderSlot: Boolean(category.builder),
    specFields: specFields(category.slug).map((field) => ({
      key: field.key,
      label: specFieldLabel(field),
      required: Boolean(field.required),
      choices: field.choices ?? null,
    })),
  }));
}

/** Tool: store categories. */
export const listCategories = {
  name: "list_categories",
  title: "Categorias",
  description:
    "List the store categories, which of them are PC Builder slots, and the technical spec fields each category uses.",
  inputSchema: { type: "object", properties: {} },
  annotations: READ_ONLY,
  /** @returns {{ categories: object[] }} */
  execute() {
    return { categories: categoryList() };
  },
};

/** Tool: brands sold in the store. */
export const listBrands = {
  name: "list_brands",
  title: "Marcas",
  description:
    "List the brands sold in the store, optionally only those of one category, with how many items each has.",
  inputSchema: {
    type: "object",
    properties: { category: { type: "string", enum: CATEGORY_SLUGS, description: "Only brands of this category" } },
  },
  annotations: READ_ONLY,
  /**
   * @param {{ category?: string }} input Tool input.
   * @returns {Promise<{ brands: Array<{ brand: string, count: number }> }>}
   */
  async execute(input) {
    const category = optionalEnum(input.category, "category", CATEGORY_SLUGS);
    const products = readPage(await listProducts({ category })).data;
    const counts = new Map();
    for (const product of products) {
      if (!product.brand) continue;
      counts.set(product.brand, (counts.get(product.brand) ?? 0) + 1);
    }
    const brands = [...counts]
      .map(([brand, count]) => ({ brand, count }))
      .sort((a, b) => a.brand.localeCompare(b.brand, "pt-BR"));
    return { brands };
  },
};

export const catalogTools = [searchProducts, getProduct, listCategories, listBrands];
