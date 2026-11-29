// Visible mode: the assistant drives the page's real buttons and fields.
// Each test checks a trace only a real click or keystroke leaves on the page
// (a message the button's own handler shows, an input's value, the URL), so a
// tool that quietly called the API instead would fail.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import seed from "../seed.json";
import { ADMIN_SESSION, CLIENT_SESSION } from "../test/renderWithRouter";
import { CLIENT, installStore } from "../test/mockStore";
import { installProductStore } from "../test/productStore";
import { installUserStore } from "../test/userStore";
import { installModelContext, renderWithWebMCP, uninstallModelContext } from "../test/webmcp";
import { listBuildsByUser } from "../api/builds";
import { getProduct, updateProduct } from "../api/products";
import { listOrders } from "../api/orders";
import { configureDriver } from "./ui/driver";
import { getSnapshot, stop } from "./ui/activity";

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

const byId = (id) => seed.products.find((p) => p.id === id);

// The build saved in the seed data
const PARTS = { cpu: "1", motherboard: "6", ram: "10", gpu: "14", storage: "18", psu: "19", case: "23" };

let agent;
let store;
let productDb;

const cartLoaded = () => waitFor(async () => expect((await agent.call("get_session")).cart.status).toBe("ready"));

function setup({ path = "/", session, cartItems = [] } = {}) {
  store = installStore({ products: seed.products, users: [CLIENT], cartItems });
  productDb = installProductStore(seed.products);
  installUserStore(seed.users);
  listBuildsByUser.mockReset().mockResolvedValue([]);
  listOrders.mockReset().mockResolvedValue([]);
  return renderWithWebMCP({ path, session, client: CLIENT_SESSION, admin: ADMIN_SESSION });
}

beforeEach(() => {
  localStorage.clear();
  agent = installModelContext({ visible: true });
});

afterEach(() => uninstallModelContext());

describe("visible mode: shopping", () => {
  it("add_to_cart opens the product page and presses the real button", async () => {
    const { router } = setup({ session: CLIENT_SESSION });
    await cartLoaded();

    const cart = await agent.call("add_to_cart", { items: [{ productId: "13", quantity: 2 }] });

    expect(router.state.location.pathname).toBe("/product/13");
    // This message only exists if the button's own click handler ran
    expect(await screen.findByText("Adicionado ao carrinho")).toBeInTheDocument();
    expect(screen.getByLabelText("Quantidade")).toHaveValue(2);
    expect(cart.units).toBe(2);
    expect(store.cart.items).toEqual([{ productId: "13", quantity: 2 }]);
    expect(await screen.findByRole("link", { name: /Carrinho, 2 itens/ })).toBeInTheDocument();
  });

  it("add_to_cart adds several products, one product page after the other", async () => {
    setup({ session: CLIENT_SESSION });
    await cartLoaded();
    const cart = await agent.call("add_to_cart", {
      items: [{ productId: "13" }, { productId: "27" }, { productId: "11", quantity: 3 }],
    });
    expect(cart.units).toBe(5);
    expect(store.cart.items).toEqual([
      { productId: "13", quantity: 1 },
      { productId: "27", quantity: 1 },
      { productId: "11", quantity: 3 },
    ]);
  });

  it("add_to_cart still refuses more than the stock before touching the page", async () => {
    const { router } = setup({ path: "/catalog", session: CLIENT_SESSION });
    await cartLoaded();
    await expect(
      agent.call("add_to_cart", { items: [{ productId: "13", quantity: byId("13").stock + 1 }] }),
    ).rejects.toThrow();
    expect(router.state.location.pathname).toBe("/catalog");
    expect(store.cart.items).toEqual([]);
  });

  it("update_cart_item types the quantity in the cart row, and presses Remover for 0", async () => {
    const { router } = setup({
      path: "/catalog",
      session: CLIENT_SESSION,
      cartItems: [{ productId: "13", quantity: 1 }],
    });
    await waitFor(async () => expect((await agent.call("get_cart")).units).toBe(1));
    const name = byId("13").name;

    await agent.call("update_cart_item", { productId: "13", quantity: 3 });
    expect(router.state.location.pathname).toBe("/cart");
    expect(await screen.findByLabelText(`Quantidade de ${name}`)).toHaveValue(3);

    await agent.call("update_cart_item", { productId: "13", quantity: 0 });
    await waitFor(() => expect(screen.queryByLabelText(`Quantidade de ${name}`)).not.toBeInTheDocument());
    expect(store.cart.items).toEqual([]);
  });

  it("clear_cart asks first, then presses the page's own Esvaziar carrinho and confirms it", async () => {
    const user = userEvent.setup();
    const { router } = setup({ session: CLIENT_SESSION, cartItems: [{ productId: "13", quantity: 2 }] });
    await waitFor(async () => expect((await agent.call("get_cart")).units).toBe(2));

    const pending = agent.call("clear_cart");
    await user.click(await screen.findByRole("button", { name: "Esvaziar" })); // the assistant's approval dialog

    expect(await pending).toEqual({ cleared: true });
    expect(router.state.location.pathname).toBe("/cart");
    expect(store.cart.items).toEqual([]);
  });

  it("clear_cart does not touch the page when the user declines", async () => {
    const user = userEvent.setup();
    const { router } = setup({
      path: "/catalog",
      session: CLIENT_SESSION,
      cartItems: [{ productId: "13", quantity: 2 }],
    });
    await waitFor(async () => expect((await agent.call("get_cart")).units).toBe(2));

    const pending = agent.call("clear_cart");
    await user.click(await within(await screen.findByRole("alertdialog")).findByRole("button", { name: "Cancelar" }));

    expect(await pending).toMatchObject({ cleared: false });
    expect(router.state.location.pathname).toBe("/catalog");
    expect(store.cart.items).toHaveLength(1);
  });
});

