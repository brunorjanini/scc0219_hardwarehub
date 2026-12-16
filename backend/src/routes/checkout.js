/**
 * @file Checkout route: turns a cart into a paid order while keeping stock
 * and coupon usage consistent consistent.
 */
const { Router } = require("express");
const { users, products, carts, orders, coupons } = require("../models");
const { httpError, wrap } = require("../errors");
const { loadLines } = require("../cartLines");
const { normalizeCode, couponError, discountOf, sumLines } = require("../coupons");

const router = Router();

/**
 * Rounds a monetary value to cents, avoiding floating-point noise
 * such as 899.9 * 3 = 2699.7000000000003.
 * @param {number} n Amount.
 * @returns {number}
 */
const round2 = (n) => Math.round(n * 100) / 100;

/**
 * POST /checkout * Body: { userId, items: [{ productId, quantity }], cardNumber, address?, couponCode? }
 *
 * Everything runs on the server so stock and coupons cannot become inconsistent:
 *  1. products, prices and eligibility always come from the database;
 *  2. the coupon use is reserved with a conditional update (atomic);
 *  3. stock is decremented with `stock >= quantity` (atomic);
 *  4. the order is stored (masked card) and the cart is emptied.
 * If any step fails, what was already applied is reverted.
 */
router.post(
  "/",
  wrap(async (req, res) => {
    const { userId, items, cardNumber } = req.body;

    if (!userId) throw httpError(400, "userId é obrigatório");
    const digits = String(cardNumber ?? "").replace(/\D/g, "");
    if (digits.length < 4) throw httpError(400, "Informe o número do cartão");

    const user = await users.findById(userId);
    if (!user) throw httpError(404, "Cliente não encontrado");

    const lines = await loadLines(items);
    const subtotal = sumLines(lines);

    // Friendly validation; the atomic reservation below is the real barrier
    let coupon = null;
    if (req.body.couponCode) {
      coupon = await coupons.findOne({ code: normalizeCode(req.body.couponCode) });
      const problem = couponError(coupon, lines);
      if (problem) throw httpError(400, problem);
    }
    const discount = coupon ? discountOf(coupon, lines) : 0;

    const applied = [];
    let reservedCouponId = null;
    let order;
    try {
      if (coupon) {
        const reserved = await coupons.updateOne(
          {
            _id: coupon.id,
            active: true,
            $or: [{ maxUses: null }, { $expr: { $lt: ["$used", "$maxUses"] } }],
          },
          { $inc: { used: 1 } },
        );
        if (reserved.modifiedCount === 0) throw httpError(409, "Cupom esgotado");
        reservedCouponId = coupon.id;
      }
      for (const { product, quantity } of lines) {
        if (product.type === "service") {
          await products.updateOne({ _id: product.id }, { $inc: { sold: quantity } });
          applied.push({ id: product.id, quantity, service: true });
          continue;
        }
        const result = await products.updateOne(
          { _id: product.id, stock: { $gte: quantity } },
          { $inc: { stock: -quantity, sold: quantity } },
        );
        if (result.modifiedCount === 0) {
          throw httpError(409, `Estoque insuficiente para "${product.name}"`);
        }
        applied.push({ id: product.id, quantity, service: false });
      }

      order = await orders.create({
        userId,
        items: lines.map(({ product, quantity }) => ({
          productId: product.id,
          name: product.name,
          price: product.price,
          quantity,
        })),
        subtotal,
        discount,
        couponCode: coupon?.code,
        total: round2(subtotal - discount),
        cardLast4: digits.slice(-4),
        address: req.body.address || user.address,
        status: "Pago", // value used by the frontend, do not translate
      });
    } catch (err) {
      // Compensate: give back stock, sales counters and the coupon use
      for (const a of applied) {
        await products.updateOne(
          { _id: a.id },
          a.service
            ? { $inc: { sold: -a.quantity } }
            : { $inc: { stock: a.quantity, sold: -a.quantity } },
        );
      }
      if (reservedCouponId) {
        await coupons.updateOne({ _id: reservedCouponId }, { $inc: { used: -1 } });
      }
      throw err;
    }

    // Emptying the cart is best effort: the order already exists at this point
    await carts.updateOne({ userId }, { $set: { items: [] } }).catch(() => {});
    res.status(201).json(order);
  }),
);

module.exports = router;
