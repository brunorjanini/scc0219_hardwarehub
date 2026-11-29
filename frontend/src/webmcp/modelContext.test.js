import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/http";
import { CheckoutError } from "../utils/checkout";
import { ToolError, toolMessage } from "./errors";
import { getModelContext, registerTools } from "./modelContext";
import { getSnapshot, resetActivity } from "./ui/activity";

// Installs a fake modelContext on `document` or `navigator`
function install(target, overrides = {}) {
  const registered = [];
  const modelContext = {
    registerTool: vi.fn((tool, options) => {
      registered.push({ tool, options });
    }),
    ...overrides,
  };
  Object.defineProperty(target, "modelContext", { value: modelContext, configurable: true });
  return { modelContext, registered };
}

const tool = (name, execute) => ({
  name,
  title: name,
  description: `Tool ${name}`,
  inputSchema: { type: "object", properties: {} },
  annotations: { readOnlyHint: true },
  execute,
});

afterEach(() => {
  resetActivity();
  delete document.modelContext;
  delete navigator.modelContext;
  vi.restoreAllMocks();
});

describe("getModelContext", () => {
  it("is null without WebMCP", () => {
    expect(getModelContext()).toBeNull();
  });

  it("finds document.modelContext, and the older navigator.modelContext", () => {
    const old = install(navigator);
    expect(getModelContext()).toBe(old.modelContext);
    const current = install(document);
    expect(getModelContext()).toBe(current.modelContext);
  });
});

describe("registerTools", () => {
  it("registers nothing when the browser has no WebMCP", async () => {
    expect(await registerTools([tool("a", vi.fn())], () => ({}), new AbortController().signal)).toEqual([]);
  });

  it("passes the definition and the abort signal, and never sets exposedTo", async () => {
    const { registered } = install(document);
    const { signal } = new AbortController();
    const names = await registerTools([tool("a", vi.fn())], () => ({}), signal);

    expect(names).toEqual(["a"]);
    expect(registered[0].options).toEqual({ signal });
    expect(registered[0].tool).toMatchObject({ name: "a", annotations: { readOnlyHint: true } });
    expect(registered[0].options).not.toHaveProperty("exposedTo");
  });

  it("tells the browser registration is in progress when it supports waitForToolsUntil", async () => {
    const waitForToolsUntil = vi.fn();
    install(document, { waitForToolsUntil });
    await registerTools([tool("a", vi.fn())], () => ({}), new AbortController().signal);
    expect(waitForToolsUntil).toHaveBeenCalledWith(expect.any(Promise));
  });

  it("keeps registering the other tools when one fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    install(document, {
      registerTool: vi.fn((t) => {
        if (t.name === "bad") throw new Error("duplicate");
      }),
    });
    const names = await registerTools(
      [tool("good", vi.fn()), tool("bad", vi.fn())],
      () => ({}),
      new AbortController().signal,
    );
    expect(names).toEqual(["good"]);
    expect(warn).toHaveBeenCalled();
  });

  it("runs a tool with the latest context, so a stale copy is never used", async () => {
    const { registered } = install(document);
    let current = { user: "first" };
    const execute = vi.fn(async (input, ctx) => ({ input, user: ctx.user, latest: ctx.latest().user }));
    await registerTools([tool("a", execute)], () => current, new AbortController().signal);

    const run = registered[0].tool.execute;
    expect(await run({ q: 1 })).toEqual({ input: { q: 1 }, user: "first", latest: "first" });
    current = { user: "second" };
    expect((await run({})).user).toBe("second");
  });

  it("gives the tool a signal that aborts when the agent cancels, and a driver for the page", async () => {
    const { registered } = install(document);
    const execute = vi.fn(async () => "ok");
    await registerTools([tool("a", execute)], () => ({}), new AbortController().signal);
    const agent = new AbortController();
    await registered[0].tool.execute({}, { signal: agent.signal });

    const [, context, extra] = execute.mock.calls[0];
    expect(context.ui).toMatchObject({ visible: expect.any(Boolean), click: expect.any(Function) });
    expect(extra.signal.aborted).toBe(false);
    agent.abort();
    expect(extra.signal.aborted).toBe(true);
  });

  it("records every call in the activity log, with its outcome", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { registered } = install(document);
    await registerTools(
      [
        tool(
          "good",
          vi.fn(async () => "ok"),
        ),
        tool(
          "bad",
          vi.fn(async () => {
            throw new ToolError("faltou o id");
          }),
        ),
      ],
      () => ({}),
      new AbortController().signal,
    );
    await registered[0].tool.execute({ q: 1 });
    await expect(registered[1].tool.execute({})).rejects.toThrow("faltou o id");

    const [bad, good] = getSnapshot().entries;
    expect(good).toMatchObject({ tool: "good", status: "ok", input: '{"q":1}' });
    expect(bad).toMatchObject({ tool: "bad", status: "error", detail: "faltou o id" });
  });

  it("turns expected failures into messages the agent can read", async () => {
    const { registered } = install(document);
    await registerTools(
      [
        tool(
          "a",
          vi.fn(async () => {
            throw new ToolError("Informe o id");
          }),
        ),
      ],
      () => ({}),
      new AbortController().signal,
    );
    await expect(registered[0].tool.execute({})).rejects.toThrow("Informe o id");
  });

  it("hides unexpected errors behind a generic message and logs the real one", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { registered } = install(document);
    await registerTools(
      [
        tool(
          "a",
          vi.fn(async () => {
            throw new TypeError("secret detail");
          }),
        ),
      ],
      () => ({}),
      new AbortController().signal,
    );
    await expect(registered[0].tool.execute({})).rejects.toThrow(
      "Erro inesperado ao executar a ferramenta. Tente novamente.",
    );
    expect(error).toHaveBeenCalled();
  });
});

describe("toolMessage", () => {
  it("knows the errors a tool can raise on purpose", () => {
    expect(toolMessage(new ToolError("x"))).toBe("x");
    expect(toolMessage(new CheckoutError("sem estoque"))).toBe("sem estoque");
    expect(toolMessage(new ApiError("falhou", 0))).toMatch(/backend está rodando/);
    expect(toolMessage(new ApiError("falhou", 500))).toContain("500");
    expect(toolMessage(new Error("boom"))).toBeNull();
  });
});
