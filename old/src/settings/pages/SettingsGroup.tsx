import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { onAppearance } from "../../engine/tokens/appearance";
import { RowHelp } from "../sections/controls";
import { ChevronIcon } from "../../engine/controls/icons";

/** One row's control gone under its name puts every row's there: a group
 *  reads one way (data-stacked on its body). */
function useEvenRows(body: RefObject<HTMLDivElement | null>, on: boolean) {
  useLayoutEffect(() => {
    const el = body.current;
    if (!el || !on) return;
    const fit = () => {
      delete el.dataset.stacked;
      const rows = el.querySelectorAll(":scope > .settings-row");
      const wrapped = [...rows].some((row) => {
        const [name, control] = [row.firstElementChild, row.lastElementChild];
        return (
          name instanceof HTMLElement &&
          control instanceof HTMLElement &&
          name !== control &&
          control.offsetTop > name.offsetTop + 1
        );
      });
      if (wrapped && rows.length > 1) el.dataset.stacked = "";
    };
    fit();
    const resized = new ResizeObserver(fit);
    resized.observe(el);
    const restyled = onAppearance(fit);
    return () => {
      resized.disconnect();
      restyled();
    };
  });
}

/** A group with nothing to list - no rows, or only a note saying so - draws
 *  no box (design-language.md 5, empty states): data-bare on its body, which
 *  settings-controls.css strips of its frame. Watched, because a list inside
 *  loads or filters without this component rendering again. */
function useBareWhenEmpty(body: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const mark = () =>
      el.toggleAttribute(
        "data-bare",
        [...el.children].every((child) =>
          child.classList.contains("tx-list-note"),
        ),
      );
    mark();
    const changed = new MutationObserver(mark);
    changed.observe(el, { childList: true });
    return () => changed.disconnect();
  }, [body]);
}

/**
 * A section of a Settings page (and of a plugin's page): a small heading,
 * what acts on the whole section at its end (add, import, ⋯), then one flat
 * list of rows. The one box on the page: nothing inside it draws another.
 */
export function SettingsGroup({
  title,
  count,
  help,
  helpLabel,
  actions,
  className,
  evenRows = false,
  cards = false,
  note,
  fold,
  children,
}: {
  /** None for a page's first section when it would only repeat the page's
   *  own name. */
  title?: string;
  /** How many it lists, after the title. */
  count?: number;
  /** What the section is, behind a "?" after its title (named `helpLabel`,
   *  else the title). */
  help?: ReactNode;
  helpLabel?: string;
  actions?: ReactNode;
  className?: string;
  /** Rows alike (a list of shortcuts): one row's control under its name
   *  puts every row's there. */
  evenRows?: boolean;
  /** A grid of cards (themes), not a list of rows. */
  cards?: boolean;
  /** A line under the list, about the section as a whole. */
  note?: ReactNode;
  /** The section folds on its title: a native <details>, so its rows stay
   *  in the page (the search reads them, and a result opens it). */
  fold?: { open: boolean; onToggle: (open: boolean) => void };
  /** None while the section is folded: only its head shows. */
  children?: ReactNode;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEvenRows(body, evenRows);
  useBareWhenEmpty(body);
  const head = (title || actions) && (
    <div className="settings-group-head">
      {title && (
        <h2 className="settings-group-title">
          {fold && <ChevronIcon className="settings-group-chevron" />}
          {title}
          {count !== undefined && (
            <span className="settings-group-count" data-search-ignore>
              {count}
            </span>
          )}
          {help && <RowHelp label={helpLabel ?? title}>{help}</RowHelp>}
        </h2>
      )}
      {actions && <div className="settings-group-actions">{actions}</div>}
    </div>
  );
  const rows = children && (
    <div
      ref={body}
      className={
        cards ? "settings-group-body settings-cards" : "settings-group-body"
      }
    >
      {children}
    </div>
  );
  const classes = `settings-group${className ? ` ${className}` : ""}`;
  if (fold)
    return (
      <details
        className={`${classes} settings-group-fold`}
        aria-label={title}
        open={fold.open}
        onToggle={(e) => fold.onToggle(e.currentTarget.open)}
      >
        <summary>{head}</summary>
        {rows}
        {note && <p className="settings-group-note">{note}</p>}
      </details>
    );
  return (
    <section className={classes} aria-label={title}>
      {head}
      {rows}
      {note && <p className="settings-group-note">{note}</p>}
    </section>
  );
}
