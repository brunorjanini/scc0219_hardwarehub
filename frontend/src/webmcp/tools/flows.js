/**
 * @file Visible flows: the same actions the tools perform, but done through
 * the real buttons and fields of the page, one step at a time, while the
 * assistant's cursor shows what is happening (see ui/driver.js).
 *
 * Contract of every flow:
 *  - it only runs in visible mode, inside `ctx.ui.run(...)` (one flow at a time);
 *  - it resolves `true` when the page did the job, and `false` when a button
 *    or field was not found, so the tool can do it directly instead;
 *  - once it has clicked the final button it never returns `false`: it either
 *    confirms the result or throws, so an action is never done twice.
 */
import { getProduct } from "../../api/products";
import { catalogPath } from "../../utils/catalogQuery";
import { quantityOf } from "../../utils/cart";
import { BUILDER_CATEGORIES, categoryLabel } from "../../utils/categories";
import { ToolError } from "../errors";

/** Where the page content lives, so header and footer links are not matched. */
const mainArea = () => document.querySelector("main") ?? document;

/** Escapes text to use it inside a RegExp. */
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Path of the current page, without the query string. */
const pathnameOf = (ctx) => ctx.currentPath().split("?")[0];

/**
 * Goes to a page by clicking its link in the header when there is one,
 * otherwise by navigating.
 * @param {object} ctx Tool context.
 * @param {string} path Route to open (no query string).
 * @returns {Promise<void>}
 */
export async function openPathVisibly(ctx, path) {
  const { ui } = ctx;
  if (pathnameOf(ctx) === path) return;
  const link = document.querySelector(`header a[href="${path}"]`);
  if (link) await ui.click(link);
  else await ctx.navigate(path);
  await ui.waitFor(() => pathnameOf(ctx) === path);
}

/**
 * Opens a product page and adds it to the cart with the quantity field and
 * the "Adicionar ao carrinho" button.
 * @param {object} ctx Tool context.
 * @param {{ product: object, quantity: number }} entry Product and units.
 * @returns {Promise<boolean>} False when the page has no such button.
 * @throws {ToolError} When the page did not confirm the addition.
 */
export async function addToCartVisibly(ctx, { product, quantity }) {
  const { ui } = ctx;
  ui.say(`Abrindo ${product.name}…`);
  await ctx.navigate(`/product/${encodeURIComponent(product.id)}`);
  const button = await ui.waitFor(() => ui.find(`Adicionar ${product.name} ao carrinho`, mainArea()));
  if (!button) return false;

  if (quantity > 1) {
    const input = ui.find("Quantidade", mainArea());
    if (!input) return false;
    ui.say(`Escolhendo a quantidade: ${quantity}`);
    await ui.type(input, String(quantity));
  }

  const before = quantityOf(ctx.latest().cart.items, product.id);
  ui.say(`Adicionando ${product.name} ao carrinho`);
  if (!(await ui.click(button))) return false;

  const confirmed = await ui.waitFor(() => quantityOf(ctx.latest().cart.items, product.id) >= before + quantity);
  if (!confirmed) throw new ToolError(`O site não confirmou a adição de "${product.name}" ao carrinho.`);
  return true;
}

/**
 * Changes a cart line on the cart page: types the quantity, or presses
 * "Remover" when the quantity is 0.
 * @param {object} ctx Tool context.
 * @param {object} product Product of the line.
 * @param {number} quantity New quantity (0 removes the line).
 * @returns {Promise<boolean>} False when the line or its controls are not on the page.
 * @throws {ToolError} When the page did not confirm the change.
 */
export async function setCartQuantityVisibly(ctx, product, quantity) {
  const { ui } = ctx;
  await openPathVisibly(ctx, "/cart");

  if (quantity === 0) {
    const remove = await ui.waitFor(() => ui.find(`Remover ${product.name} do carrinho`, mainArea()));
    if (!remove) return false;
    ui.say(`Removendo ${product.name}`);
    if (!(await ui.click(remove))) return false;
  } else {
    const input = await ui.waitFor(() => ui.find(`Quantidade de ${product.name}`, mainArea()));
    if (!input) return false;
    ui.say(`Alterando a quantidade de ${product.name} para ${quantity}`);
    await ui.type(input, String(quantity));
  }

  const confirmed = await ui.waitFor(() => quantityOf(ctx.latest().cart.items, product.id) === quantity);
  if (!confirmed) throw new ToolError(`O site não confirmou a alteração de "${product.name}".`);
  return true;
}

