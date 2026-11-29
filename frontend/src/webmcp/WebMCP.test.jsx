// Integration tests: the real app (routes, auth, cart) with <WebMCP /> mounted
// and a fake `document.modelContext`. An "agent" is simulated by calling the
// registered tools, so these tests cover tool -> API -> context -> screen.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import seed from "../seed.json";
import { analyzeCompatibility } from "../utils/compatibility";
import { ADMIN_SESSION, CLIENT_SESSION } from "../test/renderWithRouter";
import { CLIENT, installStore } from "../test/mockStore";
import { installProductStore } from "../test/productStore";
import { installUserStore } from "../test/userStore";
import { installModelContext, renderWithWebMCP, uninstallModelContext } from "../test/webmcp";
import { listBuildsByUser } from "../api/builds";
import { listOrders } from "../api/orders";

vi.mock("../api/products", async (importOriginal) => ({
  ...(await importOriginal()),
  getProduct: vi.fn(),
  listProducts: vi.fn(),
  createProduct: vi.fn(),
  updateProduct: vi.fn(),
  deleteProduct: vi.fn(),
}));
vi.mock("../api/carts", () => ({ getCartByUser: vi.fn(), createCart: vi.fn(), saveCartItems: vi.fn() }));
vi.mock("../api/orders", async (importOriginal) => ({
  ...(await importOriginal()),
  createOrder: vi.fn(),
  getOrder: vi.fn(),
  listOrders: vi.fn(),
  listOrdersByUser: vi.fn(),
}));
vi.mock("../api/builds", () => ({ listBuildsByUser: vi.fn(), createBuild: vi.fn(), deleteBuild: vi.fn() }));
vi.mock("../api/users", async (importOriginal) => ({
  ...(await importOriginal()),
  getUser: vi.fn(),
  listUsers: vi.fn(),
  findUsersByEmail: vi.fn(),
  findUsersByUsername: vi.fn(),
  createUser: vi.fn(),
  updateUser: vi.fn(),
  deleteUser: vi.fn(),
}));

const GUEST_TOOLS = [
  "check_build",
  "get_product",
  "get_session",
  "list_brands",
  "list_categories",
  "open_build_in_builder",
  "open_page",
  "search_products",
  "suggest_parts",
];
const CLIENT_ONLY_TOOLS = [
  "add_build_to_cart",
  "add_to_cart",
  "clear_cart",
  "get_cart",
  "get_order",
  "list_my_orders",
  "list_saved_builds",
  "save_build",
  "update_cart_item",
];
const ADMIN_ONLY_TOOLS = [
  "create_product",
  "dashboard_stats",
  "delete_product",
  "list_low_stock",
  "list_users",
  "update_product",
  "update_stock",
];

const byId = (id) => seed.products.find((p) => p.id === id);
const sorted = (...lists) => lists.flat().sort();

let agent;
let productDb;
let store;

// Waits until the client's cart is loaded from the (fake) server
const cartLoaded = () => waitFor(async () => expect((await agent.call("get_session")).cart.status).toBe("ready"));

// Starts the fake API and the app; `cartItems` null means "client has no cart yet"
function setup({ path = "/", session, cartItems = [], orders = [] } = {}) {
  store = installStore({ products: seed.products, users: [CLIENT], cartItems, orders });
  productDb = installProductStore(seed.products);
  installUserStore(seed.users);
  // Pages reached by navigation also read these
  listBuildsByUser.mockReset().mockResolvedValue([]);
  listOrders.mockReset().mockResolvedValue(orders);
  return renderWithWebMCP({ path, session, client: CLIENT_SESSION, admin: ADMIN_SESSION });
}

beforeEach(() => {
  localStorage.clear();
  agent = installModelContext();
});

afterEach(() => uninstallModelContext());

