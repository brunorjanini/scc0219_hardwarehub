import { beforeEach, describe, expect, it, vi } from "vitest";
import { CheckoutError, buildCartLines, cartTotal, fetchProducts, lineCount, placeOrder } from "./checkout";
import { getProduct } from "../api/products";
import { submitCheckout } from "../api/checkout";
import { ApiError } from "../api/http";
import { GPU, LAST_UNITS_CPU, SERVICE } from "../test/renderWithRouter";

vi.mock("../api/products", () => ({ getProduct: vi.fn() }));
vi.mock("../api/checkout", () => ({ submitCheckout: vi.fn() }));

const ADDRESS = { street: "Av. Trabalhador São-carlense", number: "400", city: "São Carlos", zip: "13566-590" };

// Fake product table that PATCH really changes, to check the final state
let db;

beforeEach(() => {
  db = {
    13: { ...GPU },
    1: { ...LAST_UNITS_CPU },
    27: { ...SERVICE },
  };
  getProduct.mockReset().mockImplementation(async (id) => {
    if (!db[id]) throw new ApiError("Erro na requisição (404)", 404);
    return { ...db[id] };
  });
  submitCheckout.mockReset().mockImplementation(async (payload) => ({ id: "o1", ...payload }));
});

const purchase = (items, cardNumber = "4111 1111 1111 1234") =>
  placeOrder({ userId: "1", items, address: ADDRESS, cardNumber });

describe("placeOrder", () => {
  it("sends only ids and quantities: never a price or a total", async () => {
    await purchase([{ productId: 13, quantity: 2}, { productId: "27", quantity: 1 }]);

    expect(submitCheckout).toHaveBeenCalledWith({
      userId: "1",
      items: [{ productId: "13", quantity: 2 }, { productId: "27", quantity: 1 }],
      address: ADDRESS,
      cardNumber: "4111 1111 1111 1234",
    });
    expect(JSON.stringify(submitCheckout.mock.calls[0][0])).not.toMatch(/price|total/);
  });

  it("returns the order created by the server", async () => {
    submitCheckout.mockResolvedValue({ id: "o9", total: 123.4 });
    await expect(purchase([{ productId: "13", quantity: 1}])).resolves.toEqual({ id: "o9", total: 123.4});
  });

  it("refuses locally, without calling the server, when the stock dropped", async () => {
    db[1].stock = 1;

    const error = await purchase([{ productId: "1", quantity: 2 },]).catch((e) => e);

    expect(error).toBeInstanceOf(CheckoutError);
    expect(error.message).toMatch(`${LAST_UNITS_CPU.name}: Apenas 1 em estoque`);
    expect(submitCheckout).not.toHaveBeenCalled();
  });

  it("refuses locally when a product was deleted", async () => {
    const error = await purchase([{ productId: "99", quantity: 1 }]).catch((e) => e);
    expect(error.message).toMatch("Item removido: Este produto não está mais disponível");
    expect(submitCheckout).not.toHaveBeenCalled();
  });

  it("shows the server's message for 400, 404 and 409", async () => {
    for( const status of [400,404,409]) {
      submitCheckout.mockResolvedValue(new ApiError(`Mensagem ${status}`, status));
      const error = await purchase([{productId: "13", quantity: 1 }]).catch((e) => e);
      expect(error).toBeInstanceOf(ApiError);
      expect(error.message).toBe(`Mensagem ${status}`);
    }
  });

  /*
  it("hides technical errors behinde a generic message", async () => {
    submitCheckout.mockResolvedValue(new ApiError("Error na requisição (500)", 500));
    await expect(purchase([{ productId: "13", quantity: 1}])).rejects.toThrow(/Nada foi cobrado e seu carrinho foi mantido/,);
    submitCheckout.mockRejectedValue(new ApiError("Não foi possível conectar ao servidor.", 0));
    await expect(purchase([{ productId: "13", quantity: 1}])).rejects.toThrow(/Nada foi cobrado/);
  });*/

  it("refuses an empty cart", async () => {
    await expect(purchase([])).rejects.toThrow("Seu carrinho está vazio.");
  });
});

describe("cart lines", () => {
  it("joins items with products, with subtotals without float noise", () => {
    const lines = buildCartLines(
      [
        { productId: 13, quantity: 3 },
        { productId: "27", quantity: 1 },
      ],
      { 13: { ...GPU, price: 899.9 }, 27: SERVICE },
    );

    expect(lines[0]).toMatchObject({ productId: "13", quantity: 3, subtotal: 2699.7, problem: "" });
    expect(cartTotal(lines)).toBe(2899.6);
    expect(lineCount(lines)).toBe(4);
  });

  it("flags deleted, sold-out and short-stock products", () => {
    const [deleted, soldOut, short] = buildCartLines(
      [
        { productId: "99", quantity: 1 },
        { productId: "16", quantity: 1 },
        { productId: "1", quantity: 5 },
      ],
      { 99: null, 16: { ...GPU, id: "16", stock: 0 }, 1: LAST_UNITS_CPU },
    );

    expect(deleted).toMatchObject({ product: null, subtotal: 0, problem: "Este produto não está mais disponível" });
    expect(soldOut.problem).toMatch(/esgotado/);
    expect(short.problem).toMatch(/Apenas 3 em estoque/);
  });

  it("fetchProducts maps 404 to null and rethrows other errors", async () => {
    await expect(fetchProducts(["13", 13, "99"])).resolves.toEqual({ 13: db[13], 99: null });
    expect(getProduct).toHaveBeenCalledTimes(2);

    getProduct.mockRejectedValueOnce(new ApiError("Não foi possível conectar ao servidor.", 0));
    await expect(fetchProducts(["13"])).rejects.toThrow("Não foi possível conectar");
  });
});
