/**
 * @file The "Assistente de IA" button and its log: shows that tools are
 * available, lists what the assistant did, lets the user switch visible mode
 * on or off and stop a running action.
 */
import "./ui/agent.css";
import { useState, useSyncExternalStore } from "react";
import { Bot, Check, LoaderCircle, X } from "lucide-react";
import { clear, getSnapshot, setVisible, stop, subscribe } from "./ui/activity";

/** Icon of a log entry by status. */
const STATUS_ICONS = { running: LoaderCircle, ok: Check, error: X, stopped: X };

/** Accessible text of a log entry by status. */
const STATUS_LABELS = { running: "em andamento", ok: "concluída", error: "com erro", stopped: "interrompida" };

/**
 * Floating button that opens the activity log of the assistant.
 * @returns {JSX.Element}
 */
export default function AgentPanel() {
  const { visible, toolCount, running, entries } = useSyncExternalStore(subscribe, getSnapshot);
  const [open, setOpen] = useState(false);

  return (
    <div className="wmcp-panel">
      {open && (
        <section className="wmcp-panel-body" aria-label="Atividade do assistente">
          <h2>Assistente de IA</h2>
          <p>
            {toolCount} {toolCount === 1 ? "ferramenta disponível" : "ferramentas disponíveis"} para agentes neste
            navegador.
          </p>

          <label className="wmcp-switch">
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
            Mostrar as ações na tela
          </label>

          <ol className="wmcp-log" aria-live="polite">
            {entries.length === 0 && <li className="wmcp-log-empty">Nenhuma ação ainda.</li>}
            {entries.map((entry) => {
              const Icon = STATUS_ICONS[entry.status];
              return (
                <li key={entry.id} data-status={entry.status}>
                  <Icon aria-hidden="true" className={entry.status === "running" ? "wmcp-spin" : undefined} />
                  <span>
                    {entry.title} <span className="visually-hidden">({STATUS_LABELS[entry.status]})</span>
                    {entry.input && <small>{entry.input}</small>}
                    {entry.detail && <small>{entry.detail}</small>}
                  </span>
                  <time dateTime={new Date(entry.at).toISOString()}>
                    {new Date(entry.at).toLocaleTimeString("pt-BR")}
                  </time>
                </li>
              );
            })}
          </ol>

          <div className="wmcp-panel-actions">
            <button type="button" onClick={clear} disabled={entries.length === 0}>
              Limpar
            </button>
            {running && (
              <button type="button" className="is-danger" onClick={stop}>
                Parar
              </button>
            )}
          </div>
        </section>
      )}

      <button type="button" className="wmcp-pill" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Bot aria-hidden="true" />
        Assistente de IA
        {running ? (
          <LoaderCircle aria-hidden="true" className="wmcp-spin" />
        ) : (
          <span className="wmcp-dot" aria-hidden="true" />
        )}
      </button>
    </div>
  );
}
