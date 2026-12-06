import { SelectMenu } from "../../engine/controls/SelectMenu";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createRoot, type Root } from "react-dom/client";
import { isPhoneLayout } from "../../platform/phone-layout";
import { Select } from "../../engine/controls/Select";
import { usePresence, useMergedRef } from "../../engine/motion/usePresence";
import { useKeyScope } from "../../utils/keys/useKeyScope";
import { useFloatingList } from "../../engine/controls/useFloatingList";
import { isImeKey } from "../../utils/ime";
import { listMove } from "../../engine/controls/list-keys";

interface LanguagePickerProps {
  /** "" for plain text. */
  value: string;
  languages: readonly string[];
  label: string;
  searchLabel: string;
  onChange: (language: string) => void;
  onOpenChange: (open: boolean) => void;
}

const optionLabel = (lang: string) => (lang === "" ? "plain text" : lang);

/** The languages matching `query`, plus `query` itself so any fence can
 *  be named. */
export function matchLanguages(
  languages: readonly string[],
  query: string,
): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...languages];
  const found = languages.filter((lang) =>
    optionLabel(lang).toLowerCase().includes(q),
  );
  const starts = (lang: string) => optionLabel(lang).startsWith(q);
  found.sort((a, b) => Number(starts(b)) - Number(starts(a)));
  return found.includes(q) || /\s/.test(q) ? found : [...found, q];
}

/** The code block view's language menu, searchable as the list is long;
 *  on a phone the system picker, sized for a finger. */
export function mountLanguagePicker(container: HTMLElement) {
  let root: Root | null = createRoot(container);
  return {
    render(props: LanguagePickerProps) {
      // A fence's own spelling (`js`, `mermaid`) stays: as plain text the
      // block was mislabelled.
      const languages = props.languages.includes(props.value)
        ? props.languages
        : [...props.languages, props.value];
      root?.render(
        isPhoneLayout() ? (
          <Select
            className="code-block-language-select"
            aria-label={props.label}
            value={props.value}
            onChange={(e) => props.onChange(e.target.value)}
          >
            {languages.map((lang) => (
              <option key={lang} value={lang}>
                {optionLabel(lang)}
              </option>
            ))}
          </Select>
        ) : (
          <LanguageMenu {...props} languages={languages} />
        ),
      );
    },
    destroy() {
      const done = root;
      root = null;
      // Not during a render ProseMirror's redraw may be inside.
      queueMicrotask(() => done?.unmount());
    },
  };
}

function useFloatingMenu(open: boolean, active: number, dismiss: () => void) {
  const floating = useFloatingList(open, active, dismiss);
  const presence = usePresence(open);
  const listRef = useMergedRef(floating.listRef, presence.ref);
  return { ...floating, listRef, presence };
}

function LanguageMenu({
  value,
  languages,
  label,
  searchLabel,
  onChange,
  onOpenChange,
}: LanguagePickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const { triggerRef, listRef, place, presence } = useFloatingMenu(
    open,
    active,
    () => show(false),
  );
  const search = useRef<HTMLInputElement>(null);
  const listId = useId();
  // A layer while open: Escape, Android's Back, closes the list only.
  useKeyScope(open, {
    close: () => {
      show(false);
      triggerRef.current?.focus();
    },
  });
  const shown = matchLanguages(languages, query);

  // After the list takes the focus: typing goes to the search.
  useEffect(() => {
    if (open) search.current?.focus({ preventScroll: true });
  }, [open]);

  function show(next: boolean) {
    setOpen(next);
    onOpenChange(next);
    if (!next) return;
    setQuery("");
    setActive(Math.max(0, languages.indexOf(value)));
  }

  function choose(lang: string | undefined) {
    if (lang === undefined) return;
    show(false);
    if (lang !== value) onChange(lang);
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (isImeKey(e)) return;
    const moved = listMove(e.key, active, shown.length, false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (moved !== null) setActive(moved);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === "Tab") {
      show(false);
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="ui-select code-block-language-select"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={label}
        onClick={() => show(!open)}
      >
        <span className="tx-truncate ui-select-value">
          {optionLabel(value)}
        </span>
      </button>
      {presence.mounted && (
        <SelectMenu
          listRef={listRef}
          id={listId}
          state={presence.state}
          className="code-language-menu"
          label={label}
          place={place}
        >
          <li
            role="presentation"
            className="code-language-search"
            data-pinned=""
          >
            <input
              ref={search}
              type="text"
              value={query}
              placeholder={searchLabel}
              aria-label={searchLabel}
              aria-activedescendant={
                shown.length ? `${listId}-${active}` : undefined
              }
              spellCheck={false}
              autoComplete="off"
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={onKey}
            />
          </li>
          {shown.map((lang, index) => (
            <li
              key={lang}
              id={`${listId}-${index}`}
              data-index={index}
              role="option"
              aria-selected={lang === value}
              className={`ui-select-option${index === active ? " is-active" : ""}`}
              onMouseEnter={() => setActive(index)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(lang)}
            >
              {optionLabel(lang)}
            </li>
          ))}
        </SelectMenu>
      )}
    </>
  );
}
