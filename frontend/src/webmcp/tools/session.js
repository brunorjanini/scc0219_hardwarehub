/**
 * @file Session and navigation tools: who is logged in, and moving the
 * visible page so the user sees what the agent is talking about.
 */
import { optionalString, requireEnum } from "../input";
import { ToolError } from "../errors";
import { openPathVisibly } from "./flows";
import { READ_ONLY, WRITES, fetchProduct } from "./shared";

/**
 * Pages an agent may open, by role. Guests are sent to login by the store
 * itself when they open a client-only page, so those are left out for them.
 */
const PAGES_BY_ROLE = {
  guest: ["home", "catalog", "product", "builder", "login", "signup"],
  user: ["home", "catalog", "product", "builder", "cart", "checkout", "account"],
  admin: ["admin_dashboard", "admin_products", "admin_new_product", "admin_clients", "admin_admins"],
};

/** Route of every page name. `product` needs an id, see `pathFor`. */
const PATHS = {
  home: "/",
  catalog: "/catalog",
  builder: "/monte-seu-pc",
  login: "/login",
  signup: "/signup",
  cart: "/cart",
  checkout: "/checkout",
  account: "/account",
  admin_dashboard: "/admin",
  admin_products: "/admin/products",
  admin_new_product: "/admin/products/new",
  admin_clients: "/admin/clients",
  admin_admins: "/admin/admins",
};

/**
 * Route of a page name.
 * @param {string} page Page name from PAGES_BY_ROLE.
 * @param {string | undefined} productId Needed for the `product` page.
 * @returns {string}
 */
function pathFor(page, productId) {
  if (page === "product") return `/product/${encodeURIComponent(productId)}`;
  return PATHS[page];
}

/** Tool: who is using the store and where. */
export const getSession = {
  name: "get_session",
  title: "Sessão atual",
  description:
    "Tell who is using the store right now (guest, client or administrator), which page is open and, " +
    "for clients, how many units are in the cart. Call it first to know what the user can do.",
  inputSchema: { type: "object", properties: {} },
  annotations: READ_ONLY,
  /** @returns {object} Session summary. */
  execute(_input, ctx) {
    const { user, role, cart } = ctx;
    return {
      loggedIn: Boolean(user),
      role,
      user: user ? { id: user.id, type: user.type, name: user.name } : null,
      currentPath: ctx.currentPath(),
      cart: role === "user" ? { units: cart.count, status: cart.status } : null,
    };
  },
};

/**
 * Builds the `open_page` tool for a role, so its page list only contains
 * pages that role can reach.
 * @param {"guest" | "user" | "admin"} role Role of the current session.
 * @returns {object} Tool definition.
 */
export function openPageTool(role) {
  const pages = PAGES_BY_ROLE[role];
  return {
    name: "open_page",
    title: "Abrir página",
    description:
      "Open a page of the store in the browser so the user can see it. Use `product` with `productId` for a " +
      "product page. Opening `checkout` only shows the payment page: the user reviews the order and pays " +
      "themselves, an agent never pays.",
    inputSchema: {
      type: "object",
      properties: {
        page: { type: "string", enum: pages, description: "Page to open" },
        productId: { type: "string", description: "Product id, required when page is `product`" },
      },
      required: ["page"],
    },
    annotations: WRITES,
    /**
     * @param {{ page?: string, productId?: string }} input Tool input.
     * @returns {Promise<{ opened: string, path: string }>}
     */
    async execute(input, ctx) {
      const page = requireEnum(input.page, "page", pages);
      let productId;
      if (page === "product") {
        productId = optionalString(input.productId, "productId");
        if (!productId) throw new ToolError('Informe "productId" para abrir a página de um produto.');
        await fetchProduct(productId);
      }
      if (page === "checkout" && ctx.cart.items.length === 0) {
        throw new ToolError("O carrinho está vazio: adicione produtos antes de abrir o pagamento.");
      }
      const path = pathFor(page, productId);
      // Visible mode clicks the link in the header when the page has one
      if (ctx.ui.visible) await ctx.ui.run(() => openPathVisibly(ctx, path));
      else await ctx.navigate(path);
      return { opened: page, path };
    },
  };
}
