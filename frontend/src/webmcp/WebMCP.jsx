/**
 * @file Exposes the store to in-browser AI agents through WebMCP.
 *
 * Mount it once, inside the auth and cart providers, next to the router:
 *
 *   <WebMCP router={router} />
 *
 * It registers the tools of the current role with `document.modelContext`
 * (when the browser has it) and re-registers them when the user logs in or
 * out. It renders the "Assistente de IA" panel and, when an agent asks for
 * something the user must approve, the confirmation dialog.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import ConfirmDialog from "../components/ConfirmDialog";
import { useAuth } from "../contexts/useAuth";
import { useCart } from "../contexts/useCart";
import AgentPanel from "./AgentPanel";
import { ToolError } from "./errors";
import { getModelContext, registerTools } from "./modelContext";
import { roleOf, toolsForRole } from "./tools";
import { setToolCount } from "./ui/activity";

/**
 * @param {{ router: { navigate: Function, state: { location: { pathname: string, search: string } } } }} props
 * `router` is the object returned by createBrowserRouter.
 * @returns {JSX.Element} The assistant panel and, when needed, the approval dialog.
 */
export default function WebMCP({ router }) {
  const { user } = useAuth();
  const cart = useCart();
  const role = roleOf(user);

  const [approval, setApproval] = useState(null);
  const pending = useRef(null);
  const latest = useRef(null);

  // Tool calls read the newest user, cart and router, never a stale copy
  useEffect(() => {
    latest.current = {
      user,
      role,
      cart,
      navigate: (path, options) => router.navigate(path, options),
      currentPath: () => router.state.location.pathname + router.state.location.search,
    };
  });

  /**
   * Asks the user to approve an action an agent wants to take.
   * @param {{ title: string, lines: string[], confirmLabel: string, signal?: AbortSignal }} request
   * @returns {Promise<boolean>} True when the user confirmed.
   */
  const approve = useCallback(
    (request) =>
      new Promise((resolve, reject) => {
        if (pending.current) {
          reject(new ToolError("Já existe uma confirmação aberta na tela. Aguarde o usuário responder."));
          return;
        }
        const finish = (answer) => {
          request.signal?.removeEventListener("abort", onAbort);
          pending.current = null;
          setApproval(null);
          resolve(answer);
        };
        const onAbort = () => finish(false);
        request.signal?.addEventListener("abort", onAbort, { once: true });
        pending.current = finish;
        setApproval({ ...request, finish });
      }),
    [],
  );

  // Register the tools of the current role; they go away on logout or unmount
  useEffect(() => {
    if (!getModelContext()) return undefined;
    const controller = new AbortController();
    registerTools(toolsForRole(role), () => ({ ...latest.current, approve }), controller.signal).then((names) =>
      setToolCount(controller.signal.aborted ? 0 : names.length),
    );
    return () => {
      controller.abort();
      setToolCount(0);
    };
  }, [role, approve]);

  return (
    <>
      <AgentPanel />
      {approval && (
        <ConfirmDialog
          title={approval.title}
          confirmLabel={approval.confirmLabel}
          onConfirm={() => approval.finish(true)}
          onCancel={() => approval.finish(false)}
        >
          {approval.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </ConfirmDialog>
      )}
    </>
  );
}