describe("visible mode: catalog", () => {
  it("search_products fills the filter form and presses Aplicar filtros", async () => {
    const { router } = setup();
    const result = await agent.call("search_products", {
      query: "ryzen",
      category: "cpu",
      inStock: true,
      maxPrice: 3000,
    });

    expect(result.products.length).toBeGreaterThan(0);
    const { pathname, search } = router.state.location;
    expect(pathname).toBe("/catalog");
    expect(search).toContain("q=ryzen");
    expect(search).toContain("category=cpu");
    // The form was refilled from the URL the button produced
    expect(await screen.findByLabelText("Buscar")).toHaveValue("ryzen");
  });

  it("search_products picks the order with the page's own select, keeping the filters", async () => {
    const { router } = setup();
    await agent.call("search_products", { category: "gpu", sort: "-price" });
    await waitFor(() => expect(router.state.location.search).toContain("sort=-price"));
    // Choosing the order must not drop the filter that was just applied
    expect(router.state.location.search).toContain("category=gpu");
    expect(await screen.findByLabelText("Ordenar por")).toHaveValue("-price");
  });

  it("search_products goes through the URL when the form cannot express the search", async () => {
    const { router } = setup();
    await agent.call("search_products", { onSale: true });
    expect(router.state.location.pathname).toBe("/catalog");
  });

  it("open_page clicks the header link", async () => {
    const { router } = setup({ session: CLIENT_SESSION });
    const link = document.querySelector('header a[href="/monte-seu-pc"]');
    const clicked = vi.fn();
    link.addEventListener("click", clicked);

    await agent.call("open_page", { page: "builder" });

    expect(clicked).toHaveBeenCalledTimes(1);
    expect(router.state.location.pathname).toBe("/monte-seu-pc");
  });
});

