import { useRef, useState } from "react";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { useMenuButton } from "../../ui/controls/useMenuButton";
import { Presence } from "../../ui/motion/usePresence";
import { MoreIcon } from "../../ui/controls/icons";
import { Tooltip } from "../../ui/controls/Tooltip";
import { runAppCommand } from "../../ui/registry/commands";
import { SHOW_OUTLINE_EVENT } from "../../platform/utils/events";
import { useWindowEvent } from "../../platform/utils/hooks/useWindowEvent";
import type { ViewModeChoice } from "../../ui/registry/menu/command-state";
import { viewModeItems } from "../view-mode-items";
import { OutlineMenu } from "./OutlineMenu";

/**
 * The document's own actions, behind a phone's ⋯: its outline, find and
 * replace, source mode, its editing views and the share sheet. They are the
 * same commands the menus run, so nothing here is a second way to change the document.
 */
export function DocumentMenu({
  title,
  content,
  tabId,
  viewMode,
}: {
  /** The document's name, over its actions. */
  title: string;
  /** Its text, for the outline. */
  content: string;
  /** The tab whose editor the outline scrolls. */
  tabId: string;
  /** The view it is in now. */
  viewMode: ViewModeChoice;
}) {
  const { t } = useSettings();
  const [outlineAt, setOutlineAt] = useState<{
    x: number;
    y: number;
    anchor: HTMLElement | null;
  } | null>(null);
  const button = useRef<HTMLElement | null>(null);
  const showOutline = () => {
    const el = button.current;
    const box = el?.getBoundingClientRect();
    if (box) setOutlineAt({ x: box.right, y: box.bottom + 4, anchor: el });
  };
  // The outline's key (a phone's keyboard) opens it here too.
  useWindowEvent(SHOW_OUTLINE_EVENT, showOutline);
  const more = useMenuButton(
    () => [
      { label: t.outlineTab, onSelect: showOutline },
      {
        label: t.menuFindReplace,
        onSelect: () => runAppCommand("find-replace"),
      },
      {
        label: t.menuToggleSourceMode,
        onSelect: () => runAppCommand("toggle-source-mode"),
      },
      {
        label: t.viewModeLabel,
        items: viewModeItems(t, viewMode, (_, command) =>
          runAppCommand(command),
        ),
      },
      { label: t.menuShare, onSelect: () => runAppCommand("share") },
    ],
    { title, alignEnd: true },
  );
  return (
    <>
      <Tooltip text={t.docMore} description={null}>
        <button
          type="button"
          className="window-bar-toggle document-menu-button"
          aria-label={t.docMore}
          {...more.button}
          ref={(el) => {
            more.button.ref(el);
            button.current = el;
          }}
        >
          <MoreIcon />
        </button>
      </Tooltip>
      {more.menu}
      <Presence show={outlineAt !== null}>
        {outlineAt && (
          <OutlineMenu
            content={content}
            tabId={tabId}
            at={outlineAt}
            onClose={() => setOutlineAt(null)}
          />
        )}
      </Presence>
    </>
  );
}
