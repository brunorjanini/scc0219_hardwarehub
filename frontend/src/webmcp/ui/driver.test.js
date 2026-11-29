import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoppedError } from "../errors";
import { accessibleName, configureDriver, createDriver, findByName, resetDriver, runExclusive } from "./driver";

beforeEach(() => configureDriver({ delay: 0, caption: 0, typing: 0, timeout: 200, poll: 10 }));

afterEach(() => {
  resetDriver();
  document.body.innerHTML = "";
});

const html = (markup) => {
  document.body.innerHTML = markup;
};

describe("finding elements by accessible name", () => {
  it("uses aria-label first, then the label of a field, then the visible text", () => {
    html(`
      <button aria-label="Adicionar Ryzen ao carrinho">Adicionar</button>
      <label for="q">Quantidade <span> de Ryzen</span></label><input id="q" />
      <a href="/cart">  Esvaziar   carrinho </a>`);
    expect(findByName("Adicionar Ryzen ao carrinho")?.tagName).toBe("BUTTON");
    expect(findByName("Quantidade de Ryzen")?.id).toBe("q");
    expect(findByName("Esvaziar carrinho")?.tagName).toBe("A");
    expect(accessibleName(document.querySelector("button"))).toBe("Adicionar Ryzen ao carrinho");
  });

  it("accepts a pattern, searches only inside the given root and returns null when absent", () => {
    html(`<main><button>Escolher Processador</button></main><footer><button>Escolher Rodapé</button></footer>`);
    expect(findByName(/^Escolher /, document.querySelector("main"))?.textContent).toBe("Escolher Processador");
    expect(findByName("Escolher Rodapé", document.querySelector("main"))).toBeNull();
  });
});

describe("acting on the page", () => {
  it("clicks a button and shows the assistant's caption and cursor", async () => {
    html(`<button>Salvar</button>`);
    const onClick = vi.fn();
    document.querySelector("button").addEventListener("click", onClick);
    const ui = createDriver(new AbortController().signal);

    ui.say("Salvando o estoque");
    expect(await ui.click(document.querySelector("button"))).toBe(true);

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".wmcp-caption").textContent).toContain("Salvando o estoque");
    expect(document.querySelector(".wmcp-caption").hidden).toBe(false);
    expect(document.querySelector(".wmcp-overlay").classList.contains("is-pointing")).toBe(true);
    ui.done();
    expect(document.querySelector(".wmcp-caption").hidden).toBe(true);
    expect(document.querySelector(".wmcp-overlay").classList.contains("is-pointing")).toBe(false);
  });

  it("does not click a disabled button", async () => {
    html(`<button disabled>Salvar</button>`);
    const onClick = vi.fn();
    document.querySelector("button").addEventListener("click", onClick);
    expect(await createDriver(new AbortController().signal).click(document.querySelector("button"))).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("types in a way listeners (and React) can see, and picks select options", async () => {
    html(
      `<input id="a" type="search" /><select id="b"><option value="">Todas</option><option value="cpu">CPU</option></select>`,
    );
    const inputs = [];
    document.addEventListener("input", (e) => inputs.push(e.target.value));
    const changes = vi.fn();
    document.getElementById("b").addEventListener("change", changes);
    const ui = createDriver(new AbortController().signal);

    await ui.type(document.getElementById("a"), "ryzen");
    expect(document.getElementById("a").value).toBe("ryzen");
    expect(inputs.at(-1)).toBe("ryzen");

    expect(await ui.choose(document.getElementById("b"), "cpu")).toBe(true);
    expect(document.getElementById("b").value).toBe("cpu");
    expect(changes).toHaveBeenCalledTimes(1);
    expect(await ui.choose(document.getElementById("b"), "nao-existe")).toBe(false);
  });

  it("types a number in one go, so the page never sees half of it", async () => {
    html(`<input id="n" type="number" />`);
    const seen = [];
    document.addEventListener("input", (e) => seen.push(e.target.value));
    configureDriver({ delay: 5, typing: 1 });
    await createDriver(new AbortController().signal).type(document.getElementById("n"), "123");
    expect(seen).toEqual(["123"]);
  });

  it("ticks a checkbox only when it has to change", async () => {
    html(`<input id="c" type="checkbox" />`);
    const ui = createDriver(new AbortController().signal);
    await ui.toggle(document.getElementById("c"), true);
    expect(document.getElementById("c").checked).toBe(true);
    await ui.toggle(document.getElementById("c"), true);
    expect(document.getElementById("c").checked).toBe(true);
  });
});

describe("waiting", () => {
  it("returns what it finds once it shows up, and null when time runs out", async () => {
    const ui = createDriver(new AbortController().signal);
    setTimeout(() => html(`<p id="late">oi</p>`), 40);
    expect((await ui.waitFor(() => document.getElementById("late")))?.id).toBe("late");
    expect(await ui.waitFor(() => document.getElementById("never"), { timeout: 40 })).toBeNull();
  });

  it("stops with StoppedError as soon as the call is cancelled", async () => {
    const controller = new AbortController();
    const ui = createDriver(controller.signal);
    const waiting = ui.waitFor(() => false, { timeout: 5000 });
    controller.abort();
    await expect(waiting).rejects.toBeInstanceOf(StoppedError);
    await expect(createDriver(controller.signal).pause(10)).rejects.toThrow("interrompida");
  });

  it("the caption's Parar button stops the running calls", async () => {
    const { begin } = await import("./activity");
    const call = begin({ name: "x" }, {});
    createDriver(call.signal).say("Trabalhando");
    document.querySelector(".wmcp-caption button").click();
    expect(call.signal.aborted).toBe(true);
  });
});

describe("one flow at a time", () => {
  it("runs flows in order even when started together, and keeps going after a failure", async () => {
    const order = [];
    const slow = runExclusive(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      order.push("first");
    });
    const failing = runExclusive(async () => {
      order.push("second");
      throw new Error("boom");
    });
    const last = runExclusive(async () => order.push("third"));
    await slow;
    await expect(failing).rejects.toThrow("boom");
    await last;
    expect(order).toEqual(["first", "second", "third"]);
  });
});
