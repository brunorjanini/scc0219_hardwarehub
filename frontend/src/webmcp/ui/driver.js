/**
 * @file Drives the real page like a person would, and shows it: a cursor
 * glides to each button, the element is highlighted, a caption says what the
 * assistant is doing, then the click (or typing) really happens.
 *
 * Elements are found by their accessible name (aria-label or visible text),
 * the same names a screen reader announces, so the flows do not depend on
 * CSS classes. When something is not found the caller falls back to the
 * direct path, so a markup change never breaks a tool.
 */
import { StoppedError } from "../errors";
import { stop } from "./activity";

/** Timings in milliseconds. Tests set `delay` to 0. */
const DEFAULTS = { delay: 500, timeout: 4000, poll: 40, caption: 1500, typing: 35 };
const config = { ...DEFAULTS };

/**
 * Changes the timings (used by tests to run without waiting).
 * @param {Partial<typeof DEFAULTS>} next Values to change.
 */
export function configureDriver(next) {
  Object.assign(config, next);
}

/** Restores the default timings (tests only). */
export function resetDriver() {
  Object.assign(config, DEFAULTS);
  overlay?.root.remove();
  overlay = null;
  queue = Promise.resolve();
}

/** True when the user asked the system for less motion. */
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Pause between steps: shorter with reduced motion. */
const stepDelay = () => (reducedMotion() ? Math.min(config.delay, 200) : config.delay);

/**
 * Waits, but rejects as soon as the call is stopped.
 * @param {number} ms Time to wait.
 * @param {AbortSignal} [signal] Stop signal of the call.
 * @returns {Promise<void>}
 */
function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new StoppedError());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new StoppedError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// ---------------------------------------------------------------- finding

const FINDABLE = "button, a[href], input, select, textarea, [role='button'], [role='group'], [role='region']";

/** Collapses whitespace so "Quantidade\n de X" matches "Quantidade de X". */
const normalize = (text) => (text ?? "").replace(/\s+/g, " ").trim();

/**
 * The name a screen reader would announce for an element.
 * @param {Element} element Any element.
 * @returns {string}
 */
export function accessibleName(element) {
  const aria = element.getAttribute("aria-label");
  if (aria) return normalize(aria);
  const labelledBy = element.getAttribute("aria-labelledby");
  if (labelledBy) {
    return normalize(
      labelledBy
        .split(" ")
        .map((id) => document.getElementById(id)?.textContent)
        .join(" "),
    );
  }
  if (element.labels?.length) return normalize([...element.labels].map((label) => label.textContent).join(" "));
  return normalize(element.textContent);
}

/**
 * Finds the first element whose accessible name matches.
 * @param {string | RegExp} name Exact name, or a pattern.
 * @param {ParentNode} [root] Where to look.
 * @returns {HTMLElement | null}
 */
export function findByName(name, root = document) {
  const matches = typeof name === "string" ? (text) => text === name : (text) => name.test(text);
  return [...root.querySelectorAll(FINDABLE)].find((element) => matches(accessibleName(element))) ?? null;
}

/**
 * Polls until `find` returns something truthy, the time runs out or the call is stopped.
 * @param {() => unknown | Promise<unknown>} find Returns the thing to wait for.
 * @param {{ timeout?: number, signal?: AbortSignal }} [options]
 * @returns {Promise<any>} What `find` returned, or null on timeout.
 */
async function waitFor(find, { timeout = config.timeout, signal } = {}) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const found = await find();
    if (found) return found;
    if (Date.now() >= deadline) return null;
    await sleep(config.poll, signal);
  }
}

// ---------------------------------------------------------------- overlay

let overlay = null;
let hideTimer = null;

/**
 * Builds (once) the layer that holds the cursor, the highlight ring and the caption.
 * It lives outside React, so page re-renders never remove it.
 * @returns {{ root: HTMLElement, cursor: HTMLElement, ring: HTMLElement, caption: HTMLElement, text: HTMLElement }}
 */
function ensureOverlay() {
  if (overlay?.root.isConnected) return overlay;
  const root = document.createElement("div");
  root.className = "wmcp-overlay";

  const ring = document.createElement("div");
  ring.className = "wmcp-ring";
  ring.setAttribute("aria-hidden", "true");

  const cursor = document.createElement("div");
  cursor.className = "wmcp-cursor";
  cursor.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const arrow = document.createElementNS("http://www.w3.org/2000/svg", "path");
  arrow.setAttribute("d", "M4 3l16 7-7 2.5L10 20z");
  svg.append(arrow);
  cursor.append(svg);

  const caption = document.createElement("div");
  caption.className = "wmcp-caption";
  caption.setAttribute("role", "status");
  caption.hidden = true;
  const dot = document.createElement("span");
  dot.className = "wmcp-caption-dot";
  dot.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  const stopButton = document.createElement("button");
  stopButton.type = "button";
  stopButton.textContent = "Parar";
  stopButton.addEventListener("click", stop);
  caption.append(dot, text, stopButton);

  root.append(ring, cursor, caption);
  document.body.append(root);
  overlay = { root, cursor, ring, caption, text };
  return overlay;
}

