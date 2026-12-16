const test = require("node:test");
const assert = require("node:assert/strict");
const { couponError, discountOf, eligibleLines } = require("../src/coupons");

const line = (id, category, price, quantity = 1) => ({
  product: { id, category, price },
  quantity,
});
const base = { type: "percent", value: 10, minSubtotal: 0, maxUses: null, used: 0, active: true };
const GPU = line("13", "gpu", 4299.9);
const KEYBOARD = line("25", "peripheral", 449.9);

test("a coupon without lists is valid for the whole cart", () => {
  const c = { ...base };
  assert.equal(couponError(c, [GPU, KEYBOARD]), "");
  assert.equal(discountOf(c, [GPU, KEYBOARD]), 474.98);
});

test("a category coupon discounts only the eligible items", () => {
  const c = { ...base, categories: ["gpu"] };
  assert.equal(discountOf(c, [GPU, KEYBOARD]), 429.99);
  assert.deepEqual(eligibleLines(c, [GPU, KEYBOARD]), [GPU]);
});

test("product and category lists are a union", () => {
  const c = { ...base, categories: ["gpu"], productIds: ["25"] };
  assert.equal(discountOf(c, [GPU, KEYBOARD]), 474.98);
});

test("no eligible item is an error", () => {
  const c = { ...base, categories: ["gpu"] };
  assert.equal(couponError(c, [KEYBOARD]), "Este cupom não vale para os itens do carrinho");
});

test("the minimum counts only eligible items", () => {
  const c = { ...base, categories: ["gpu"], minSubtotal: 5000 };
  assert.match(couponError(c, [GPU, line("1", "cpu", 9000)]), /Pedido mínimo de R\$ 5000,00/);
});

test("a fixed discount never exceeds the eligible base", () => {
  const c = { ...base, type: "fixed", value: 500, productIds: ["25"] };
  assert.equal(discountOf(c, [GPU, KEYBOARD]), 449.9);
});

test("expired, exhausted and inactive coupons are refused", () => {
  assert.equal(couponError({ ...base, expiresAt: "2020-01-01" }, [GPU]), "Cupom expirado");
  assert.equal(couponError({ ...base, maxUses: 1, used: 1 }, [GPU]), "Cupom esgotado");
  assert.equal(couponError({ ...base, active: false }, [GPU]), "Cupom inválido");
  assert.equal(couponError(null, [GPU]), "Cupom inválido");
});
