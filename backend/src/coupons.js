/**
 * @file Coupon rules: pure functions, no database. `lines` are
 * [{ product, quantity }] with the products read from the DATABASE.
 */
const round2 = (n) => Math.round(n * 100) / 100;

/** Upper-cases and trims a code typed by a person. */
const normalizeCode = (code) =>
  String(code ?? "")
    .trim()
    .toUpperCase();

/** A product is eligible when it is listed by id OR by category (no lists = everything). */
function isEligible(coupon, product) {
  const ids = coupon.productIds ?? [];
  const categories = coupon.categories ?? [];
  if (ids.length === 0 && categories.length === 0) return true;
  return ids.includes(String(product.id)) || categories.includes(product.category);
}

const eligibleLines = (coupon, lines) => lines.filter((l) => isEligible(coupon, l.product));
const sumLines = (lines) => round2(lines.reduce((s, l) => s + l.product.price * l.quantity, 0));
/** Message for a coupon that cannot be used now, or "" when it can. */
function couponError(coupon, lines, now = new Date()) {
  if (!coupon || !coupon.active) return "Cupom inválido";
  if (coupon.expiresAt && new Date(coupon.expiresAt) < now) return "Cupom expirado";
  if (coupon.maxUses != null && coupon.used >= coupon.maxUses) return "Cupom esgotado";
  const base = sumLines(eligibleLines(coupon, lines));
  if (base === 0) return "Este cupom não vale para os itens do carrinho";
  if (base < coupon.minSubtotal) {
    const minimum = coupon.minSubtotal.toFixed(2).replace(".", ",");
    return `Pedido mínimo de R$ ${minimum} em itens elegíveis`;
  }
  return "";
}

/** Discount in BRL, over the eligible items only and never above them. */
function discountOf(coupon, lines) {
  const base = sumLines(eligibleLines(coupon, lines));
  const raw = coupon.type === "percent" ? base * (coupon.value / 100) : coupon.value;
  return round2(Math.min(raw, base));
}

module.exports = {
  normalizeCode,
  isEligible,
  eligibleLines,
  sumLines,
  couponError,
  discountOf,
};
