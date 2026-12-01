import type { ScrollOwner } from "./scroll-owner";

// Which owner each document scroller has, and the one ResizeObserver whose
// rounds reach them (scroll-owner.ts): kept apart from the owner so that
// what only finds or watches needn't carry it.

const owners = new WeakMap<Element, ScrollOwner>();

/** `owner` as the writer of `scroller`, until `forget`. */
export function setOwner(scroller: Element, owner: ScrollOwner): void {
  owners.get(scroller)?.stop();
  owners.set(scroller, owner);
}

export function forgetOwner(scroller: Element, owner: ScrollOwner): void {
  if (owners.get(scroller) === owner) owners.delete(scroller);
}

/** The owner of the scroller `el` is in (or is); null outside one. */
export function ownerOf(el: Element | null | undefined): ScrollOwner | null {
  for (let at = el ?? null; at; at = at.parentElement) {
    const owner = owners.get(at);
    if (owner) return owner;
  }
  return null;
}

// The dev server's tests wait for a page moved to come to rest, what is
// near drawn and what is far let go (the owner's one rest signal).
if (import.meta.env.DEV && typeof window !== "undefined")
  window.__devAtRest = (el) =>
    new Promise<void>((done) => {
      const owner = ownerOf(el);
      if (owner) owner.atRest(() => done);
      else done();
    });

export interface Watched {
  /** Told first, before the page is held: what derives from the size. */
  resized?: (entry: ResizeObserverEntry) => void;
  /** A hand is resizing it: the page moves with the hand. */
  byHand?: () => boolean;
  /** Its size reflows the text (the scroller's and column's width): the
   *  anchor block keeps its share of its new height. */
  rewraps?: boolean;
  /** False: only told (`resized`), the page not held for it - a box whose
   *  every change some other watch already holds. */
  holds?: boolean;
}

const watched = new Map<Element, Set<Watched>>();
let observer: ResizeObserver | null = null;

// After layout, before paint, one round for every scroller: each owner
// hears its own boxes' changes together and holds its page once.
function resized(entries: ResizeObserverEntry[]) {
  const byOwner = new Map<
    ScrollOwner | null,
    Map<Watched, ResizeObserverEntry>
  >();
  for (const entry of entries) {
    const owner = ownerOf(entry.target);
    let told = byOwner.get(owner);
    if (!told) byOwner.set(owner, (told = new Map()));
    for (const how of watched.get(entry.target) ?? [])
      if (!told.has(how)) told.set(how, entry);
  }
  for (const [owner, told] of byOwner) {
    if (owner) owner.heard(told);
    else for (const [how, entry] of told) how.resized?.(entry);
  }
}

/** Keeps the page still while `el` changes size (a picture, a plugin's
 *  frame, the column) - whichever owned scroller it is in as it does, so
 *  it may be watched before it is placed. One `how` given for several
 *  elements is told once per round. Returns the stop. */
export function watchSize(el: Element, how: Watched = {}): () => void {
  observer ??= new ResizeObserver(resized);
  let all = watched.get(el);
  if (!all) {
    watched.set(el, (all = new Set()));
    observer.observe(el);
  }
  all.add(how);
  return () => {
    all.delete(how);
    if (all.size || watched.get(el) !== all) return;
    watched.delete(el);
    observer?.unobserve(el);
  };
}
