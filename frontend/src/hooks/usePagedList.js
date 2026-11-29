import { useEffect, useState } from "react";
import { DATA_CHANGED_EVENT } from "../utils/dataChanged";

// Loads a list with `fetcher(filters)` and reloads when the filters
// change, or when `reloadKey` changes (admin lists bump it after editing
// or deleting). `fetcher` must be a stable function (an API module export).
// Returns { data, items, pages, loading, error }. Paginated and plain
// responses from json-server are normalised to the same shape.
// While reloading, the previous `data` is kept, so a table can stay on
// screen (and keep keyboard focus) until the new rows arrive.
export function usePagedList(fetcher, filters, reloadKey = 0) {
  // Filters are compared by value, so callers may pass a new object each render
  const filtersKey = JSON.stringify(filters ?? {});

  // Bumped when store data changes outside this page (the WebMCP assistant
  // edits products), so the list on screen reloads instead of going stale
  const [externalChanges, setExternalChanges] = useState(0);
  useEffect(() => {
    const onChange = () => setExternalChanges((count) => count + 1);
    window.addEventListener(DATA_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, onChange);
  }, []);

  const key = `${filtersKey}#${reloadKey}.${externalChanges}`;
  const [state, setState] = useState({ key: null, data: [], items: 0, pages: 0, error: "" });

  useEffect(() => {
    let cancelled = false;

    fetcher(JSON.parse(filtersKey))
      .then((result) => {
        if (cancelled) return;
        const page = Array.isArray(result) ? { data: result, items: result.length, pages: 1 } : result;
        setState({ key, data: page.data, items: page.items, pages: page.pages, error: "" });
      })
      .catch((error) => {
        if (cancelled) return;
        setState({ key, data: [], items: 0, pages: 0, error: error.message });
      });

    return () => {
      cancelled = true;
    };
  }, [fetcher, key, filtersKey]);

  return { ...state, loading: state.key !== key };
}
