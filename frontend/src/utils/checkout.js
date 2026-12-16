// Linhas do carrinho, totais e a compra em si (placeOrder).
//
// A compra é feita pelo servidor (POST /checkout): ele usa os preços do banco, baixa
// o estoque de forma atômica, grava o pedido e esvazia o carrinho. Aqui só validamos
// antes (mensagem rápida) e traduzimos os erros de negócio para o usuário.
import { getProduct } from "../api/products";
import { ApiError } from "../api/http";
import { submitCheckout } from "../api/checkout";
import { isService } from "./stock";

// Error with mensages to be displayed to as is
export class CheckoutError extends Error {
  constructor(message) {
    super(message);
    this.name = "CheckoutError";
  }
}

//avoids floating point error like 899.9 * 3 = 2699.700000000003
function roundCents(value) {
  return Math.round(value * 100) / 100;
}

//loads the products and returns { [id]: product | null }; null = no more (404)
export async function fetchProducts(ids) {
  const unique = [...new Set(ids.map(String))];
  const entries = await Promise.all(
    unique.map(async (id) => {
      try {
        return [id, await getProduct(id)];
      } catch (error) {
        if(error.status === 404) return [id, null];
        throw error;
      }
    }),
  );
  return Object.fromEntries(entries);
}

//joins item from the cart with data of the product;
export function buildCartLines( items, productsById) {
  return items.map((item) => {
    const id = String(item.productId);
    const product = productsById[id] ?? null;
    let problem = "";
    if (!product) {
      problem = "Este produto não está mais disponível";
    } else if (!isService(product) && product.stock < item.quantity) {
      problem =
        product.stock > 0
          ? `Apenas ${product.stock} em estoque`
          : "Produto esgotado. Remova-o para continuar"
    }

    return {
      productId: id,
      quantity: item.quantity,
      product,
      problem,
      subtotal: product ? roundCents(product.price * item.quantity) : 0,
    };
  }) ;
}

export function cartTotal(lines) {
  return roundCents(lines.reduce((sum, line) => sum + line.subtotal, 0));
}

export function lineCount(lines) {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

//
export async function placeOrder({ userId, items, address, cardNumber, couponCode }) {
  if (!items?.length) throw new CheckoutError("Seu carrinho está vazio.");

  //1 pre-validation local: UX ,not secure (the server revalidate all)
  const products = await fetchProducts(items.map((item) => item.productId));
  const problems = buildCartLines(items, products).filter((line) => line.problem);
  if (problems.length > 0) {
    throw new CheckoutError(
      problems.map((line) => `${line.product?.name ?? "Item removido"}: ${line.problem}`).join(" ",)
    );
  }

  //2 the server decide, no price or total is send
  try {
    return await submitCheckout({
      userId: String(userId),
      items: items.map((item) => ({ productId: String(item.productId), quantity: item.quantity })),
      address,
      cardNumber,
      couponCode: couponCode || undefined,
    });
  } catch (error) {
    // 400, 404 and 409 are error with pt-Br ready message
    if (error instanceof ApiError && [400, 404, 409].includes(error.status)) {
      throw new CheckoutError(error.message);
    }
    throw new CheckoutError(
      "Não foi possível concluir o pedido. Nada foi cobrado e seu carrinho foi mantido " + "Tente novamente.",
    );
  }
}