/**
 * Shows what the assistant is doing, in the caption bar.
 * @param {string} message Text to show (set as text, never as HTML).
 */
export function say(message) {
  const { caption, text } = ensureOverlay();
  clearTimeout(hideTimer);
  text.textContent = message;
  caption.hidden = false;
}

/** Hides the cursor and ring now, and the caption after a moment. */
export function finish() {
  if (!overlay) return;
  const current = overlay;
  current.root.classList.remove("is-pointing");
  clearTimeout(hideTimer);
  if (config.caption === 0) {
    current.caption.hidden = true;
    return;
  }
  hideTimer = setTimeout(() => {
    current.caption.hidden = true;
  }, config.caption);
}

// ---------------------------------------------------------------- acting

/**
 * Moves the cursor to an element and highlights it.
 * @param {HTMLElement} element Target.
 * @param {AbortSignal} [signal] Stop signal of the call.
 */
async function pointAt(element, signal) {
  const { root, cursor, ring } = ensureOverlay();
  element.scrollIntoView?.({ block: "center", behavior: reducedMotion() ? "auto" : "smooth" });
  if (config.delay > 0) await sleep(Math.min(stepDelay() / 2, 350), signal);

  const rect = element.getBoundingClientRect();
  ring.style.cssText = `left:${rect.left - 4}px;top:${rect.top - 4}px;width:${rect.width + 8}px;height:${rect.height + 8}px`;
  cursor.style.transform = `translate(${rect.left + Math.min(rect.width / 2, 40)}px, ${rect.top + rect.height / 2}px)`;
  root.classList.add("is-pointing");
  await sleep(stepDelay(), signal);
}

/**
 * Sets the value the way the browser does, so React sees the change.
 * @param {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} element Field.
 * @param {string} value New value.
 */
function setNativeValue(element, value) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), "value")?.set;
  if (setter) setter.call(element, value);
  else element.value = value;
}

/**
 * Clicks an element (after pointing at it). A disabled element is not clicked.
 * @param {HTMLElement} element Button or link.
 * @param {AbortSignal} [signal] Stop signal of the call.
 * @returns {Promise<boolean>} False when the element is disabled.
 */
async function click(element, signal) {
  await pointAt(element, signal);
  if (element.disabled || element.getAttribute("aria-disabled") === "true") return false;
  const { cursor } = ensureOverlay();
  cursor.classList.add("is-clicking");
  setTimeout(() => cursor.classList.remove("is-clicking"), 300);
  element.click();
  await sleep(stepDelay() / 2, signal);
  return true;
}

/**
 * Types into a field. Short text appears letter by letter; numbers at once,
 * so the page does not react to half-typed values.
 * @param {HTMLInputElement} input Field.
 * @param {string} value Text to type.
 * @param {AbortSignal} [signal] Stop signal of the call.
 */
async function type(input, value, signal) {
  await pointAt(input, signal);
  input.focus?.();
  const letterByLetter = config.delay > 0 && input.type !== "number" && value.length <= 24;
  if (letterByLetter) {
    setNativeValue(input, "");
    for (let i = 1; i <= value.length; i += 1) {
      setNativeValue(input, value.slice(0, i));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await sleep(config.typing, signal);
    }
  } else {
    setNativeValue(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  await sleep(stepDelay() / 2, signal);
}

/**
 * Picks an option of a select.
 * @param {HTMLSelectElement} select Field.
 * @param {string} value Option value.
 * @param {AbortSignal} [signal] Stop signal of the call.
 * @returns {Promise<boolean>} False when the select has no such option.
 */
async function choose(select, value, signal) {
  await pointAt(select, signal);
  if (![...select.options].some((option) => option.value === value)) return false;
  setNativeValue(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await sleep(stepDelay() / 2, signal);
  return true;
}

// -------------------------------------------------------------- exclusive

let queue = Promise.resolve();

/**
 * Runs UI flows one at a time: there is a single cursor and a single page.
 * @template T
 * @param {() => Promise<T>} flow The flow to run.
 * @returns {Promise<T>}
 */
export function runExclusive(flow) {
  const run = queue.then(flow);
  queue = run.catch(() => {});
  return run;
}

/**
 * Driver bound to one tool call: every wait stops when the call is stopped.
 * @param {AbortSignal} signal Stop signal of the call.
 * @returns {object} The methods flows use.
 */
export function createDriver(signal) {
  return {
    say,
    done: finish,
    run: runExclusive,
    find: findByName,
    pause: (ms = stepDelay()) => sleep(ms, signal),
    waitFor: (find, options) => waitFor(find, { ...options, signal }),
    click: (element) => click(element, signal),
    type: (input, value) => type(input, value, signal),
    choose: (select, value) => choose(select, value, signal),
    // Ticks or unticks a checkbox, clicking only when it has to change
    async toggle(checkbox, wanted) {
      return checkbox.checked === wanted ? true : click(checkbox, signal);
    },
  };
}