describe("visible mode: PC Builder", () => {
  it("open_build_in_builder chooses every part with the Builder's own buttons", async () => {
    const { router } = setup();
    await agent.call("open_build_in_builder", { parts: PARTS });

    expect(router.state.location.pathname).toBe("/monte-seu-pc");
    // The caption keeps the last step: the flow reached the last slot, it did not fall back
    expect(document.querySelector(".wmcp-caption").textContent).toContain("Gabinete");
    // Only the open slot lists its options, so check that every slot now says "Trocar"
    for (const slot of [
      "Processador",
      "Placa-mãe",
      "Memória RAM",
      "Placa de vídeo",
      "Armazenamento",
      "Fonte",
      "Gabinete",
    ]) {
      expect(screen.getByRole("button", { name: new RegExp(`^Trocar ${slot}$`) })).toBeInTheDocument();
    }
    await waitFor(() => expect(JSON.parse(localStorage.getItem("hardwarehub:builder"))).toMatchObject(PARTS));
  });

  it("open_build_in_builder removes the parts that are not in the new build", async () => {
    localStorage.setItem("hardwarehub:builder", JSON.stringify({ ...PARTS }));
    setup({ path: "/monte-seu-pc" });
    await screen.findByRole("button", { name: /Trocar Placa de vídeo/ });

    const { gpu, ...withoutGpu } = PARTS;
    await agent.call("open_build_in_builder", { parts: withoutGpu });

    expect(await screen.findByRole("button", { name: "Escolher Placa de vídeo" })).toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(localStorage.getItem("hardwarehub:builder")).gpu).toBeUndefined());
    expect(gpu).toBe("14");
  });

  it("add_build_to_cart ticks the assembly box and presses Adicionar configuração ao carrinho", async () => {
    setup({ session: CLIENT_SESSION });
    await cartLoaded();
    const parts = { cpu: "1", motherboard: "6", ram: "10", gpu: "14", storage: "17", psu: "21", case: "23" };

    const cart = await agent.call("add_build_to_cart", { parts, withAssembly: true });

    expect(document.querySelector(".wmcp-caption").textContent).toContain("Adicionando a configuração ao carrinho");
    expect(cart.items.map((i) => i.productId).sort()).toEqual([...Object.values(parts), "27"].sort());
    expect(store.cart.items).toHaveLength(8);
  });
});

describe("visible mode: administrator", () => {
  it("update_stock types in the stock field and presses Salvar estoque", async () => {
    const { router } = setup({ session: ADMIN_SESSION });
    const gpu = byId("13");

    const result = await agent.call("update_stock", { id: "13", stock: 99 });

    expect(router.state.location.pathname).toBe("/admin/products");
    // The page's own success message: it is only shown after its Save handler ran
    expect(await screen.findByText(`Estoque de “${gpu.name}” atualizado para 99.`)).toBeInTheDocument();
    expect(await screen.findByLabelText(`Estoque de ${gpu.name}`)).toHaveValue(99);
    expect(productDb["13"].stock).toBe(99);
    expect(result.stock).toBe(99);
  });

  it("update_stock saves directly when the page cannot confirm the change", async () => {
    setup({ session: ADMIN_SESSION });
    configureDriver({ timeout: 150 });
    // The server "never" reflects the page's save, so the flow gives up
    const original = getProduct.getMockImplementation();
    getProduct.mockImplementation(async (id) => ({ ...(await original(id)), stock: byId("13").stock }));

    await agent.call("update_stock", { id: "13", stock: 7 });

    const calls = updateProduct.mock.calls.filter(([id, changes]) => id === "13" && changes.stock === 7);
    expect(calls.length).toBeGreaterThanOrEqual(2); // the page's save, then the direct one
  });
});

describe("stopping and ordering", () => {
  it("Parar stops a running flow before it clicks, and the log says so", async () => {
    setup({ session: CLIENT_SESSION });
    await cartLoaded();
    configureDriver({ delay: 60 });

    const pending = agent.call("add_to_cart", { items: [{ productId: "13" }] });
    const rejected = expect(pending).rejects.toThrow("interrompida");
    await waitFor(() => expect(getSnapshot().running).not.toBeNull());
    act(() => stop());
    await rejected;

    expect(store.cart.items).toEqual([]);
    expect(getSnapshot().entries[0]).toMatchObject({ tool: "add_to_cart", status: "stopped" });
  });

  it("two calls made together run one after the other, without mixing their clicks", async () => {
    setup({ session: CLIENT_SESSION });
    await cartLoaded();
    await Promise.all([
      agent.call("add_to_cart", { items: [{ productId: "13" }] }),
      agent.call("add_to_cart", { items: [{ productId: "11", quantity: 2 }] }),
    ]);
    expect(store.cart.items).toEqual([
      { productId: "13", quantity: 1 },
      { productId: "11", quantity: 2 },
    ]);
  });
});

describe("direct mode (visible mode off)", () => {
  it("never draws the cursor or the caption, and still gets the work done", async () => {
    uninstallModelContext();
    agent = installModelContext({ visible: false });
    const { router } = setup({ session: CLIENT_SESSION });
    await cartLoaded();

    await agent.call("add_to_cart", { items: [{ productId: "13" }] });
    await agent.call("search_products", { query: "ryzen" });

    expect(document.querySelector(".wmcp-overlay")).toBeNull();
    expect(router.state.location.pathname).toBe("/catalog");
    expect(store.cart.items).toEqual([{ productId: "13", quantity: 1 }]);
  });
});