describe("WebMCP registration", () => {
  it("does nothing, and nothing breaks, in a browser without WebMCP", () => {
    uninstallModelContext();
    setup();
    expect(screen.getAllByRole("link").length).toBeGreaterThan(0);
  });

  it("gives visitors the read-only catalog and Builder tools", () => {
    setup();
    expect(agent.names()).toEqual(sorted(GUEST_TOOLS));
  });

  it("gives clients cart, saved builds and orders as well", () => {
    setup({ session: CLIENT_SESSION });
    expect(agent.names()).toEqual(sorted(GUEST_TOOLS, CLIENT_ONLY_TOOLS));
  });

  it("gives administrators the management tools instead of the shopping ones", () => {
    setup({ session: ADMIN_SESSION });
    expect(agent.names()).toEqual(
      sorted(
        ["get_session", "open_page", "search_products", "get_product", "list_categories", "list_brands"],
        ADMIN_ONLY_TOOLS,
      ),
    );
  });

  it("swaps the tools when the user logs in and out", async () => {
    const user = userEvent.setup();
    setup();
    expect(agent.names()).toEqual(sorted(GUEST_TOOLS));

    await user.click(screen.getByRole("button", { name: "test-login-client" }));
    await waitFor(() => expect(agent.names()).toEqual(sorted(GUEST_TOOLS, CLIENT_ONLY_TOOLS)));

    await user.click(screen.getByRole("button", { name: "test-login-admin" }));
    await waitFor(() => expect(agent.names()).toContain("update_stock"));
    expect(agent.names()).not.toContain("add_to_cart");

    await user.click(screen.getByRole("button", { name: "test-logout" }));
    await waitFor(() => expect(agent.names()).toEqual(sorted(GUEST_TOOLS)));
  });

  it("only lets an agent open the pages its role can reach", () => {
    setup({ session: ADMIN_SESSION });
    const pages = agent.tools.get("open_page").inputSchema.properties.page.enum;
    expect(pages).toContain("admin_products");
    expect(pages).not.toContain("cart");
  });

  it("registers every tool with a name, a description and an input schema", () => {
    setup({ session: CLIENT_SESSION });
    for (const tool of agent.tools.values()) {
      expect(tool.description.length).toBeGreaterThan(20);
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.annotations).toBeDefined();
    }
  });
});

describe("session and navigation", () => {
  it("get_session reports the role, the open page and the cart size", async () => {
    setup({ path: "/catalog", session: CLIENT_SESSION, cartItems: [{ productId: "13", quantity: 2 }] });
    await waitFor(async () => expect((await agent.call("get_session")).cart.units).toBe(2));
    expect(await agent.call("get_session")).toMatchObject({
      loggedIn: true,
      role: "user",
      user: { id: "1", type: "user", name: "Ana Souza" },
      currentPath: "/catalog",
    });
  });

  it("open_page moves the visible page", async () => {
    const { router } = setup({ session: CLIENT_SESSION });
    await act(() => agent.call("open_page", { page: "account" }));
    expect(router.state.location.pathname).toBe("/account");
    await act(() => agent.call("open_page", { page: "product", productId: "13" }));
    expect(router.state.location.pathname).toBe("/product/13");
  });

  it("does not open the payment page with an empty cart", async () => {
    setup({ session: CLIENT_SESSION });
    await expect(agent.call("open_page", { page: "checkout" })).rejects.toThrow(/carrinho está vazio/);
  });

  it("explains a bad page name so the agent can retry", async () => {
    setup();
    await expect(agent.call("open_page", { page: "cart" })).rejects.toThrow(/deve ser um destes valores/);
  });
});

describe("catalog tools", () => {
  it("search_products returns summaries and shows the same search in the catalog", async () => {
    const { router } = setup();
    const result = await act(() => agent.call("search_products", { category: "gpu", sort: "price" }));
    expect(result.products.map((p) => p.id)).toEqual(
      seed.products
        .filter((p) => p.category === "gpu")
        .sort((a, b) => a.price - b.price)
        .map((p) => p.id),
    );
    expect(result.products[0]).toMatchObject({ categoryLabel: expect.any(String), available: true });
    expect(router.state.location.pathname).toBe("/catalog");
    expect(router.state.location.search).toContain("category=gpu");
  });

  it("search_products leaves the page alone when showInStore is false", async () => {
    const { router } = setup({ path: "/account", session: CLIENT_SESSION });
    await agent.call("search_products", { query: "ryzen", showInStore: false });
    expect(router.state.location.pathname).toBe("/account");
  });

  it("search_products never navigates an administrator away from the admin area", async () => {
    const { router } = setup({ path: "/admin", session: ADMIN_SESSION });
    await agent.call("search_products", { query: "ryzen" });
    expect(router.state.location.pathname).toBe("/admin");
  });

  it("get_product returns the labeled specs, and a clear error for an unknown id", async () => {
    setup();
    const product = await agent.call("get_product", { id: "1" });
    expect(product.specsLabeled.length).toBeGreaterThan(0);
    await expect(agent.call("get_product", { id: "nope" })).rejects.toThrow('Produto "nope" não encontrado.');
  });
});

