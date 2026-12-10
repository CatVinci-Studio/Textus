import { Suspense, useRef } from "react";
import { useWindowEvent } from "../../platform/utils/hooks/useWindowEvent";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { useMenuOpen } from "../../ui/controls/useMenuOpen";
import { usePressOpen } from "../../ui/controls/press-open";
import { usePluginMenuEntries } from "../../panels/plugins/contributions/usePluginMenu";
import { Presence } from "../../ui/motion/usePresence";
import { AppMenu } from "./app-menu-lazy";
import {
  buildAppMenu,
  menuBarSections,
  NO_RECENTS,
} from "../../ui/registry/menu/app-menu-model";
import { type MenuChecks } from "../../ui/registry/menu/command-state";

/**
 * The app menu's top level laid out along the window bar, where the app
 * draws the frame and the menu bar setting is on. Behaves like a native
 * menu bar: hover or ← / → move between open lists.
 */
export function MenuBar({ checks }: { checks?: MenuChecks }) {
  const { t, settings } = useSettings();
  const pluginEntries = usePluginMenuEntries(settings.language);
  const titles = menuBarSections(
    buildAppMenu(t, settings.shortcuts, NO_RECENTS, checks, pluginEntries),
  ).map((section) => section.label);
  const { open, show, close, ref } = useMenuOpen<{
    index: number;
    x: number;
    y: number;
  }>();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  // ← / → walk the bar while a list is open; on the window, since the focus
  // may be on a title.
  useWindowEvent("keydown", (e) => {
    const key = (e as KeyboardEvent).key;
    if (!open || (key !== "ArrowLeft" && key !== "ArrowRight")) return;
    e.preventDefault();
    const step = key === "ArrowRight" ? 1 : -1;
    openAt((open.index + step + titles.length) % titles.length);
  });

  const openAt = (index: number) => {
    const button = buttons.current[index];
    if (!button) return;
    const rect = button.getBoundingClientRect();
    show({ index, x: rect.left, y: rect.bottom + 2 });
  };

  // The mouse's press opens a title's list (and closes it when pressed
  // again), as a menu button's does; let go over a row, it chooses it.
  const press = usePressOpen((trigger) => {
    const index = buttons.current.indexOf(trigger as HTMLButtonElement);
    if (open?.index === index) {
      close();
      return false;
    }
    openAt(index);
    return true;
  }, '[data-floating-menu] [role^="menuitem"]');

  return (
    <div
      ref={ref}
      className="window-menu-bar"
      role="menubar"
      aria-label={t.appMenu}
    >
      {titles.map((title, index) => (
        <button
          key={title}
          ref={(el) => {
            buttons.current[index] = el;
          }}
          type="button"
          role="menuitem"
          className="window-menu-bar-title"
          aria-haspopup="menu"
          aria-expanded={open?.index === index}
          // Pressed, it keeps the focus where it was: that is where the
          // list gives it back (the editor, after Format › Heading 2).
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => {
            if (open && open.index !== index) openAt(index);
          }}
          onPointerDown={press.onPointerDown}
          onClick={(e) => {
            if (press.ownClick(e)) return;
            if (open?.index === index) return close();
            openAt(index);
          }}
        >
          {title}
        </button>
      ))}
      <Presence show={open !== null}>
        {open && (
          // A list of its own per title, so the arrow keys start on its
          // first row each time.
          <Suspense fallback={null}>
            <AppMenu
              key={open.index}
              x={open.x}
              y={open.y}
              section={open.index}
              onClose={close}
              anchor={ref.current}
              checks={checks}
            />
          </Suspense>
        )}
      </Presence>
    </div>
  );
}
