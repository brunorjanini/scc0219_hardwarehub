import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
//import userEvent from "@testing-library/user-event";
import OrderLines from "./OrderLines"

const LINES = [
  { productId: "13", name: "GeForce RTX 4070 SUPER 12GB", price: 4299.9, quantity: 1 },
  { productId: "25", name: "Teclado Mecânico K75 RGB", price: 449.9, quantity: 1 },
];

describe("OrderLines", () => {
  it("shows subtotal, discount and total when there is a discount", () => {
    render(
      <OrderLines
        lines={LINES.map((l) => ({ ...l, withCoupon: l.productId === "13" }))}
        subtotal={4749.8}
        discount={429.99}
        couponCode="GPU10"
        total={4319.81}
      />,
    );

    expect(screen.getByRole("rowheader", { name: "Subtotal" })).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: "Desconto (GPU10)" })).toBeInTheDocument();
    expect(screen.getByText(/429,99/)).toBeInTheDocument();
    expect(screen.getByText("(com cupom)")).toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: "Total" })).toBeInTheDocument();
  });

  it("looks like before when there is no discount (old orders)", () => {
    render(<OrderLines lines={LINES} total={4749.8} />);

    expect(screen.queryByRole("rowheader", { name: "Subtotal" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Desconto/)).not.toBeInTheDocument();
    expect(screen.queryByText("(com cupom)")).not.toBeInTheDocument();
    expect(screen.getByRole("rowheader", { name: "Total" })).toBeInTheDocument();
  });
});