// A tiny signal that tells the open page "store data changed outside of you".
// The WebMCP assistant dispatches it after it creates, edits or deletes
// products, and usePagedList listens to it, so product lists on screen
// reload by themselves instead of showing stale rows.

// Name of the window event
export const DATA_CHANGED_EVENT = "hardwarehub:data-changed";

// Announces that products (or other listed data) changed
export function notifyDataChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(DATA_CHANGED_EVENT));
}
