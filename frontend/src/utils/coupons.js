// utils/coupons.js
// Identifica o carrinho no momento em que o cupom foi validado (ids e quantidades).
// Se mudar, o desconto mostrado deixa de valer e o cupom precisa ser aplicado de novo.
export function cartKey(items) {
    return JSON.stringify(
        items.map((item) => [String(item.productId), item.quantity]).sort((a, b) => a[0].localeCompare(b[0])),
    );
}