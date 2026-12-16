import "../components/admin/AdminPage.css";
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router";
import { Ban, CheckCircle2, Clock, Hourglass, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import TopBar from "../components/admin/TopBar";
import AdminNotice from "../components/admin/AdminNotice";
import AdminPagination from "../components/admin/AdminPagination";
import ConfirmDialog from "../components/ConfirmDialog";
import { usePagedList } from "../hooks/usePagedList";
import { useNavigationNotice } from "../hooks/useNavigationNotice";
import { useConfirmDelete } from "../hooks/useConfirmDelete";
import { deleteCoupon, listCoupons } from "../api/coupons";
import { couponStatus, scopeText } from "../utils/couponForm";
import { formatPrice } from "../utils/format";

function parseCouponParams(searchParams) {
  const q = (searchParams.get("q") ?? "").trim();
  const rawPage = Number.parseInt(searchParams.get("page") ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  return { q, page };
}

function toCouponSearch({ q = "", page = 1 } = {}) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  const str = params.toString();
  return str ? `?${str}` : "";
}

function toCouponFilters({ q, page }) {
  return {
    search: q || undefined,
    page,
    perPage: 10,
  };
}

function formatDiscount(coupon) {
  if (coupon.type === "percent") {
    return `${coupon.value}%`;
  }
  return formatPrice(coupon.value);
}

function formatValidity(expiresAt) {
  if (!expiresAt) return "Sem validade";
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return "Sem validade";
  return date.toLocaleDateString("pt-BR");
}

function StatusBadge({ coupon }) {
  const status = couponStatus(coupon);

  if (status === "expired") {
    return (
      <span className="admin-status expired">
        <Clock aria-hidden="true" />
        Expirado
      </span>
    );
  }
  if (status === "exhausted") {
    return (
      <span className="admin-status exhausted">
        <Hourglass aria-hidden="true" />
        Esgotado
      </span>
    );
  }
  if (status === "inactive") {
    return (
      <span className="admin-status inactive">
        <Ban aria-hidden="true" />
        Inativo
      </span>
    );
  }
  return (
    <span className="admin-status active">
      <CheckCircle2 aria-hidden="true" />
      Ativo
    </span>
  );
}

export default function AdminCoupons() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const filters = useMemo(() => parseCouponParams(searchParams), [searchParams]);

  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((n) => n + 1);
  const list = usePagedList(listCoupons, toCouponFilters(filters), reloadKey);
  const [notice, setNotice] = useNavigationNotice();

  const titleRef = useRef(null);
  const deletion = useConfirmDelete({
    focusRef: titleRef,
    remove: (coupon) => deleteCoupon(coupon.id),
    onDeleted: (coupon) => {
      setNotice({ text: `Cupom “${coupon.code}” excluído.`, tone: "success" });
      if (list.data.length === 1 && filters.page > 1) {
        setSearchParams(toCouponSearch({ ...filters, page: filters.page - 1 }));
      }
      reload();
    },
  });

  function handleSearch(e) {
    e.preventDefault();
    const q = (new FormData(e.currentTarget).get("q") ?? "").toString().trim();
    setSearchParams(toCouponSearch({ q, page: 1 }));
  }

  const pagePath = (page) => `/admin/coupons${toCouponSearch({ ...filters, page })}`;
  const backState = { back: location.search };
  const showTable = list.data.length > 0 && !list.error;

  let content;
  if (list.error) {
    content = (
      <div className="page-message error admin-message" role="alert">
        <p>{list.error}</p>
        <button type="button" className="link-button secondary" onClick={reload}>
          Tentar novamente
        </button>
      </div>
    );
  } else if (list.loading && !showTable) {
    content = (
      <p className="page-message" role="status">
        Carregando...
      </p>
    );
  } else if (!showTable) {
    content = (
      <div className="page-message admin-message">
        <p>{filters.q ? `Nenhum cupom encontrado para “${filters.q}”.` : "Nenhum cupom cadastrado."}</p>
      </div>
    );
  } else {
    content = (
      <div className="admin-table-wrapper">
        <table className="admin-table admin-coupons-table" aria-busy={list.loading}>
          <caption className="visually-hidden">Lista de cupons de desconto</caption>
          <thead>
            <tr>
              <th scope="col">Código</th>
              <th scope="col">Desconto</th>
              <th scope="col">Vale para</th>
              <th scope="col">Usos</th>
              <th scope="col">Validade</th>
              <th scope="col">Situação</th>
              <th scope="col">
                <span className="visually-hidden">Ações</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {list.data.map((coupon) => {
              const maxLabel = coupon.maxUses != null ? coupon.maxUses : "∞";
              const usedCount = coupon.used ?? 0;
              return (
                <tr key={coupon.id}>
                  <th scope="row">
                    <span className="admin-product-name">{coupon.code}</span>
                    <span className="admin-product-meta">ID {coupon.id}</span>
                  </th>
                  <td>{formatDiscount(coupon)}</td>
                  <td>{scopeText(coupon)}</td>
                  <td>{`${usedCount} / ${maxLabel}`}</td>
                  <td>{formatValidity(coupon.expiresAt)}</td>
                  <td>
                    <StatusBadge coupon={coupon} />
                  </td>
                  <td>
                    <div className="admin-row-actions">
                      <Link
                        to={`/admin/coupons/${encodeURIComponent(coupon.id)}`}
                        state={backState}
                        className="admin-icon-button"
                        aria-label={`Editar cupom ${coupon.code}`}
                      >
                        <Pencil aria-hidden="true" />
                      </Link>
                      <button
                        type="button"
                        className="admin-icon-button danger"
                        aria-label={`Excluir cupom ${coupon.code}`}
                        onClick={() => deletion.open(coupon)}
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <TopBar title="Cupons" />

      <div className="admin-content">
        <div className="admin-title-row">
          <div>
            <h1 ref={titleRef} tabIndex={-1} className="admin-title">
              Cupons
            </h1>
            <p className="admin-subtitle">Gerencie cupons de desconto, validade, limites de uso e escopo.</p>
          </div>
          <Link to="/admin/coupons/new" state={backState} className="link-button">
            <Plus aria-hidden="true" />
            Novo cupom
          </Link>
        </div>

        <AdminNotice notice={notice} onClose={() => setNotice({ text: "", tone: "success" })} />

        <form
          key={filters.q}
          className="admin-filters"
          role="search"
          aria-label="Buscar cupons"
          onSubmit={handleSearch}
        >
          <div className="admin-field admin-field-grow">
            <label htmlFor="admin-q">Buscar por código</label>
            <div className="admin-search">
              <input
                id="admin-q"
                name="q"
                type="search"
                defaultValue={filters.q}
                placeholder="Ex.: GPU10, BEMVINDO10"
              />
              <button type="submit" className="admin-icon-button" aria-label="Aplicar busca">
                <Search aria-hidden="true" />
              </button>
            </div>
          </div>
        </form>

        <div className="admin-summary">
          <p className="admin-chip info" role="status">
            {list.loading ? "Carregando..." : `${list.items} ${list.items === 1 ? "cupom" : "cupons"}`}
          </p>
          {filters.q && (
            <Link to="/admin/coupons" className="admin-chip">
              <X aria-hidden="true" />
              Limpar busca
            </Link>
          )}
        </div>

        {content}

        {showTable && <AdminPagination page={filters.page} pages={list.pages} items={list.items} pathFor={pagePath} />}
      </div>

      {deletion.target && (
        <ConfirmDialog
          title={`Excluir cupom “${deletion.target.code}”?`}
          busy={deletion.busy}
          error={deletion.error}
          onConfirm={deletion.confirm}
          onCancel={deletion.cancel}
        >
          <p>O cupom deixará de poder ser aplicado em novas compras.</p>
          <p>Essa ação não pode ser desfeita.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}