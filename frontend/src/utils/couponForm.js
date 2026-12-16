// Formulário admin de cupons: leitura, validação e conversão para o registro de /coupons.
import { CATEGORIES } from "./categories";
import { parseNumber } from "./productForm";

export const COUPON_TYPES = [
    { value: "percent", label: "Percentual (%)" },
    { value: "fixed", label: "Valor fixo (R$)" },
];
const CODE_PATTERN = /^[A-Z0-9_-]{3,20}$/;
const round2 = (n) => Math.round(n * 100) / 100;

// "Todos os itens" | "2 produtos e 1 categoria" (usado na lista e no resumo do formulário)
export function scopeText({ productIds = [], categories = [] } = {}) {
    const part = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const parts = [];
    if (productIds.length) parts.push(part(productIds.length, "produto", "produtos"));
    if (categories.length) parts.push(part(categories.length, "categoria", "categorias"));
    return parts.length ? parts.join(" e ") : "Todos os itens";
}

export function readCouponForm(formData) {
    const get = (name) => (formData.get(name) ?? "").toString().trim();
    return {
        code: get("code").toUpperCase(),
        type: get("type"),
        value: get("value"),
        minSubtotal: get("minSubtotal"),
        maxUses: get("maxUses"),
        expiresAt: get("expiresAt"), // AAAA-MM-DD
        active: formData.get("active") !== null,
        categories: formData.getAll("categories").map(String),
        productIds: [...new Set(formData.getAll("productIds").map(String))],
    };
}

// Cupom salvo -> valores iniciais do formulário
export function toCouponFormValues(coupon) {
    const date = coupon?.expiresAt ? new Date(coupon.expiresAt) : null;
    const pad = (n) => String(n).padStart(2, "0");
    return {
        code: coupon?.code ?? "",
        type: coupon?.type ?? "percent",
        value: coupon ? String(coupon.value) : "",
        minSubtotal: coupon?.minSubtotal ? String(coupon.minSubtotal) : "",
        maxUses: coupon?.maxUses ? String(coupon.maxUses) : "",
        expiresAt: date ? `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` : "",
        active: coupon ? coupon.active !== false : true,
        categories: coupon?.categories ?? [],
        productIds: coupon?.productIds ?? [],
    };
}

// { field, message } do primeiro campo inválido (field = id do input), ou null
export function validateCouponForm(values) {
    const error = (field, message) => ({ field, message });
    if (!values.code) return error("code", "Informe o código do cupom");
    if (!CODE_PATTERN.test(values.code)) {
        return error("code", "Use de 3 a 20 caracteres: letras, números, hífen ou sublinhado");
    }
    if (!COUPON_TYPES.some((t) => t.value === values.type)) return error("type", "Escolha o tipo de desconto");

    const value = parseNumber(values.value);
    if (value === null) return error("value", "Informe o valor do desconto");
    if (!(value > 0)) return error("value", "O valor do desconto deve ser maior que zero");
    if (values.type === "percent" && (value < 1 || value > 100)) {
        return error("value", "O percentual deve estar entre 1 e 100");
    }

    const minimum = parseNumber(values.minSubtotal);
    if (minimum !== null && !(minimum >= 0)) return error("minSubtotal", "O pedido mínimo deve ser um número válido");

    const maxUses = parseNumber(values.maxUses);
    if (maxUses !== null && !(Number.isInteger(maxUses) && maxUses >= 1)) {
        return error("maxUses", "O limite de usos deve ser um número inteiro maior que zero");
    }

    if (values.expiresAt && Number.isNaN(new Date(`${values.expiresAt}T23:59:59`).getTime())) {
        return error("expiresAt", "Data de validade inválida");
    }

    const known = new Set(CATEGORIES.map((c) => c.slug));
    if (values.categories.some((slug) => !known.has(slug))) return error("categories", "Categoria inválida");
    return null;
}

// Valores validados -> corpo do POST/PATCH. A validade vale até o FIM do dia escolhido.
export function toCouponRecord(values) {
    return {
        code: values.code,
        type: values.type,
        value: round2(parseNumber(values.value)),
        minSubtotal: parseNumber(values.minSubtotal) ?? 0,
        maxUses: parseNumber(values.maxUses),
        expiresAt: values.expiresAt ? new Date(`${values.expiresAt}T23:59:59`).toISOString() : null,
        active: values.active,
        productIds: values.productIds,
        categories: values.categories,
    };
}

export function couponStatus(coupon, now = new Date()) {
  if (!coupon?.active) return "inactive";
  if (coupon.expiresAt && new Date(coupon.expiresAt) < now) return "expired";
  if (coupon.maxUses != null && (coupon.used ?? 0) >= coupon.maxUses) return "exhausted";
  return "active";
}