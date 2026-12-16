import "./OrderLines.css";
import { formatPrice } from "../../utils/format";

// Itens e total de um pedido (resumo do checkout e confirmação).
// `lines` são [{ productId, name, price, quantity, withCoupon? }].
// Com `discount > 0` mostra Subtotal e Desconto antes do Total.
export default function OrderLines({
  lines, total, subtotal, discount = 0, couponCode, caption = "Itens do pedido",
}) {
  const hasDiscount = Number(discount) > 0;
  return (
    <table className="order-lines">
      <caption className="visually-hidden">{caption}</caption>
      <thead className="visually-hidden">
        <tr>
          <th scope="col">Produto</th>
          <th scope="col">Quantidade</th>
          <th scope="col">Subtotal</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.productId}>
            <th scope="row" className="order-lines-name">
              {line.name}
              {line.withCoupon && <span className="order-lines-tag"> (com cupom)</span>}
            </th>
            <td className="order-lines-quantity">{line.quantity}×</td>
            <td className="order-lines-price">{formatPrice(line.price * line.quantity)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        {hasDiscount && (
          <>
            <tr className="order-lines-extra">
              <th scope="row" colSpan={2}>Subtotal</th>
              <td className="order-lines-price">{formatPrice(subtotal)}</td>
            </tr>
            <tr className="order-lines-extra">
              <th scope="row" colSpan={2}>Desconto{couponCode ? ` (${couponCode})` : ""}</th>
              <td className="order-lines-price">−{formatPrice(discount)}</td>
            </tr>
          </>
        )}
        <tr>
          <th scope="row" colSpan={2}>Total</th>
          <td className="order-lines-price">{formatPrice(total)}</td>
        </tr>
      </tfoot>
    </table>
  );
}