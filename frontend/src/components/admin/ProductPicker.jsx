import { useEffect, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { listProducts } from "../../api/products";
import { fetchProducts } from "../../utils/checkout";
import { formatPrice } from "../../utils/format";

// Escolhe produtos para um cupom. Os ids escolhidos vão em <input type="hidden"
// name="productIds">, então o <form> pai os lê com FormData. A busca NÃO é um submit:
// Enter nela só pesquisa, senão salvaria o cupom.
export default function ProductPicker({ selected, onChange }) {
    const [names, setNames] = useState({}); // id -> nome (null = produto removido)
    const [query, setQuery] = useState("");
    const [results, setResults] = useState([]);
    const [status, setStatus] = useState("");

     // Nomes dos ids já salvos (ao editar um cupom)
    const key = selected.join(",");
    useEffect(() => {
        if (!key) return undefined;
        let cancelled = false;
        fetchProducts(key.split(","))
            .then((found) => {
                if (cancelled) return;
                const next = Object.fromEntries(Object.entries(found).map(([id, p]) => [id, p?.name ?? null]));
                setNames((previous) => ({ ...previous, ...next }));
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [key]);

    async function search() {
        const text = query.trim();
        if (!text) return;
        try {
            const found = await listProducts({ search: text });
            const fresh = found.filter((p) => !selected.includes(String(p.id))).slice(0, 8);      setResults(fresh);
            setStatus(fresh.length === 1 ? "1 produto encontrado" : `${fresh.length} produtos encontrados`);
        } catch (error) {
            setStatus(error.message);
        }
    }
    function add(product) {
        setNames((previous) => ({ ...previous, [product.id]: product.name }));
        setResults((previous) => previous.filter((p) => p.id !== product.id));
        onChange([...selected, String(product.id)]);
        setStatus(`${product.name} adicionado`);
    }

    function remove(id) {
        onChange(selected.filter((item) => item !== id));
        setStatus(`${names[id] ?? `Produto ${id}`} removido`);
    }

    const label = (id) => (id in names ? (names[id] ?? `Produto removido (id ${id})`) : "Carregando...");

    return (
        <div className="admin-form-field">
            <label htmlFor="coupon-product-search">Buscar produto para limitar o cupom</label>
            <div className="admin-search">
                <input
                    id="coupon-product-search"
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") {
                            e.preventDefault();
                            search();
                        }
                    }}
                    placeholder="Nome do produto"
                />
                <button type="button" className="admin-icon-button" aria-label="Buscar produtos" onClick={search}>
                    <Search aria-hidden="true" />
                </button>
            </div>

            <p role="status" className="admin-field-hint">{status}</p>

            {results.length > 0 && (
                <ul aria-label="Resultados da busca">
                    {results.map((p) => (
                        <li key={p.id}>
                            {p.name} ({formatPrice(p.price)}){" "}
                            <button type="button" className="link-button secondary" onClick={() => add(p)}
                                aria-label={`Adicionar ${p.name}`}>
                                <Plus aria-hidden="true" /> Adicionar
                            </button>
                        </li>
                    ))}
                </ul>
            )}

            {selected.length > 0 && (
                <ul aria-label="Produtos do cupom">
                    {selected.map((id) => (
                        <li key={id}>
                            <input type="hidden" name="productIds" value={id} />
                            {label(id)}{" "}
                            <button type="button" className="admin-icon-button danger" onClick={() => remove(id)}
                                aria-label={`Remover ${label(id)}`}>
                                <X aria-hidden="true" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}