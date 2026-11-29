import { afterEach, describe, expect, it, vi } from "vitest";
import { begin, clear, end, getSnapshot, resetActivity, setToolCount, setVisible, stop, subscribe } from "./activity";

afterEach(() => resetActivity());

const tool = { name: "search_products", title: "Buscar produtos" };

describe("activity log", () => {
  it("adds a running entry and finishes it, newest first", () => {
    const first = begin(tool, { query: "ryzen" });
    expect(getSnapshot().running).toMatchObject({ id: first.id, title: "Buscar produtos" });
    expect(getSnapshot().entries[0]).toMatchObject({ status: "running", input: '{"query":"ryzen"}' });

    end(first.id, "ok");
    const second = begin({ name: "get_cart", title: "Ver carrinho" }, {});
    end(second.id, "error", "Carrinho indisponível");

    const [latest, older] = getSnapshot().entries;
    expect(latest).toMatchObject({ tool: "get_cart", status: "error", detail: "Carrinho indisponível", input: "" });
    expect(older.status).toBe("ok");
    expect(getSnapshot().running).toBeNull();
  });

  it("shortens a long input and keeps only the latest 30 calls", () => {
    const call = begin(tool, { query: "x".repeat(300) });
    expect(getSnapshot().entries[0].input.length).toBeLessThanOrEqual(80);
    end(call.id, "ok");
    for (let i = 0; i < 40; i += 1) end(begin(tool, {}).id, "ok");
    expect(getSnapshot().entries).toHaveLength(30);
  });

  it("keeps showing the other call while one of two finishes", () => {
    const a = begin({ name: "a", title: "A" }, {});
    const b = begin({ name: "b", title: "B" }, {});
    end(b.id, "ok");
    expect(getSnapshot().running).toMatchObject({ id: a.id });
    end(a.id, "ok");
    expect(getSnapshot().running).toBeNull();
  });

  it("stops every running call with the Parar signal", () => {
    const a = begin(tool, {});
    const b = begin(tool, {});
    stop();
    expect(a.signal.aborted && b.signal.aborted).toBe(true);
  });

  it("notifies subscribers with a new snapshot object on every change", () => {
    const listener = vi.fn();
    const unsubscribe = subscribe(listener);
    const before = getSnapshot();
    setToolCount(9);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getSnapshot()).not.toBe(before);
    expect(getSnapshot().toolCount).toBe(9);
    unsubscribe();
    clear();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("visible mode preference", () => {
  it("is on by default and remembers the user's choice", () => {
    expect(getSnapshot().visible).toBe(true);
    setVisible(false);
    expect(getSnapshot().visible).toBe(false);
    expect(localStorage.getItem("hardwarehub:webmcp-visible")).toBe("off");
    setVisible(true);
    expect(localStorage.getItem("hardwarehub:webmcp-visible")).toBe("on");
  });
});
