import { useCallback, useEffect, useRef, type KeyboardEvent } from "react";

const ITEM = '[role="treeitem"]';
/** Sent to a list's "more rows" markers: draw every row now (End). */
export const DRAW_ALL_ROWS = "tree-draw-all";
const MORE = "[data-more-rows]";

/** The rows on screen, top to bottom: a folded folder's are not mounted, a
 *  hidden tree (the file tree behind search results) has none. */
export function visibleItems(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(ITEM)).filter(
    (el) => el.getClientRects().length > 0,
  );
}

/** The first row on screen that `wanted`, reading layout only up to it. */
function firstShown(
  root: HTMLElement,
  wanted: (el: HTMLElement) => boolean,
): HTMLElement | undefined {
  for (const el of root.querySelectorAll<HTMLElement>(ITEM))
    if (wanted(el) && el.getClientRects().length > 0) return el;
  return undefined;
}

/**
 * Every row of the tree `root` drawn that a big folder held back, between
 * the rows `from` and `to` (either way round), or all of them: a range or
 * Select All then reads them on the page. A drawn folder's rows may hold
 * another folder's marker, drawn in turn.
 */
export function drawHeldRows(
  root: HTMLElement,
  from: Element | null = null,
  to: Element | null = null,
): void {
  const [first, last] =
    from &&
    to &&
    from.compareDocumentPosition(to) & Node.DOCUMENT_POSITION_PRECEDING
      ? [to, from]
      : [from, to];
  const between = (marker: Element) =>
    (!first ||
      first.compareDocumentPosition(marker) &
        Node.DOCUMENT_POSITION_FOLLOWING) &&
    (!last ||
      last.compareDocumentPosition(marker) & Node.DOCUMENT_POSITION_PRECEDING);
  for (let i = 0; i < 64; i++) {
    const held = [...root.querySelectorAll(MORE)].filter(between);
    if (!held.length) return;
    for (const marker of held) marker.dispatchEvent(new Event(DRAW_ALL_ROWS));
  }
}

/** How long a pause ends what is typed to find a row by its name. */
const TYPED_FOR_MS = 1000;

/** The row after `at` (or at it, typing on) whose text starts with
 *  `typed`, going round to the top. */
function rowNamed(
  items: readonly HTMLElement[],
  at: number,
  typed: string,
): HTMLElement | undefined {
  const start = typed.length === 1 ? at + 1 : Math.max(at, 0);
  for (let i = 0; i < items.length; i++) {
    const el = items[(start + i) % items.length]!;
    const name = (el.textContent ?? "").trim().toLocaleLowerCase();
    if (name.startsWith(typed)) return el;
  }
  return undefined;
}

function setTabIndex(el: HTMLElement, value: "0" | "-1") {
  if (el.getAttribute("tabindex") !== value) el.setAttribute("tabindex", value);
}

export function rowLevel(el: HTMLElement): number {
  return Number(el.getAttribute("aria-level")) || 1;
}

/** The tree's element (its `ref`) and keyboard handling for it, per the
 *  WAI-ARIA tree pattern: one row is in the tab order, arrows move and
 *  fold, Enter and Space click, and typing goes to the next row whose name
 *  starts with what was typed. A row folds through its `data-tree-toggle`
 *  element, else its own click. */