describe("PC Builder tools", () => {
  // The build saved in the seed data: cpu 1, motherboard 6, ram 10, gpu 14, storage 18, psu 19, case 23
  const PARTS = { cpu: "1", motherboard: "6", ram: "10", gpu: "14", storage: "18", psu: "19", case: "23" };

  it("check_build agrees with the store's own rule engine", async () => {
    setup();
    const expected = analyzeCompatibility(
      Object.fromEntries(Object.entries(PARTS).map(([slot, id]) => [slot, byId(id)])),
    );
    const report = await agent.call("check_build", { parts: PARTS });
    expect(report.status).toBe(expected.status);
    expect(report.selectedCount).toBe(7);
    expect(report.missingSlots).toEqual([]);
  });

  it("check_build finds an incompatible socket", async () => {
    setup();
    // Ryzen 7 (AM5) on an AM4 motherboard
    const report = await agent.call("check_build", { parts: { cpu: "1", motherboard: "7" } });
    expect(report.status).toBe("error");
    expect(report.issues.some((issue) => issue.level === "error")).toBe(true);
  });

  it("check_build tells which product does not fit the slot", async () => {
    setup();
    await expect(agent.call("check_build", { parts: { cpu: "13" } })).rejects.toThrow(/não pode ocupar a posição/);
    await expect(agent.call("check_build", { parts: { monitor: "26" } })).rejects.toThrow(/Posição desconhecida/);
  });

  it("suggest_parts ranks compatible, available options first", async () => {
    setup();
    const result = await agent.call("suggest_parts", { slot: "motherboard", parts: { cpu: "1" } });
    expect(result.options.length).toBeGreaterThan(0);
    expect(result.options[0].compatibility).not.toBe("error");
    expect(result.options.every((o) => o.product.available)).toBe(true);
  });

  it("open_build_in_builder fills the Builder page, also when it is already open", async () => {
    const { router } = setup({ path: "/monte-seu-pc" });
    await screen.findByRole("heading", { name: /Monte seu PC/i });

    await act(() => agent.call("open_build_in_builder", { parts: PARTS, name: "PC do assistente" }));

    expect(await screen.findByText(/PC do assistente/)).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("hardwarehub:builder"))).toMatchObject(PARTS);
    expect(router.state.location.state).toBeNull();
  });
});

