/**
 * @file Bridge to the browser's WebMCP API (`document.modelContext`).
 *
 * WebMCP is experimental and still changing, so everything that touches the
 * browser lives here: finding the API, registering tools and turning thrown
 * errors into messages the agent can read. In browsers without WebMCP the
 * functions do nothing and the store works normally.
 */
import { StoppedError, toolMessage } from "./errors";
import * as activity from "./ui/activity";
import { createDriver } from "./ui/driver";

/**
 * Finds the WebMCP entry point. Current Chrome exposes it on `document`;
 * older builds used `navigator`.
 * @returns {object | null} The modelContext object, or null when unsupported.
 */
export function getModelContext() {
  if (typeof document !== "undefined" && document.modelContext) return document.modelContext;
  if (typeof navigator !== "undefined" && navigator.modelContext) return navigator.modelContext;
  return null;
}

/**
 * One signal that aborts when any of the given ones does.
 * @param {...(AbortSignal | undefined)} signals Signals to combine.
 * @returns {AbortSignal}
 */
function mergeSignals(...signals) {
  const controller = new AbortController();
  for (const signal of signals) {
    if (!signal) continue;
    if (signal.aborted) {
      controller.abort();
      break;
    }
    signal.addEventListener("abort", () => controller.abort(), { once: true });
  }
  return controller.signal;
}

/**
 * Wraps a tool's `execute` so that the call is recorded in the activity log,
 * the tool gets a fresh context and a driver for the page (visible mode),
 * the user can stop it, and any failure reaches the agent as a readable message.
 * @param {object} tool Tool definition (see tools/index.js).
 * @param {() => object} getContext Returns the latest app context.
 * @returns {(input: object, extra?: { signal?: AbortSignal }) => Promise<unknown>}
 */
function bindExecute(tool, getContext) {
  return async (input, extra) => {
    const call = activity.begin(tool, input ?? {});
    // "Parar" in the panel and the agent's own cancellation both stop the call
    const signal = mergeSignals(call.signal, extra?.signal);
    const visible = activity.getSnapshot().visible;
    const driver = createDriver(signal);
    try {
      if (visible) driver.say(`${tool.title ?? tool.name}…`);
      const context = { ...getContext(), latest: getContext, ui: { visible, ...driver } };
      const result = await tool.execute(input ?? {}, context, { ...extra, signal });
      activity.end(call.id, "ok");
      return result;
    } catch (error) {
      const message = toolMessage(error);
      activity.end(call.id, error instanceof StoppedError ? "stopped" : "error", message ?? "Erro inesperado");
      if (message) throw new Error(message, { cause: error });
      console.error(`[webmcp] ${tool.name} failed`, error);
      throw new Error("Erro inesperado ao executar a ferramenta. Tente novamente.", { cause: error });
    } finally {
      if (visible) driver.done();
    }
  };
}

/**
 * Registers tools with the browser. They are removed again when `signal`
 * aborts. Tools are same-origin only (no `exposedTo`), so other sites
 * embedded in the page cannot use them.
 * @param {object[]} tools Tool definitions.
 * @param {() => object} getContext Returns the latest app context.
 * @param {AbortSignal} signal Unregisters every tool when aborted.
 * @returns {Promise<string[]>} Names of the tools that were registered.
 */
export async function registerTools(tools, getContext, signal) {
  const modelContext = getModelContext();
  if (!modelContext) return [];

  // `async` turns a synchronous throw (such as a duplicate name) into a
  // rejection of that one tool, so the others are still registered
  const registration = Promise.allSettled(
    tools.map(async (tool) =>
      modelContext.registerTool(
        {
          name: tool.name,
          title: tool.title,
          description: tool.description,
          inputSchema: tool.inputSchema,
          annotations: tool.annotations,
          execute: bindExecute(tool, getContext),
        },
        { signal },
      ),
    ),
  );
  // Tells agents (Chrome 160+) that the page is still registering tools
  modelContext.waitForToolsUntil?.(registration);

  const results = await registration;
  const names = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") names.push(tools[index].name);
    else console.warn(`[webmcp] could not register ${tools[index].name}`, result.reason);
  });
  return names;
}
