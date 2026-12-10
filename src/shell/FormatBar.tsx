import { focusTabEditor } from "../editor/tab-editor";
import { tabElement } from "../ui/layout/tab-element";
import { subscribeSplit, tabInUse } from "../ui/layout/store";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import type { Strings } from "../platform/i18n/strings";
import { NO_BLOCK, type CaretBlock } from "../editor/caret-block";
import {
  caretBlockOf,
  subscribeCaretBlocks,
} from "../editor/caret-block-store";
import { IconButton } from "../ui/controls/IconButton";
import { useFitItems } from "../ui/controls/fit-steps";
import { useMenuButton } from "../ui/controls/useMenuButton";
import { usePhoneLayout } from "../ui/controls/usePhoneLayout";
import type {
  ContextMenuEntry,
  ContextMenuItem,
} from "../ui/controls/ContextMenu";
import { fill } from "../platform/i18n/fill";
import { HideKeyboardIcon, MoreIcon } from "../ui/controls/icons";
import { EDITOR_MORE_EVENT, sendAppEvent } from "../platform/utils/events";
import { GROUPS, type Button } from "./format-buttons";
import { runAppCommand } from "../ui/registry/commands";
import { phoneGroups } from "./format-bar-phone";
import type { FormatBarSide } from "../platform/prefs/settings-values";
import { usePresence } from "../ui/motion/usePresence";
import { slide } from "../ui/motion/flip";
import { motionAllowed } from "../ui/motion/motion";
import "./format-bar.css";

/**
 * The format bar (View › Format Bar): a row under the title bar with what the
 * Format menu does, for Markdown's own formats only. It sends the menu's
 * events, so the document on screen answers as it does to the menu, and
 * lights what is on at the caret.
 */
/** Every button, in the row's order: the ones folded into "⋯" go by it. */
const ALL: Button[] = GROUPS.flat();

/** The buttons `row` has folded away. */
function folded(row: HTMLElement | null): Button[] {
  if (!row) return [];
  return [
    ...row.querySelectorAll<HTMLElement>("[data-fit-hidden][data-fit-item]"),
  ].map((el) => ALL[Number(el.dataset.fitItem)]);
}

/** A button's press: its document first, then its command, or its own
 *  event. */
function press(tabId: string, b: Button) {
  focusDocument(tabId);
  if (b.command !== undefined) runAppCommand(b.command);
  else sendAppEvent(b.event, b.detail);
}

/** The heading picker: body text or a level, as Format's items set them,
 *  the caret's own ticked. */
function headingItems(
  t: Strings,
  tabId: string,
  level: number,
): ("separator" | ContextMenuItem)[] {
  const pick = (detail: string) => () => {
    focusDocument(tabId);
    runAppCommand(`insert-block:${detail}`);
  };
  return [
    {
      label: t.shortcutParagraph,
      checked: level === 0,
      onSelect: pick("paragraph"),
    },
    "separator",
    ...[1, 2, 3, 4, 5, 6].map((n) => ({
      label: fill(t.menuHeadingTemplate, { n: String(n) }),
      checked: level === n,
      onSelect: pick(`h${n}`),
    })),
  ];
}

/** What is on at the caret of one document, kept current: nothing while
 *  another document is in use. */
function useCaretBlock(tabId: string): CaretBlock {
  const block = useSyncExternalStore(subscribeCaretBlocks, () =>
    caretBlockOf(tabId),
  );
  const inUse = useSyncExternalStore(
    subscribeSplit,
    () => tabInUse() === tabId,
  );
  return inUse ? block : NO_BLOCK;
}

/** Another island's bar: its document takes the keys first, at the
 *  selection it kept, so the format lands there. */
function focusDocument(tabId: string) {
  const editor = tabElement(tabId)?.querySelector<HTMLElement>(".ProseMirror");
  if (editor && !editor.contains(document.activeElement)) focusTabEditor(tabId);
}

/** Where the page's text is drawn in the bar's pane, and what is slid to
 *  keep it there. */
function pageUnder(bar: Element | null) {
  const scroller =
    bar?.parentElement?.querySelector<HTMLElement>(".editor-scroll");
  const text = scroller?.querySelector(".ProseMirror");
  return scroller && text ? { scroller, text } : null;
}

/**
 * The bar as View › Format Bar turns it on and off under a document: it
 * fades in and out, and the page takes its new place at once but is slid
 * there from where it was read, so the text never jumps. A document that
 * opens with the bar on has it from its first frame, unmoved.
 */
