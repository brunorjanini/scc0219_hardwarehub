import "../components/admin/AdminPage.css";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { ChevronLeft } from "lucide-react";
import TopBar from "../components/admin/TopBar";
import Field from "../components/admin/AdminField";
import ProductPicker from "../components/admin/ProductPicker";
import { FORM_ERROR_ID } from "../components/admin/adminFormErrors";
import { createCoupon, findCouponsByCode, getCoupon, updateCoupon } from "../api/coupons";
import { sameId } from "../api/http";
import { CATEGORIES } from "../utils/categories";
import {
  COUPON_TYPES,
  readCouponForm,
  scopeText,
  toCouponFormValues,
  toCouponRecord,
  validateCouponForm,
} from "../utils/couponForm.js";

function useCoupon(id) {
  const [state, setState] = useState({ id: null, coupon: null, error: null });

  useEffect(() => {
    if (id === undefined) return undefined;
    let cancelled = false;
    getCoupon(id)
      .then((coupon) => {
        if (!cancelled) setState({ id, coupon, error: null });
      })
      .catch((error) => {
        if (!cancelled) setState({ id, coupon: null, error });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (id === undefined) return { coupon: null, loading: false, error: null };
  return { ...state, loading: state.id !== id };
}

async function findConflict(code, selfId) {
  const matches = await findCouponsByCode(code);
  const duplicate = matches.some((item) => !sameId(item.id, selfId));
  if (duplicate) {
    return { field: "code", message: "Já existe um cupom cadastrado com este código" };
  }
  return null;
}

function CouponForm({ coupon, backPath }) {
  const isNew = !coupon;
  const navigate = useNavigate();
  const initial = toCouponFormValues(coupon);

  const [categories, setCategories] = useState(initial.categories);
  const [productIds, setProductIds] = useState(initial.productIds);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  function fail(problem) {
    setError(problem);
    if (problem.field) document.getElementById(problem.field)?.focus();
  }

  function toggleCategory(slug) {
    setCategories((prev) => (prev.includes(slug) ? prev.filter((item) => item !== slug) : [...prev, slug]));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (saving) return;

    const values = readCouponForm(new FormData(e.currentTarget));
    // Garante que os estados controlados prevaleçam na validação e na montagem do registro
    values.categories = categories;
    values.productIds = productIds;

    const problem = validateCouponForm(values);
    if (problem) {
      fail(problem);
      return;
    }

    setError(null);
    setSaving(true);
    try {
      const conflict = await findConflict(values.code, coupon?.id);
      if (conflict) {
        fail(conflict);
        setSaving(false);
        return;
      }

      const record = toCouponRecord(values);
      const saved = isNew ? await createCoupon(record) : await updateCoupon(coupon.id, record);

      const notice = isNew
        ? `Cupom “${saved.code}” foi cadastrado.`
        : `Cupom “${saved.code}” foi atualizado.`;
      navigate(backPath, { state: { notice } });
    } catch (requestError) {
      setError({ field: "", message: requestError.message });
      setSaving(false);
    }
  }

  return (
    <form
      className="admin-form"
      onSubmit={handleSubmit}
      noValidate
      autoComplete="off"
      aria-label={isNew ? "Novo cupom" : "Editar cupom"}
    >
      <div className="admin-form-main">
        <section className="admin-box" aria-labelledby="coupon-data-title">
          <h2 id="coupon-data-title" className="admin-box-title">
            Dados do cupom
          </h2>

          <div className="admin-form-grid">
            <Field
              id="code"
              label="Código"
              hint="3 a 20 caracteres: letras, números, hífen ou sublinhado."
              error={error}
              defaultValue={initial.code}
            />

            <div className="admin-field">
              <label htmlFor="type">Tipo</label>
              <select id="type" name="type" defaultValue={initial.type}>
                {COUPON_TYPES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {error?.field === "type" && (
                <p className="admin-field-error" role="alert">
                  {error.message}
                </p>
              )}
            </div>

            <Field
              id="value"
              label="Valor"
              type="number"
              step="any"
              error={error}
              defaultValue={initial.value}
            />

            <Field
              id="minSubtotal"
              label="Pedido mínimo (R$)"
              type="number"
              step="any"
              error={error}
              defaultValue={initial.minSubtotal}
            />

            <Field
              id="maxUses"
              label="Usos máximos"
              type="number"
              step="1"
              min="1"
              hint="Deixe em branco para uso ilimitado."
              error={error}
              defaultValue={initial.maxUses}
            />

            <Field
              id="expiresAt"
              label="Validade"
              type="date"
              hint="Válido até o fim do dia selecionado. Limpe para remover a validade."
              error={error}
              defaultValue={initial.expiresAt}
            />
          </div>

          <div className="admin-field">
            <label className="admin-checkbox">
              <input id="active" name="active" type="checkbox" defaultChecked={initial.active} />
              <span>Ativo</span>
            </label>
          </div>
        </section>

        <fieldset className="admin-box">
          <legend>Onde este cupom vale</legend>
          <p className="admin-box-hint">Deixe tudo vazio para valer em todo o carrinho.</p>

          <div className="admin-field">
            <span className="admin-field-label">Categorias</span>
            <div className="admin-checkbox-grid">
              {CATEGORIES.map((category) => (
                <label key={category.slug} className="admin-checkbox">
                  <input
                    type="checkbox"
                    name="categories"
                    value={category.slug}
                    checked={categories.includes(category.slug)}
                    onChange={() => toggleCategory(category.slug)}
                  />
                  <span>{category.label ?? category.name ?? category.slug}</span>
                </label>
              ))}
            </div>
            {error?.field === "categories" && (
              <p className="admin-field-error" role="alert">
                {error.message}
              </p>
            )}
          </div>

          <ProductPicker selected={productIds} onChange={setProductIds} />

          <p className="admin-box-hint" role="status">
            Vale para: <strong>{scopeText({ productIds, categories })}</strong>
          </p>
        </fieldset>
      </div>

      <div className="admin-form-side">
        {!isNew && (
          <section className="admin-box" aria-labelledby="coupon-meta-title">
            <h2 id="coupon-meta-title" className="admin-box-title">
              Detalhes do cupom
            </h2>
            <p className="admin-box-hint">ID {coupon.id}</p>
            <p className="admin-box-hint">Usos contabilizados: {coupon.used ?? 0}</p>
          </section>
        )}

        <div className="admin-box">
          {error && (
            <p id={FORM_ERROR_ID} className="admin-form-error" role="alert">
              {error.message}
            </p>
          )}
          <div className="admin-form-actions">
            <button type="submit" className="link-button" disabled={saving}>
              {saving ? "Salvando..." : isNew ? "Cadastrar cupom" : "Salvar alterações"}
            </button>
            <Link to={backPath} className="link-button secondary">
              Cancelar
            </Link>
          </div>
        </div>
      </div>
    </form>
  );
}

export default function AdminCouponForm() {
  const { id } = useParams();
  const location = useLocation();
  const { coupon, loading, error } = useCoupon(id);
  const isNew = id === undefined;

  const back = location.state?.back;
  const backPath = `/admin/coupons${typeof back === "string" && back.startsWith("?") ? back : ""}`;

  let content;
  if (loading) {
    content = (
      <p className="page-message" role="status">
        Carregando...
      </p>
    );
  } else if (error) {
    content = (
      <div className="page-message error admin-message" role="alert">
        <p>{error.status === 404 ? "Cupom não encontrado." : error.message}</p>
        <Link to={backPath} className="link-button secondary">
          Voltar para a lista
        </Link>
      </div>
    );
  } else {
    content = <CouponForm key={id ?? "new"} coupon={coupon} backPath={backPath} />;
  }

  return (
    <div className="admin-page">
      <TopBar title="Cupons" />
      <div className="admin-content">
        <div>
          <Link to={backPath} className="admin-back-link">
            <ChevronLeft aria-hidden="true" />
            Voltar para a lista
          </Link>
          <h1 className="admin-title">{isNew ? "Novo cupom" : "Editar cupom"}</h1>
          {coupon && <p className="admin-subtitle">{coupon.code}</p>}
        </div>
        {content}
      </div>
    </div>
  );
}