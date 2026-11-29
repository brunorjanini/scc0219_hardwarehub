/**
 * @file Errors raised by WebMCP tools and the conversion of any error into a
 * message the agent can read and act on.
 */
import { ApiError } from "../api/http";
import { CheckoutError } from "../utils/checkout";

/**
 * An expected failure (invalid input, product not found, rule not met).
 * Its message is returned to the agent as is, so it must say what to fix.
 */
export class ToolError extends Error {
  /** @param {string} message Explanation the agent can use to retry. */
  constructor(message) {
    super(message);
    this.name = "ToolError";
  }
}

/** The user pressed "Parar" (or the agent cancelled) while a tool was running. */
export class StoppedError extends ToolError {
  constructor() {
    super("A ação foi interrompida pelo usuário.");
    this.name = "StoppedError";
  }
}

/**
 * Turns an error thrown inside a tool into a message for the agent.
 * @param {unknown} error Anything a tool can throw.
 * @returns {string | null} The message, or null for unexpected errors
 * (those are logged and replaced by a generic message by the caller).
 */
export function toolMessage(error) {
  if (error instanceof ToolError || error instanceof CheckoutError) return error.message;
  if (error instanceof ApiError) {
    return error.status === 0
      ? "Não foi possível conectar à API da loja. Verifique se o backend está rodando."
      : `A API da loja respondeu com erro (${error.status}).`;
  }
  return null;
}
