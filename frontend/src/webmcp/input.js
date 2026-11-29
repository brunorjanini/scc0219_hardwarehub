/**
 * @file Strict validation of tool input. The JSON Schema given to the agent
 * is only a hint (the browser does not enforce it), so every tool checks its
 * own input and answers with a message that lets the agent correct itself.
 */
import { BUILDER_CATEGORIES, categoryLabel } from "../utils/categories";
import { ToolError } from "./errors";

/** True for undefined, null and the empty string. */
const isEmpty = (value) => value === undefined || value === null || value === "";

/**
 * Required, non-empty text.
 * @param {unknown} value Raw input.
 * @param {string} label Field name used in the error message.
 * @returns {string} Trimmed text.
 */
export function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new ToolError(`Informe "${label}" (texto não vazio).`);
  }
  return value.trim();
}

/**
 * Optional text; empty input becomes undefined.
 * @param {unknown} value Raw input.
 * @param {string} label Field name used in the error message.
 * @returns {string | undefined}
 */
export function optionalString(value, label) {
  return isEmpty(value) ? undefined : requireString(value, label);
}

/**
 * Optional number with bounds.
 * @param {unknown} value Raw input.
 * @param {string} label Field name used in the error message.
 * @param {{ min?: number, max?: number, integer?: boolean }} [rules]
 * @returns {number | undefined}
 */
export function optionalNumber(value, label, { min, max, integer = false } = {}) {
  if (isEmpty(value)) return undefined;
  const number = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(number) || (integer && !Number.isInteger(number))) {
    throw new ToolError(`"${label}" deve ser um número${integer ? " inteiro" : ""}.`);
  }
  if (min !== undefined && number < min) throw new ToolError(`"${label}" deve ser no mínimo ${min}.`);
  if (max !== undefined && number > max) throw new ToolError(`"${label}" deve ser no máximo ${max}.`);
  return number;
}

/**
 * Required number with bounds.
 * @param {unknown} value Raw input.
 * @param {string} label Field name used in the error message.
 * @param {{ min?: number, max?: number, integer?: boolean }} [rules]
 * @returns {number}
 */
export function requireNumber(value, label, rules) {
  const number = optionalNumber(value, label, rules);
  if (number === undefined) throw new ToolError(`Informe "${label}".`);
  return number;
}

/**
 * Optional boolean.
 * @param {unknown} value Raw input.
 * @param {string} label Field name used in the error message.
 * @returns {boolean | undefined}
 */
export function optionalBoolean(value, label) {
  if (isEmpty(value)) return undefined;
  if (typeof value !== "boolean") throw new ToolError(`"${label}" deve ser verdadeiro ou falso.`);
  return value;
}

/**
 * Optional value that must be one of `allowed`.
 * @param {unknown} value Raw input.
 * @param {string} label Field name used in the error message.
 * @param {readonly string[]} allowed Accepted values.
 * @returns {string | undefined}
 */
export function optionalEnum(value, label, allowed) {
  if (isEmpty(value)) return undefined;
  if (!allowed.includes(value)) {
    throw new ToolError(`"${label}" deve ser um destes valores: ${allowed.join(", ")}.`);
  }
  return value;
}

/**
 * Required value that must be one of `allowed`.
 * @param {unknown} value Raw input.
 * @param {string} label Field name used in the error message.
 * @param {readonly string[]} allowed Accepted values.
 * @returns {string}
 */
export function requireEnum(value, label, allowed) {
  const result = optionalEnum(value, label, allowed);
  if (result === undefined) throw new ToolError(`Informe "${label}" (${allowed.join(", ")}).`);
  return result;
}

/**
 * A build: `{ slot: productId }` with only valid PC Builder slots.
 * @param {unknown} value Raw input (may be undefined).
 * @returns {Record<string, string>} Product id per slot, ids as strings.
 */
export function parseParts(value) {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new ToolError(
      `"parts" deve ser um objeto com o id do produto de cada posição (${BUILDER_CATEGORIES.join(", ")}).`,
    );
  }
  const parts = {};
  for (const [slot, id] of Object.entries(value)) {
    if (!BUILDER_CATEGORIES.includes(slot)) {
      throw new ToolError(
        `Posição desconhecida "${slot}". Use: ${BUILDER_CATEGORIES.map((s) => `${s} (${categoryLabel(s)})`).join(", ")}.`,
      );
    }
    if (isEmpty(id)) continue;
    if (typeof id !== "string" && typeof id !== "number") {
      throw new ToolError(`O id da posição "${slot}" deve ser um texto.`);
    }
    parts[slot] = String(id);
  }
  return parts;
}
