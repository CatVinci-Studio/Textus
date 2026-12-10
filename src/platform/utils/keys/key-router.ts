import { comboFromEvent } from "../shortcuts";
import { isImeKey } from "../ime";
import { listenToInput } from "./input-modality";
import { createSubscribers } from "../store";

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
  /** A layer's way out (a dialog, a sheet, a menu, a popover, the find
   *  bar): Escape the page left alone, and Android's Back, close the
   *  innermost layer open - the one opened last, whatever the DOM order. */
  close?: () => void;
  /** Whether an Escape aimed at `target` is this layer's; by default any
   *  is. One that isn't passes it by (a find bar, for an Escape pressed
   *  in another island). */
  escapeFrom?: (target: Element | null) => boolean;
  /** Whether an Escape aimed at `target` closes the layer on its way in,
   *  before the page sees it: an overlay the focus stays outside of (the
   *  editor keeps it under its context menu). */
  escapeFirst?: (target: Element | null) => boolean;
  /** A modal dialog: it owns every key, and the window's key scope is
   *  "modal" while it is open (keyScopeNow, the menu bar's). */
  modal?: boolean;
}

export interface KeyBinding {
  /** What it runs ("menu:save-file"), for tests and diagnostics. */
  name?: string;
  /** Whether this binding answers the key. */
  test: (press: KeyPress) => boolean;
  run: (press: KeyPress) => void;
  /** Runs only when nothing on the page took the key. */
  afterPage?: boolean;
  /** Runs behind a modal dialog too (Quit: a Mac's bar keeps it on there,
   *  commands.json's `always`). */
  always?: boolean;
}

const scopes: KeyScope[] = [];
/** Keys the router answered on their way in: its own record, apart from
 *  default-prevention, which other code uses for its own reasons. */
const taken = new WeakSet<KeyboardEvent>();
/** Keys kept from the engine (reload, print) on their way in: prevented
 *  for the engine, still routed back at the window. */
const reserved = new WeakSet<KeyboardEvent>();
const bindings = new Set<readonly KeyBinding[]>();
const scopesChanged = createSubscribers();

/** Hears each scope opened or closed (the menu bar's "modal"). */
export const onScopesChanged = scopesChanged.subscribe;

/** Opens a scope over the ones open; returns its close. A scope keeps the
 *  place it opened in: one whose handlers change is not pushed again
 *  (useKeyScope reads them through a ref), or it would rise above the
 *  layers opened after it. */
export function pushKeyScope(scope: KeyScope): () => void {
  listen();
  scopes.push(scope);
  scopesChanged.publish();
  return () => {
    const at = scopes.lastIndexOf(scope);
    if (at < 0) return;
    scopes.splice(at, 1);
    scopesChanged.publish();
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
  if (isImeKey(event)) return null;
  const combo = comboFromEvent(event);
  if (!combo) return null;
  const target = event.target instanceof Element ? event.target : null;
  return { combo, event, target };
}

/** The first binding for `press`: of those that run after the page or
 *  before it; behind a modal dialog, only one that runs `always`. */
function first(
  press: KeyPress,
  afterPage: boolean,
  modal: boolean,
): KeyBinding | undefined {
  for (const group of bindings)
    for (const binding of group)
      if (
        !!binding.afterPage === afterPage &&
        (!modal || binding.always) &&
        binding.test(press)
      )
        return binding;
  return undefined;
}

function take(event: KeyboardEvent): void {
  taken.add(event);
  event.preventDefault();
}

/** Whether `scope`, a layer, closes on this Escape. */
function escapes(scope: KeyScope, press: KeyPress, left: boolean): boolean {
  if (!scope.close || press.combo !== "escape") return false;
  if (scope.escapeFrom && !scope.escapeFrom(press.target)) return false;
  if (!left && !scope.escapeFirst?.(press.target)) return false;
  scope.close();
  return true;
}

/** What the scopes open say to a key, innermost first: one took it, one
 *  leaves it to its own controls (a modal dialog: "modal"), or none has
 *  it. `left`: the key is back at the window, nothing on the page having
 *  taken it. */
function scopesOn(
  press: KeyPress,
  left = false,
): "took" | "left" | "modal" | null {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const scope = scopes[i];
    if (escapes(scope, press, left)) return "took";
    if ((left ? scope.keyLeft : scope.key)?.(press)) return "took";
    if (scope.owns?.(press)) return scope.modal ? "modal" : "left";
  }
  return null;
}

/** A key through the scopes, then the bindings of its phase. */
function route(event: KeyboardEvent, left: boolean): void {
  const press = pressOf(event);
  if (!press) return;
  const scoped = scopesOn(press, left);
  if (scoped === "took") take(event);
  if (scoped === "took" || scoped === "left") return;
  const binding = first(press, left, scoped === "modal");
  if (!binding) return;
  take(event);
  binding.run(press);
}

/** A key on its way in: the scopes and the bindings that run first. */
function routeKey(event: KeyboardEvent): void {
  if (reserveEngineKeys && engineReserved(event)) {
    event.preventDefault();
    reserved.add(event);
  }
  route(event, false);
}

/** A key the page left alone, back at the window. */
function routeKeyLeft(event: KeyboardEvent): void {
  if (taken.has(event)) return;
  if (event.defaultPrevented && !reserved.has(event)) return;
  route(event, true);
}

/** Closes the innermost layer open, as Escape would with nothing on the
 *  page taking it (Android's Back): no key is made up, and none is heard.
 *  False when no layer is open. */
export function closeLayer(): boolean {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const close = scopes[i].close;
    if (!close) continue;
    close();
    return true;
  }
  return false;
}

/** Whether a layer that owns every key (a modal dialog) is open. */
export function modalOpen(): boolean {
  return scopes.some((scope) => scope.modal);
}

let reserveEngineKeys = false;
let installed = false;

/**
 * Listens on the window, once, before anything else does: keys going down,
 * on the way in and back out for what the page left (after the input
 * hub, input-modality.ts, has heard them). `reserveEngine`: the engine's reload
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
  // The input hub first: a key is heard before it is routed.
  listenToInput();
  window.addEventListener("keydown", routeKey, true);
  window.addEventListener("keydown", routeKeyLeft);
}

export function resetKeyRouterForTests(): void {
  scopes.length = 0;
  bindings.clear();
}
