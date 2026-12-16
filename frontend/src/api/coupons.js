import { http, whereEquals } from "./http";

// items: [{ productId, quantity }], igual ao carrinho. Servidor calcula preço e base.
export function validateCoupon(code, items) {
  return http.post("/coupons/validate", {
    code,
    items: items.map((item) => ({ productId: String(item.productId), quantity: item.quantity })),
  });
}

export function buildCouponQuery({ search, sort, page, perPage } = {}) {
  const params = {};
  const text = search?.trim().toUpperCase();
  if (text) params["code:contains"] = text;
  if (sort) params._sort = sort;
  if (page) {
    params._page = page;
    params._per_page = perPage ?? 10;
  }
  return params;
}

export const listCoupons = (filters) => http.get("/coupons", buildCouponQuery(filters));
export const getCoupon = (id) => http.get(`/coupons/${encodeURIComponent(id)}`);
export const createCoupon = (coupon) => http.post("/coupons", coupon);
export const updateCoupon = (id, changes) => http.patch(`/coupons/${encodeURIComponent(id)}`, changes);
export const deleteCoupon = (id) => http.delete(`/coupons/${encodeURIComponent(id)}`);
export const findCouponsByCode = (code) => http.get("/coupons", whereEquals({ code }));
/*
export default {
    validateCoupon,
    buildCouponQuery,
    listCoupons,
    getCoupon,
    createCoupon,
    updateCoupon,
    deleteCoupon,
    findCouponsByCode,
}*/