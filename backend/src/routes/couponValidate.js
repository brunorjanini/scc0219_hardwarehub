/** @file POST /coupons/validate: shows the discount before paying. It never consumes the coupon. */
const { Router } = require("express");
const { coupons } = require("../models");
const { httpError, wrap } = require("../errors");
const { loadLines } = require("../cartLines");
const { normalizeCode, couponError, discountOf, eligibleLines, sumLines } = require("../coupons");

const router = Router();

/** Body: { code, items: [{ productId, quantity }] } */
router.post(
  "/",
  wrap(async (req, res) => {
    const code = normalizeCode(req.body.code);
    if (!code) throw httpError(400, "Informe o cupom");

    const lines = await loadLines(req.body.items);
    const coupon = await coupons.findOne({ code });
    const problem = couponError(coupon, lines);
    if (problem) throw httpError(400, problem);

    res.json({
      code: coupon.code,
      type: coupon.type,
      subtotal: sumLines(lines),
      discount: discountOf(coupon, lines),
      eligibleProductIds: eligibleLines(coupon, lines).map((l) => String(l.product.id)),
    });
  }),
);

module.exports = router;
