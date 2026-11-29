import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AgentPanel from "./AgentPanel";
import { begin, end, getSnapshot, resetActivity, setToolCount } from "./ui/activity";

beforeEach(() => resetActivity());
afterEach(() => resetActivity());

const openPanel = async (user) => {
  await user.click(screen.getByRole("button", { name: /Assistente de IA/ }));
  return screen.getByRole("region", { name: "Atividade do assistente" });
};

describe("AgentPanel", () => {
  it("is a closed button until the user opens it", async () => {
    const user = userEvent.setup();
    render(<AgentPanel />);
    const pill = screen.getByRole("button", { name: /Assistente de IA/ });
    expect(pill).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: "Atividade do assistente" })).not.toBeInTheDocument();

    await user.click(pill);
    expect(pill).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: "Atividade do assistente" })).toBeInTheDocument();
  });

  it("says how many tools agents can use", async () => {
    const user = userEvent.setup();
    render(<AgentPanel />);
    act(() => setToolCount(18));
    expect(within(await openPanel(user)).getByText(/18 ferramentas disponíveis/)).toBeInTheDocument();
    act(() => setToolCount(1));
    expect(screen.getByText(/1 ferramenta disponível/)).toBeInTheDocument();
  });

  it("lists what the assistant did, with the outcome in words and not only an icon", async () => {
    const user = userEvent.setup();
    render(<AgentPanel />);
    const panel = await openPanel(user);
    expect(within(panel).getByText("Nenhuma ação ainda.")).toBeInTheDocument();

    act(() => {
      end(begin({ name: "get_cart", title: "Ver carrinho" }, {}).id, "ok");
      end(
        begin({ name: "add_to_cart", title: "Adicionar ao carrinho" }, { items: [{ productId: "13" }] }).id,
        "error",
        "Sem estoque",
      );
    });

    const items = within(panel).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Adicionar ao carrinho");
    expect(items[0]).toHaveTextContent("com erro");
    expect(items[0]).toHaveTextContent("Sem estoque");
    expect(items[0]).toHaveTextContent('{"items":[{"productId":"13"}]}');
    expect(items[1]).toHaveTextContent("Ver carrinho");
    expect(items[1]).toHaveTextContent("concluída");
  });

  it("switches visible mode on and off, and remembers it", async () => {
    const user = userEvent.setup();
    render(<AgentPanel />);
    const panel = await openPanel(user);
    const toggle = within(panel).getByRole("checkbox", { name: "Mostrar as ações na tela" });
    expect(toggle).toBeChecked();

    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(getSnapshot().visible).toBe(false);
    expect(localStorage.getItem("hardwarehub:webmcp-visible")).toBe("off");
  });

  it("shows Parar only while something runs, and it stops the call", async () => {
    const user = userEvent.setup();
    render(<AgentPanel />);
    const panel = await openPanel(user);
    expect(within(panel).queryByRole("button", { name: "Parar" })).not.toBeInTheDocument();

    let call;
    act(() => {
      call = begin({ name: "add_to_cart", title: "Adicionar ao carrinho" }, {});
    });
    expect(within(panel).getByText(/em andamento/)).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "Parar" }));
    expect(call.signal.aborted).toBe(true);
  });

  it("clears the log", async () => {
    const user = userEvent.setup();
    render(<AgentPanel />);
    const panel = await openPanel(user);
    act(() => end(begin({ name: "a", title: "A" }, {}).id, "ok"));
    await user.click(within(panel).getByRole("button", { name: "Limpar" }));
    expect(within(panel).getByText("Nenhuma ação ainda.")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Limpar" })).toBeDisabled();
  });
});
