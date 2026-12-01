import { comboFromEvent } from "../shortcuts";
import { isImeKeydown } from "../ime";
import { noteInput } from "./input-modality";

/**
 * The window's one keyboard router: the only listener on the window that
 * decides what a key does. A key is offered, innermost first, to the
 * scopes open (a dialog, a shortcut being recorded, Settings' search),
 * then to the window's bindings in their order, so precedence is data,
 * never the order listeners were added in or who stopped the event first.
 *
 * Handled is the router's own answer: a binding that runs has its key's
 * default prevented, which the document's editors (ProseMirror, CodeMirror)
 * read as "taken" - nothing needs stopping. Bindings marked `afterPage`
 * run only for a key the page left alone: the document's editor answers
 * those itself where it has the keys.
 */

export interface KeyPress {
  /** As stored in settings: "mod+shift+s". */
  combo: string;
  event: KeyboardEvent;
  target: Element | null;
}

export interface KeyScope {
  /** Takes a key: true when it did (its default is then prevented). */
  key?: (press: KeyPress) => boolean;
  /** Takes a key the page left alone, back at the window: a field inside
   *  an overlay keeps its own Escape, the overlay gets the rest. */
  keyLeft?: (press: KeyPress) => boolean;
  /** Keys left to the scope's own controls: no binding runs for them. */
  owns?: (press: KeyPress) => boolean;
}

export interface KeyBinding {
  /** What it runs ("menu:save-file"), for tests and diagnostics. */
  name?: string;
  /** Whether this binding answers the key. */
  test: (press: KeyPress) => boolean;
  run: (press: KeyPress) => void;
  /** Runs only when nothing on the page took the key. */
  afterPage?: boolean;
}

const scopes: KeyScope[] = [];
/** Keys the router answered on their way in: its own record, apart from
 *  default-prevention, which other code uses for its own reasons. */
const taken = new WeakSet<KeyboardEvent>();
const bindings = new Set<readonly KeyBinding[]>();

/** Opens a scope over the ones open; returns its close. */
export function pushKeyScope(scope: KeyScope): () => void {
  listen();
  scopes.push(scope);
  return () => {
    const at = scopes.lastIndexOf(scope);
    if (at >= 0) scopes.splice(at, 1);
  };
}

/** Adds a group of bindings, after those added before; returns the removal. */
export function bindKeys(group: readonly KeyBinding[]): () => void {
  listen();
  bindings.add(group);
  return () => {
    bindings.delete(group);
  };
}

/** F5 and Ctrl+R reload the window, discarding unsaved edits; Ctrl+P
 *  prints it (WebView2). Never the engine's in a release build; a binding
 *  of the user's on one still runs. */
function engineReserved(event: KeyboardEvent): boolean {
  const key = event.key.toLowerCase();
  const ctrl = (event.ctrlKey || event.metaKey) && !event.altKey;
  return key === "f5" || (ctrl && (key === "r" || key === "p"));
}

function pressOf(event: KeyboardEvent): KeyPress | null {
  if (isImeKeydown(event)) return null;
  const combo = comboFromEvent(event);
  if (!combo) return null;
  const target = event.target instanceof Element ? event.target : null;
  return { combo, event, target };
}

function first(press: KeyPress, afterPage: boolean): KeyBinding | undefined {
  for (const group of bindings)
    for (const binding of group)
      if (!!binding.afterPage === afterPage && binding.test(press))
        return binding;
  return undefined;
}

function take(event: KeyboardEvent): void {
  taken.add(event);
  event.preventDefault();
}

/** What the scopes open say to a key, innermost first: one took it, one
 *  leaves it to its own controls, or none has it. `left`: the key is back
 *  at the window, nothing on the page having taken it. */
function scopesOn(press: KeyPress, left = false): "took" | "left" | null {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const scope = scopes[i];
    if ((left ? scope.keyLeft : scope.key)?.(press)) return "took";
    if (scope.owns?.(press)) return "left";
  }
  return null;
}

/** A key's way through the scopes and the bindings that run first. */
function routeKey(event: KeyboardEvent): void {
  noteInput({ kind: "keydown", event });
  if (reserveEngineKeys && engineReserved(event)) event.preventDefault();
  const press = pressOf(event);
  if (!press) return;
  const scoped = scopesOn(press);
  if (scoped === "took") take(event);
  if (scoped) return;
  const binding = first(press, false);
  if (!binding) return;
  take(event);
  binding.run(press);
}

/** A key the page left alone, back at the window. */
function routeKeyLeft(event: KeyboardEvent): void {
  if (event.defaultPrevented || taken.has(event)) return;
  const press = pressOf(event);
  if (!press) return;
  const scoped = scopesOn(press, true);
  if (scoped === "took") take(event);
  if (scoped) return;
  const binding = first(press, true);
  if (!binding) return;
  take(event);
  binding.run(press);
}

let reserveEngineKeys = false;
let installed = false;

/**
 * Listens on the window, once, before anything else does: keys going down
 * (on the way in, and back out for what the page left), keys let go, a
 * pointer pressed, the window left. `reserveEngine`: the engine's reload
 * and print keys never reach it (a release build).
 */
export function installKeyRouter(reserveEngine: boolean): void {
  reserveEngineKeys = reserveEngine;
  listen();
}

/** The listeners, once: at the window's start (main.tsx), or with the
 *  first scope or binding where nothing installed the router (a test). */
function listen(): void {
  if (installed) return;
  installed = true;
  window.addEventListener("keydown", routeKey, true);
  window.addEventListener("keydown", routeKeyLeft);
  window.addEventListener(
    "keyup",
    (event) => noteInput({ kind: "keyup", event }),
    true,
  );
  window.addEventListener(
    "pointerdown",
    () => noteInput({ kind: "pointer" }),
    true,
  );
  window.addEventListener("blur", () => noteInput({ kind: "left" }));
}

export function resetKeyRouterForTests(): void {
  scopes.length = 0;
  bindings.clear();
}