export function useTreeKeys<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const current = useRef<HTMLElement | null>(null);
  const tabbable = useRef<HTMLElement | null>(null);
  const typed = useRef({ text: "", at: 0 });

  // Keeps exactly one row tabbable as rows come and go, for the cost of
  // the rows that came: a big tree changes often.
  const rove = useCallback(
    (records?: MutationRecord[]) => {
      const root = ref.current;
      if (!root) return;
      const rows = records
        ? records.flatMap((r) =>
            [...r.addedNodes].flatMap((n) =>
              n instanceof HTMLElement
                ? [
                    ...(n.matches(ITEM) ? [n] : []),
                    ...n.querySelectorAll<HTMLElement>(ITEM),
                  ]
                : [],
            ),
          )
        : root.querySelectorAll<HTMLElement>(ITEM);
      for (const el of rows) setTabIndex(el, "-1");
      const was = current.current;
      const keep =
        (was?.isConnected && root.contains(was) && was) ||
        firstShown(
          root,
          (el) =>
            el.getAttribute("aria-selected") === "true" ||
            el.hasAttribute("aria-current"),
        ) ||
        firstShown(root, () => true);
      const old = tabbable.current;
      if (old && old !== keep) setTabIndex(old, "-1");
      if (keep) setTabIndex(keep, "0");
      tabbable.current = keep || null;
    },
    [ref],
  );

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    rove();
    const observer = new MutationObserver((records) => rove(records));
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-selected", "aria-current", "hidden"],
    });
    const onFocusIn = (e: FocusEvent) => {
      const item = (e.target as HTMLElement).closest?.<HTMLElement>(ITEM);
      if (!item || !root.contains(item)) return;
      current.current = item;
      rove([]);
    };
    root.addEventListener("focusin", onFocusIn);
    return () => {
      observer.disconnect();
      root.removeEventListener("focusin", onFocusIn);
    };
  }, [ref, rove]);

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      const root = ref.current;
      const item = (e.target as HTMLElement).closest<HTMLElement>(ITEM);
      if (!root || !item || e.target !== item) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const items = visibleItems(root);
      const at = items.indexOf(item);
      const expanded = item.getAttribute("aria-expanded");
      const toggle = () =>
        (item.querySelector<HTMLElement>("[data-tree-toggle]") ?? item).click();
      let next: HTMLElement | undefined;
      // A letter, or a space within a name being typed, finds a row.
      const now = Date.now();
      const typing =
        now - typed.current.at < TYPED_FOR_MS && typed.current.text;
      if (e.key.length === 1 && (e.key !== " " || typing)) {
        const text =
          (typing ? typed.current.text : "") + e.key.toLocaleLowerCase();
        typed.current = { text, at: now };
        e.preventDefault();
        // One letter pressed again steps through the rows it starts.
        const same = [...text].every((c) => c === text[0]);
        const wanted = same ? text[0]! : text;
        // Not among the rows mounted: a big folder's held back ones too.
        let found = rowNamed(items, at, wanted);
        if (!found && root.querySelector(MORE)) {
          drawHeldRows(root);
          const all = visibleItems(root);
          found = rowNamed(all, all.indexOf(item), wanted);
        }
        found?.focus();
        return;
      }
      switch (e.key) {
        case "ArrowDown":
          next = items[at + 1];
          break;
        case "ArrowUp":
          next = items[at - 1];
          break;
        case "Home":
          next = items[0];
          break;
        case "End": {
          // Only a folder whose undrawn rows end the list is drawn out;
          // its rows may hold another such folder.
          for (let i = 0; i < 16; i++) {
            const markers = root.querySelectorAll(MORE);
            const last = markers[markers.length - 1];
            const end = visibleItems(root).at(-1);
            if (
              !last ||
              (end &&
                last.compareDocumentPosition(end) &
                  Node.DOCUMENT_POSITION_FOLLOWING)
            )
              break;
            last.dispatchEvent(new Event(DRAW_ALL_ROWS));
          }
          const all = visibleItems(root);
          next = all[all.length - 1];
          break;
        }
        case "ArrowRight":
          if (expanded === "false") toggle();
          else if (
            expanded === "true" &&
            items[at + 1] &&
            rowLevel(items[at + 1]) > rowLevel(item)
          )
            next = items[at + 1];
          break;
        case "ArrowLeft":
          if (expanded === "true") toggle();
          else
            next = items
              .slice(0, at)
              .reverse()
              .find((el) => rowLevel(el) < rowLevel(item));
          break;
        case "Enter":
        case " ":
          item.click();
          break;
        default:
          return;
      }
      e.preventDefault();
      next?.focus();
    },
    [ref],
  );
  return { ref, onKeyDown };
}