/**
 * Empties the cart with the page's own "Esvaziar carrinho" button and its
 * confirmation (the user already approved it in the assistant's dialog).
 * @param {object} ctx Tool context.
 * @returns {Promise<boolean>} False when the buttons are not on the page.
 * @throws {ToolError} When the cart did not end up empty.
 */
export async function clearCartVisibly(ctx) {
  const { ui } = ctx;
  await openPathVisibly(ctx, "/cart");
  const clear = await ui.waitFor(() => ui.find("Esvaziar carrinho", mainArea()));
  if (!clear) return false;
  ui.say("Esvaziando o carrinho");
  if (!(await ui.click(clear))) return false;

  const confirm = await ui.waitFor(() => ui.find("Sim, esvaziar", mainArea()));
  if (!confirm) return false;
  await ui.click(confirm);

  const empty = await ui.waitFor(() => ctx.latest().cart.items.length === 0);
  if (!empty) throw new ToolError("O site não confirmou que o carrinho foi esvaziado.");
  return true;
}

/**
 * Fills the PC Builder slot by slot: opens each slot's options and presses
 * "Escolher" on the part; slots that should be empty are cleared.
 * @param {object} ctx Tool context.
 * @param {Record<string, object>} products Product per slot.
 * @returns {Promise<boolean>} False when a slot or option is not on the page.
 */
export async function chooseBuildVisibly(ctx, products) {
  const { ui } = ctx;
  await openPathVisibly(ctx, "/monte-seu-pc");
  const ready = await ui.waitFor(() => ui.find(/^(Escolher|Trocar) /, mainArea()));
  if (!ready) return false;

  for (const slot of BUILDER_CATEGORIES) {
    const label = categoryLabel(slot);
    const product = products[slot];

    if (!product) {
      const remove = ui.find(`Remover ${label}`, mainArea());
      if (remove) {
        ui.say(`Removendo ${label}`);
        await ui.click(remove);
      }
      continue;
    }

    const toggle = ui.find(new RegExp(`^(Escolher|Trocar) ${escapeRegex(label)}$`), mainArea());
    if (!toggle) return false;
    ui.say(`Escolhendo ${label}: ${product.name}`);
    if (toggle.getAttribute("aria-expanded") !== "true") await ui.click(toggle);

    // An already chosen part is shown as "(escolhido)" and has nothing to click
    if (ui.find(`${product.name} (escolhido)`, mainArea())) continue;
    const option = await ui.waitFor(() => ui.find(`Escolher ${product.name}`, mainArea()));
    if (!option) return false;
    await ui.click(option);
    // The Builder closes the options once a part is chosen, so the button goes away
    if (!(await ui.waitFor(() => !ui.find(`Escolher ${product.name}`, mainArea())))) return false;
  }

  // Check the result slot by slot: filled slots offer "Trocar", empty ones "Escolher"
  return BUILDER_CATEGORIES.every((slot) => {
    const label = escapeRegex(categoryLabel(slot));
    return Boolean(ui.find(new RegExp(`^${products[slot] ? "Trocar" : "Escolher"} ${label}$`), mainArea()));
  });
}

/**
 * Presses "Adicionar configuração ao carrinho" on the Builder page, ticking
 * or unticking the assembly service first.
 * @param {object} ctx Tool context.
 * @param {Record<string, object>} products Product per slot (already shown in the Builder).
 * @param {boolean} withAssembly Whether to include the assembly service.
 * @returns {Promise<boolean>} False when the button (or the assembly checkbox) is missing.
 * @throws {ToolError} When the cart does not contain the parts afterwards.
 */
