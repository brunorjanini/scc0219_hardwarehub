/**
 * @file PC Builder tools. They run the store's own rule engine
 * (`analyzeCompatibility` and `rankOptions`), so an agent and the Builder
 * page always agree on what is compatible.
 */
import { listProducts } from "../../api/products";
import { BUILDER_CATEGORIES, categoryLabel } from "../../utils/categories";
import { analyzeCompatibility } from "../../utils/compatibility";
import { rankOptions, statusMessage } from "../../utils/builder";
import { stockStatus } from "../../utils/stock";
import { optionalBoolean, optionalNumber, optionalString, parseParts, requireEnum } from "../input";
import { summarizeProduct } from "../views";
import { chooseBuildVisibly } from "./flows";
import { READ_ONLY, WRITES, loadParts, readPage } from "./shared";

/** Most options `suggest_parts` returns at once. */
export const MAX_SUGGESTIONS = 10;

/** JSON Schema of a build: a product id per PC Builder slot, all optional. */
export const PARTS_SCHEMA = {
  type: "object",
  description: `Product id chosen for each slot (${BUILDER_CATEGORIES.join(", ")}); every slot is optional`,
  properties: Object.fromEntries(BUILDER_CATEGORIES.map((slot) => [slot, { type: "string" }])),
  additionalProperties: false,
};

/** Rounds a price sum to cents. */
const roundCents = (value) => Math.round(value * 100) / 100;

/**
 * Full compatibility report of a build.
 * @param {Record<string, object>} products Product per filled slot.
 * @returns {object} Status, issues, power estimate, missing and unavailable slots, total.
 */
export function buildReport(products) {
  const result = analyzeCompatibility(products);
  const message = statusMessage(result);
  const chosen = BUILDER_CATEGORIES.filter((slot) => products[slot]);
  return {
    status: result.status,
    title: message.title,
    detail: message.detail,
    issues: result.issues.map(({ id, level, parts, message: text }) => ({ id, level, slots: parts, message: text })),
    estimatedWatts: result.estimatedWatts,
    recommendedWatts: result.recommendedWatts,
    selectedCount: result.selectedCount,
    totalSlots: result.totalSlots,
    missingSlots: BUILDER_CATEGORIES.filter((slot) => !products[slot]),
    unavailableSlots: chosen.filter((slot) => !stockStatus(products[slot]).available),
    total: roundCents(chosen.reduce((sum, slot) => sum + (Number(products[slot].price) || 0), 0)),
    parts: chosen.map((slot) => ({ slot, slotLabel: categoryLabel(slot), product: summarizeProduct(products[slot]) })),
  };
}

/** Tool: check a build with the store's compatibility rules. */
export const checkBuild = {
  name: "check_build",
  title: "Verificar montagem",
  description:
    "Check a PC build with the store's compatibility rules (CPU/motherboard socket, memory type, form factor, " +
    "GPU length, PSU power and headroom). Returns the overall status, every issue, estimated power draw, " +
    "recommended PSU, total price and parts that are out of stock. Errors block adding the build to the cart; " +
    "warnings do not.",
  inputSchema: { type: "object", properties: { parts: PARTS_SCHEMA }, required: ["parts"] },
  annotations: READ_ONLY,
  /**
   * @param {{ parts?: object }} input Tool input.
   * @returns {Promise<object>} Build report.
   */
  async execute(input) {
    return buildReport(await loadParts(parseParts(input.parts)));
  },
};

/** Tool: suggest products for one slot. */
export const suggestParts = {
  name: "suggest_parts",
  title: "Sugerir peças",
  description:
    "Suggest products for one PC Builder slot, ranked like the store's Builder: compatible with the parts " +
    "already chosen first, then available, then cheapest. Each option says why it is incompatible, if it is.",
  inputSchema: {
    type: "object",
    properties: {
      slot: { type: "string", enum: BUILDER_CATEGORIES, description: "Slot to fill" },
      parts: PARTS_SCHEMA,
      maxPrice: { type: "number", description: "Maximum price of the part, in BRL" },
      includeUnavailable: { type: "boolean", description: "Include out-of-stock parts (default false)" },
      limit: { type: "integer", minimum: 1, maximum: MAX_SUGGESTIONS, description: "How many options (default 5)" },
    },
    required: ["slot"],
  },
  annotations: READ_ONLY,
  /**
   * @param {object} input Tool input.
   * @returns {Promise<object>} Ranked options for the slot.
   */
  async execute(input) {
    const slot = requireEnum(input.slot, "slot", BUILDER_CATEGORIES);
    const maxPrice = optionalNumber(input.maxPrice, "maxPrice", { min: 0 });
    const includeUnavailable = optionalBoolean(input.includeUnavailable, "includeUnavailable") ?? false;
    const limit = optionalNumber(input.limit, "limit", { min: 1, max: MAX_SUGGESTIONS, integer: true }) ?? 5;

    // The slot being filled is replaced by each candidate, so it is not loaded
    const others = parseParts(input.parts);
    delete others[slot];
    const [current, listing] = await Promise.all([
      loadParts(others),
      listProducts({ category: slot, maxPrice, sort: "price" }),
    ]);
    const products = readPage(listing).data;
    const all = rankOptions(products, current, slot);
    const ranked = all.filter((option) => includeUnavailable || option.available);
    return {
      slot,
      slotLabel: categoryLabel(slot),
      candidates: products.length,
      compatibleOutOfStock: includeUnavailable
        ? 0
        : all.filter((option) => !option.available && option.check.level !== "error").length,
      options: ranked.slice(0, limit).map((option) => ({
        compatibility: option.check.level,
        messages: option.check.messages,
        product: summarizeProduct(option.product),
      })),
    };
  },
};

/** Tool: show a build on the PC Builder page. */
export const openBuildInBuilder = {
  name: "open_build_in_builder",
  title: "Abrir no Montador",
  description:
    "Show a build on the PC Builder page, replacing the build in progress, so the user sees the parts and the " +
    "compatibility check. The user can keep editing it there. Returns the same report as check_build.",
  inputSchema: {
    type: "object",
    properties: {
      parts: PARTS_SCHEMA,
      name: { type: "string", description: "Name shown in the page banner (optional)" },
    },
    required: ["parts"],
  },
  annotations: WRITES,
  /**
   * @param {{ parts?: object, name?: string }} input Tool input.
   * @returns {Promise<object>} Build report.
   */
  async execute(input, ctx) {
    const parts = parseParts(input.parts);
    const products = await loadParts(parts);
    const report = buildReport(products);

    // Visible mode: choose each part with the Builder's own buttons
    if (ctx.ui.visible && (await ctx.ui.run(() => chooseBuildVisibly(ctx, products)))) return report;

    // The Builder page applies `openBuild` from the navigation state, also when already open
    await ctx.navigate("/monte-seu-pc", {
      state: { openBuild: { name: optionalString(input.name, "name") ?? "Montagem sugerida pelo assistente", parts } },
    });
    return report;
  },
};

export const builderReadTools = [checkBuild, suggestParts];
export const builderShopperTools = [openBuildInBuilder];
