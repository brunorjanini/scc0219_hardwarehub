/**
 * @file What the assistant is doing, as a tiny observable store: the list of
 * tool calls shown in the "Assistente de IA" panel, whether actions are
 * shown on screen (visible mode) and the means to stop a running call.
 *
 * It is a module-level singleton on purpose: tool calls come from the
 * browser, outside React, and the panel subscribes with useSyncExternalStore.
 */

const VISIBLE_KEY = "hardwarehub:webmcp-visible";

/** Most calls kept in the log. */
const MAX_ENTRIES = 30;

/** Longest summary of a call's input shown in the log. */
const MAX_SUMMARY = 80;

/**
 * Reads the saved visible-mode preference (on unless the user turned it off).
 * @returns {boolean}
 */
function readVisible() {
  try {
    return localStorage.getItem(VISIBLE_KEY) !== "off";
  } catch {
    return true;
  }
}

let state = { visible: readVisible(), toolCount: 0, running: null, entries: [] };
const listeners = new Set();
const running = new Map(); // call id -> AbortController
let nextId = 1;

/**
 * Replaces the state (a new object, as useSyncExternalStore requires) and
 * tells the subscribers.
 * @param {Partial<typeof state>} patch Fields to change.
 */
function update(patch) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

/**
 * Subscribes to changes.
 * @param {() => void} listener Called after every change.
 * @returns {() => void} Unsubscribe function.
 */
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** @returns {typeof state} The current state (the same object until it changes). */
export function getSnapshot() {
  return state;
}

/**
 * Turns visible mode on or off and remembers the choice.
 * @param {boolean} visible Whether actions are shown on screen.
 */
export function setVisible(visible) {
  try {
    localStorage.setItem(VISIBLE_KEY, visible ? "on" : "off");
  } catch {
    // Private mode: the choice just lasts until the page closes
  }
  update({ visible });
}

/**
 * Records how many tools are currently registered.
 * @param {number} toolCount Number of registered tools.
 */
export function setToolCount(toolCount) {
  update({ toolCount });
}

/**
 * Short text describing a call's input, for the log.
 * @param {object} input Tool input.
 * @returns {string} Empty when there is no input.
 */
function summarize(input) {
  if (!input || Object.keys(input).length === 0) return "";
  const text = JSON.stringify(input);
  return text.length > MAX_SUMMARY ? `${text.slice(0, MAX_SUMMARY - 1)}…` : text;
}

/**
 * Starts a call: adds it to the log as running.
 * @param {{ name: string, title?: string }} tool The tool being called.
 * @param {object} input Tool input.
 * @returns {{ id: number, signal: AbortSignal }} The call id and the signal that "Parar" aborts.
 */
export function begin(tool, input) {
  const id = nextId++;
  const controller = new AbortController();
  running.set(id, controller);
  const entry = {
    id,
    tool: tool.name,
    title: tool.title ?? tool.name,
    input: summarize(input),
    status: "running",
    at: Date.now(),
    detail: "",
  };
  update({ entries: [entry, ...state.entries].slice(0, MAX_ENTRIES), running: { id, title: entry.title } });
  return { id, signal: controller.signal };
}

/**
 * Finishes a call.
 * @param {number} id Id returned by begin().
 * @param {"ok" | "error" | "stopped"} status How it ended.
 * @param {string} [detail] Error message, when it failed.
 */
export function end(id, status, detail = "") {
  running.delete(id);
  const latest = [...running.keys()].pop();
  const entries = state.entries.map((entry) => (entry.id === id ? { ...entry, status, detail } : entry));
  const current =
    latest === undefined ? null : { id: latest, title: entries.find((e) => e.id === latest)?.title ?? "" };
  update({ entries, running: current });
}

/** Stops every running call (the "Parar" button). */
export function stop() {
  running.forEach((controller) => controller.abort());
}

/** Empties the log. */
export function clear() {
  update({ entries: [] });
}

/** Back to the initial state (tests only). */
export function resetActivity() {
  running.forEach((controller) => controller.abort());
  running.clear();
  try {
    localStorage.removeItem(VISIBLE_KEY);
  } catch {
    // ignore
  }
  update({ visible: true, toolCount: 0, running: null, entries: [] });
}