export async function addBuildToCartVisibly(ctx, products, withAssembly) {
  const { ui } = ctx;
  const checkbox = document.getElementById("builder-assembly");
  if (withAssembly && !checkbox) return false;
  if (checkbox && !(await ui.toggle(checkbox, withAssembly))) return false;

  const add = ui.find("Adicionar configuração ao carrinho", mainArea());
  if (!add) return false;
  ui.say("Adicionando a configuração ao carrinho");
  if (!(await ui.click(add))) return false;

  const ids = Object.values(products).map((product) => product.id);
  const confirmed = await ui.waitFor(() => ids.every((id) => quantityOf(ctx.latest().cart.items, id) >= 1));
  if (!confirmed) throw new ToolError("O site não confirmou a adição da configuração ao carrinho.");
  return true;
}

/**
 * Sets a product's stock in the admin list: finds the product, types the
 * number in its stock field and presses "Salvar estoque".
 * @param {object} ctx Tool context.
 * @param {object} product Product to change.
 * @param {number} stock New stock.
 * @returns {Promise<boolean>} True once the server holds the new stock; false
 * when the field or button is missing or the save was not confirmed (the
 * tool then saves it directly, which is harmless to repeat).
 */
export async function updateStockVisibly(ctx, product, stock) {
  const { ui } = ctx;
  ui.say(`Procurando ${product.name} no painel`);
  await ctx.navigate(`/admin/products?q=${encodeURIComponent(product.name)}`);
  const input = await ui.waitFor(() => ui.find(`Estoque de ${product.name}`, mainArea()));
  if (!input) return false;

  ui.say(`Alterando o estoque para ${stock}`);
  await ui.type(input, String(stock));
  const save = ui.find(`Salvar estoque de ${product.name}`, mainArea());
  if (!save || !(await ui.click(save))) return false;

  return Boolean(await ui.waitFor(async () => (await getProduct(product.id)).stock === stock));
}

/**
 * Searches the catalog by filling the filter form and pressing "Aplicar filtros".
 * @param {object} ctx Tool context.
 * @param {object} filters Filters of search_products.
 * @param {string} [sort] Order to pick after the filters are applied.
 * @returns {Promise<boolean>} False when the form cannot express the search
 * (for example offers only), so the tool opens the catalog by URL instead.
 */
export async function searchVisibly(ctx, filters, sort) {
  const { ui } = ctx;
  if (filters.onSale) return false;

  ui.say("Abrindo o catálogo");
  await ctx.navigate(catalogPath({}));
  const query = await ui.waitFor(() => document.getElementById("filter-q"));
  if (!query) return false;

  const field = (id) => document.getElementById(id);
  ui.say("Preenchendo os filtros");
  if (filters.search) await ui.type(query, filters.search);
  if (filters.category && !(await ui.choose(field("filter-category"), filters.category))) return false;
  if (filters.brand) {
    const brands = field("filter-brand");
    const hasBrand = await ui.waitFor(() => brands && [...brands.options].some((o) => o.value === filters.brand));
    if (!hasBrand || !(await ui.choose(brands, filters.brand))) return false;
  }
  if (filters.minPrice !== undefined) await ui.type(field("filter-min"), String(filters.minPrice));
  if (filters.maxPrice !== undefined) await ui.type(field("filter-max"), String(filters.maxPrice));
  if (filters.inStock) await ui.toggle(field("filter-stock"), true);

  const apply = ui.find("Aplicar filtros", mainArea());
  if (!apply) return false;
  ui.say("Aplicando os filtros");
  await ui.click(apply);

  // The form is remounted once the page has re-rendered with the new filters. Picking
  // the order before that would use stale filters and drop them from the URL
  const filtered = filters.search || filters.category || filters.brand || filters.inStock;
  if (filtered || filters.minPrice !== undefined || filters.maxPrice !== undefined) {
    await ui.waitFor(() => document.getElementById("filter-q") !== query);
  }

  if (sort) {
    const order = await ui.waitFor(() => field("catalog-sort"));
    if (order) await ui.choose(order, sort);
  }
  return true;
}