describe("cart tools", () => {
  it("add_to_cart saves on the server and updates the cart badge on screen", async () => {
    setup({ session: CLIENT_SESSION });
    await cartLoaded();
    const cart = await agent.call("add_to_cart", { items: [{ productId: "13", quantity: 2 }, { productId: "27" }] });

    expect(cart.units).toBe(3);
    expect(cart.canCheckout).toBe(true);
    await waitFor(() =>
      expect(store.cart.items).toEqual([
        { productId: "13", quantity: 2 },
        { productId: "27", quantity: 1 },
      ]),
    );
    expect(await screen.findByRole("link", { name: /Carrinho, 3 itens/ })).toBeInTheDocument();
  });

  it("add_to_cart refuses more than the stock and changes nothing", async () => {
    setup({ session: CLIENT_SESSION });
    const stock = byId("13").stock;
    await expect(agent.call("add_to_cart", { items: [{ productId: "13", quantity: stock + 1 }] })).rejects.toThrow();
    expect(store.cart.items).toEqual([]);
  });

  it("add_to_cart names a product that does not exist", async () => {
    setup({ session: CLIENT_SESSION });
    await expect(agent.call("add_to_cart", { items: [{ productId: "999" }] })).rejects.toThrow(
      'Produto "999" não encontrado.',
    );
  });

  it("update_cart_item changes the quantity, and 0 removes the line", async () => {
    setup({ session: CLIENT_SESSION, cartItems: [{ productId: "13", quantity: 1 }] });
    await waitFor(() => expect(agent.call("get_cart")).resolves.toMatchObject({ units: 1 }));

    const more = await agent.call("update_cart_item", { productId: "13", quantity: 3 });
    expect(more.items[0]).toMatchObject({ productId: "13", quantity: 3 });

    const gone = await agent.call("update_cart_item", { productId: "13", quantity: 0 });
    expect(gone.items).toEqual([]);
  });

  it("get_cart reports what would block the purchase", async () => {
    setup({ session: CLIENT_SESSION, cartItems: [{ productId: "16", quantity: 1 }] });
    // Product 16 is out of stock in the seed data
    await waitFor(async () => expect((await agent.call("get_cart")).items).toHaveLength(1));
    const cart = await agent.call("get_cart");
    expect(cart.canCheckout).toBe(false);
    expect(cart.problems[0]).toContain(byId("16").name);
  });

  it("clear_cart asks the user first: declining keeps the cart", async () => {
    const user = userEvent.setup();
    setup({ session: CLIENT_SESSION, cartItems: [{ productId: "13", quantity: 2 }] });
    await waitFor(async () => expect((await agent.call("get_cart")).units).toBe(2));

    const pending = agent.call("clear_cart");
    const dialog = await screen.findByRole("alertdialog", { name: "Esvaziar o carrinho?" });
    expect(within(dialog).getByText(/2 unidades/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    expect(await pending).toMatchObject({ cleared: false });
    expect(store.cart.items).toHaveLength(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("clear_cart empties the cart once the user confirms", async () => {
    const user = userEvent.setup();
    setup({ session: CLIENT_SESSION, cartItems: [{ productId: "13", quantity: 2 }] });
    await waitFor(async () => expect((await agent.call("get_cart")).units).toBe(2));

    const pending = agent.call("clear_cart");
    await user.click(await screen.findByRole("button", { name: "Esvaziar" }));

    expect(await pending).toEqual({ cleared: true });
    await waitFor(() => expect(store.cart.items).toEqual([]));
  });

  it("refuses a second approval while one is open", async () => {
    setup({ session: CLIENT_SESSION, cartItems: [{ productId: "13", quantity: 1 }] });
    await waitFor(async () => expect((await agent.call("get_cart")).units).toBe(1));
    const first = agent.call("clear_cart");
    await screen.findByRole("alertdialog");
    await expect(agent.call("clear_cart")).rejects.toThrow(/confirmação aberta/);
    await act(async () => screen.getByRole("button", { name: "Cancelar" }).click());
    await first;
  });

  it("closes the dialog and declines when the agent cancels the call", async () => {
    setup({ session: CLIENT_SESSION, cartItems: [{ productId: "13", quantity: 1 }] });
    await waitFor(async () => expect((await agent.call("get_cart")).units).toBe(1));
    const controller = new AbortController();
    const pending = agent.call("clear_cart", {}, { signal: controller.signal });
    await screen.findByRole("alertdialog");
    act(() => controller.abort());
    expect(await pending).toMatchObject({ cleared: false });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  });

  it("add_build_to_cart adds the seven parts and the assembly service", async () => {
    setup({ session: CLIENT_SESSION });
    await cartLoaded();
    const parts = { cpu: "1", motherboard: "6", ram: "10", gpu: "14", storage: "17", psu: "21", case: "23" };
    const cart = await agent.call("add_build_to_cart", { parts, withAssembly: true });
    expect(cart.items.map((i) => i.productId).sort()).toEqual([...Object.values(parts), "27"].sort());
  });

  it("add_build_to_cart refuses an incomplete or incompatible build with the Builder's own reason", async () => {
    setup({ session: CLIENT_SESSION });
    await expect(agent.call("add_build_to_cart", { parts: { cpu: "1" } })).rejects.toThrow(/Escolha também/);
    await expect(
      agent.call("add_build_to_cart", {
        parts: { cpu: "1", motherboard: "7", ram: "10", gpu: "14", storage: "17", psu: "21", case: "23" },
      }),
    ).rejects.toThrow(/incompatibilidades/);
  });
});

describe("account tools", () => {
  it("save_build stores the build for the logged-in client only", async () => {
    const { createBuild } = await import("../api/builds");
    setup({ session: CLIENT_SESSION });
    createBuild.mockImplementation(async (build) => ({ ...build, id: "b1" }));

    const saved = await agent.call("save_build", { name: "Meu PC", parts: { cpu: "1", ram: "10" } });
    expect(saved).toMatchObject({ id: "b1", name: "Meu PC" });
    expect(createBuild).toHaveBeenCalledWith(expect.objectContaining({ userId: "1", parts: { cpu: "1", ram: "10" } }));

    await expect(agent.call("save_build", { name: "Vazia", parts: {} })).rejects.toThrow(/pelo menos uma peça/);
    await expect(agent.call("save_build", { name: "  ", parts: { cpu: "1" } })).rejects.toThrow();
  });

  it("get_order hides another customer's order as if it did not exist", async () => {
    const { getOrder } = await import("../api/orders");
    setup({ session: CLIENT_SESSION });
    getOrder.mockImplementation(async (id) => ({ id, userId: id === "mine" ? "1" : "2", total: 10, items: [] }));
    expect(await agent.call("get_order", { id: "mine" })).toMatchObject({ id: "mine" });
    await expect(agent.call("get_order", { id: "theirs" })).rejects.toThrow('Pedido "theirs" não encontrado.');
  });
});

describe("administrator tools", () => {
  it("update_stock changes the stock and the product list on screen follows, keeping the row's input in sync", async () => {
    setup({ path: "/admin/products?q=GeForce", session: ADMIN_SESSION });
    const gpu = byId("13");
    const stockInput = async () =>
      within((await screen.findByRole("rowheader", { name: new RegExp(gpu.name) })).closest("tr")).getByLabelText(
        `Estoque de ${gpu.name}`,
      );
    expect(await stockInput()).toHaveValue(gpu.stock);

    await agent.call("update_stock", { id: "13", stock: 99 });

    expect(productDb["13"].stock).toBe(99);
    await waitFor(async () => expect(await stockInput()).toHaveValue(99));
  });

  it("update_stock refuses a service", async () => {
    setup({ session: ADMIN_SESSION });
    await expect(agent.call("update_stock", { id: "27", stock: 5 })).rejects.toThrow(/serviço/);
  });

  it("create_product applies the admin form validation", async () => {
    setup({ session: ADMIN_SESSION });
    const base = {
      name: "Ryzen 9 9950X",
      category: "cpu",
      brand: "AMD",
      description: "16 núcleos",
      price: 3999.9,
      stock: 4,
    };

    // Required specs of a CPU are missing
    await expect(agent.call("create_product", base)).rejects.toThrow(/socket|Preencha/);
    await expect(agent.call("create_product", { ...base, specs: { socket: "AM5", clock: 5 } })).rejects.toThrow(
      /não é uma especificação de/,
    );

    const created = await agent.call("create_product", { ...base, specs: { socket: "AM5", cores: 16, tdp: 170 } });
    expect(created).toMatchObject({ name: "Ryzen 9 9950X", stock: 4, price: 3999.9 });
    expect(productDb[created.id].specs).toMatchObject({ socket: "AM5", cores: 16, tdp: 170 });
    expect(productDb[created.id].sold).toBe(0);
  });

  it("update_product merges specs, ends an offer with null and keeps the rest", async () => {
    setup({ session: ADMIN_SESSION });
    const before = productDb["13"];
    const updated = await agent.call("update_product", { id: "13", price: 4000, oldPrice: null, specs: { tdp: 230 } });

    expect(updated.price).toBe(4000);
    expect(updated.oldPrice).toBeNull();
    expect(productDb["13"].specs).toEqual({ ...before.specs, tdp: 230 });
    expect(productDb["13"].name).toBe(before.name);
    await expect(agent.call("update_product", { id: "13", category: "cpu" })).rejects.toThrow(/categoria/);
    await expect(agent.call("update_product", { id: "13", price: -1 })).rejects.toThrow();
  });

  it("delete_product only deletes after the admin approves", async () => {
    const user = userEvent.setup();
    setup({ session: ADMIN_SESSION });

    const declined = agent.call("delete_product", { id: "13" });
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByRole("heading")).toHaveTextContent(byId("13").name);
    await user.click(within(dialog).getByRole("button", { name: "Cancelar" }));
    expect(await declined).toMatchObject({ deleted: false });
    expect(productDb["13"]).toBeDefined();

    const approved = agent.call("delete_product", { id: "13" });
    await user.click(await screen.findByRole("button", { name: "Excluir" }));
    expect(await approved).toEqual({ deleted: true, id: "13" });
    expect(productDb["13"]).toBeUndefined();
  });

  it("list_users never returns a password", async () => {
    setup({ session: ADMIN_SESSION });
    const { users, total } = await agent.call("list_users", { type: "user" });
    expect(total).toBe(users.length);
    expect(users.length).toBeGreaterThan(0);
    expect(JSON.stringify(users)).not.toMatch(/password|senha|Password123/i);
  });

  it("dashboard_stats returns the sales figures with dates as text", async () => {
    const order = {
      id: "o1",
      userId: "1",
      items: [{ productId: "13", name: "GPU", price: 100, quantity: 2 }],
      total: 200,
      date: new Date().toISOString(),
      status: "Pago",
    };
    setup({ session: ADMIN_SESSION, orders: [order] });
    const stats = await agent.call("dashboard_stats");
    expect(stats.month.orders).toBe(1);
    expect(stats.month.revenue).toBe(200);
    expect(stats.recent[0]).toMatchObject({ id: "o1", units: 2 });
    expect(typeof stats.recent[0].date).toBe("string");
  });

  it("list_low_stock separates sold-out products from the ones running low", async () => {
    setup({ session: ADMIN_SESSION });
    const { outOfStock, low } = await agent.call("list_low_stock");
    expect(outOfStock.every((p) => p.stock === 0)).toBe(true);
    expect(low.every((p) => p.stock > 0 && p.stock <= 3)).toBe(true);
  });
});