export function ToggledFormatBar({
  t,
  tabId,
  side,
}: {
  t: Strings;
  tabId: string;
  /** null while the bar is off. */
  side: FormatBarSide | null;
}) {
  const on = side !== null;
  const bar = useRef<HTMLDivElement | null>(null);
  const was = useRef(on);
  // Before the presence's own effect: the room is turned back and forth
  // here to read both places, and the exit it waits on starts after.
  useLayoutEffect(() => {
    const before = { on: was.current };
    was.current = on;
    // From one side to the other the bar is one element, and the page
    // lands at once.
    if (before.on === on) return;
    const el = bar.current;
    const page = pageUnder(el);
    if (!el || !page || !motionAllowed()) return;
    const now = page.text.getBoundingClientRect();
    // As it was: the room given back, or taken away. The scroll was in
    // reach there a moment ago, so reading it moves nothing.
    el.toggleAttribute("data-room", before.on);
    const then = page.text.getBoundingClientRect();
    el.toggleAttribute("data-room", on);
    slide(page.scroller, then.left - now.left, then.top - now.top);
  }, [on]);
  const presence = usePresence(on);
  // The side it leaves from.
  const last = useRef<FormatBarSide>(side ?? "top");
  if (side) last.current = side;
  // Turned on under a document already shown: it arrives.
  const arrived = useRef(false);
  const shown = useRef(on);
  if (on && !shown.current) arrived.current = true;
  shown.current = on;
  if (!presence.mounted) return null;
  return (
    <FormatBar
      t={t}
      tabId={tabId}
      side={last.current}
      toggled={{
        ref: (el) => {
          bar.current = el;
          presence.ref(el);
        },
        closing: presence.state === "closing",
        arrived: arrived.current,
      }}
    />
  );
}

export function FormatBar({
  t,
  tabId,
  side,
  toggled,
}: {
  /** Its entrance and exit, where it can be turned off (ToggledFormatBar). */
  toggled?: {
    ref: (el: HTMLDivElement | null) => void;
    closing: boolean;
    arrived: boolean;
  };
  t: Strings;
  /** The document's edge it sits on; a phone's is always its foot. */
  side: FormatBarSide;
  /** The document it formats: a press brings it into use first (its
   *  island's pointerdown), so the menu's events reach it. */
  tabId: string;
}) {
  const block = useCaretBlock(tabId);
  const phone = usePhoneLayout();
  // A phone's follows the caret into a table or onto an image, and scrolls
  // rather than folding: its "⋯" is the editor's menu (PhoneEnd).
  const groups = phone ? phoneGroups(block) : GROUPS;
  // Narrower than its buttons, it keeps as many as fit and folds the rest,
  // from the end, into "⋯".
  const row = useRef<HTMLDivElement>(null);
  const column = !phone && side !== "top";
  useFitItems(row, ".format-bar-more", column);
  // Tooltips and menus open toward the page, clear of the next button.
  const toward = column ? (side === "left" ? "right" : "left") : undefined;
  const headings = () => headingItems(t, tabId, block.heading);
  // On a phone, closed without a pick, the document takes the keys back:
  // the keyboard stays up. Elsewhere the focus goes back to the button.
  const refocus = () => {
    if (phone) focusDocument(tabId);
  };
  const heading = useMenuButton(headings, {
    title: t.toolbarHeading,
    beside: toward,
    onClosed: refocus,
  });
  const more = useMenuButton(
    () =>
      folded(row.current).map((b): ContextMenuEntry =>
        b.picksHeading
          ? { label: b.label(t), items: headings() }
          : { label: b.label(t), onSelect: () => press(tabId, b) },
      ),
    { alignEnd: true, beside: toward, onClosed: refocus },
  );
  return (
    <div
      ref={toggled?.ref}
      className="format-bar"
      // The room the page leaves it: given up as it starts to go.
      data-room={toggled?.closing ? undefined : ""}
      data-state={toggled?.closing ? "closing" : undefined}
      data-arrived={toggled?.arrived ? "" : undefined}
      inert={toggled?.closing}
      role="toolbar"
      aria-label={t.toolbarLabel}
      aria-orientation={column ? "vertical" : undefined}
      data-side={column ? side : undefined}
      // Held with the page under it as Zen makes room over them (frame/carry.ts).
      data-frame-carry=""
      // A press leaves the caret where it was, in the document.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div ref={row} className="format-bar-row" data-frame-column="">
        {groups.map((group, g) => (
          <div key={g} className="format-bar-group">
            {group.map((b) => {
              const label = b.label(t);
              return (
                <span
                  key={label}
                  className="format-bar-item"
                  data-fit-item={phone ? undefined : ALL.indexOf(b)}
                >
                  <IconButton
                    label={label}
                    keys={b.keys}
                    hintSide={toward}
                    // A menu's button says it opens one, not that it is on.
                    pressed={b.on && !b.picksHeading ? b.on(block) : undefined}
                    onClick={b.picksHeading ? undefined : () => press(tabId, b)}
                    opens={b.picksHeading ? heading.button : undefined}
                  >
                    {b.Icon ? <b.Icon /> : b.text?.(t)}
                  </IconButton>
                </span>
              );
            })}
          </div>
        ))}
        {!phone && (
          <IconButton
            label={t.toolbarMore}
            hintSide={toward}
            className="tx-icon-button format-bar-more"
            opens={more.button}
          >
            <MoreIcon />
          </IconButton>
        )}
      </div>
      {phone && <PhoneEnd t={t} />}
      {heading.menu}
      {more.menu}
    </div>
  );
}

/** The phone's strip, shown only while typing, ends with the editor's
 *  menu for where the caret is (it has no right-click) and a key that puts
 *  the keyboard away. */
function PhoneEnd({ t }: { t: Strings }) {
  return (
    <>
      <IconButton
        label={t.toolbarMore}
        onClick={(e) => sendAppEvent(EDITOR_MORE_EVENT, e.currentTarget)}
      >
        <MoreIcon />
      </IconButton>
      <IconButton
        label={t.toolbarHideKeyboard}
        onClick={() => (document.activeElement as HTMLElement | null)?.blur()}
      >
        <HideKeyboardIcon />
      </IconButton>
    </>
  );
}
