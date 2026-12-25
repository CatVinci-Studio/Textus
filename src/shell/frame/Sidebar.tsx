import { useCallback, useReducer, useState } from "react";
import { focusQuietly } from "../../ui/controls/focus-return";
import { useSidebarFrame } from "./useSidebarFrame";
import { useSideToTop } from "../../ui/layout/useBarLayout";
import type { PresenceHandle } from "../../ui/motion/usePresence";
import { usePhoneLayout } from "../../ui/controls/usePhoneLayout";
import { ResizeHandle } from "../../ui/controls/ResizeHandle";
import type { Strings } from "../../platform/i18n/strings";
import { railShown, type SidebarTabId } from "./useSidePanels";
import type { useSidebarWidth } from "./sidebar-width";
import type { OpenFolder } from "../useOpenFolder";
import { ActivityRail } from "./ActivityRail";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { railTabs, sidebarTab } from "./sidebar-tabs";
import {
  ViewActionsHost,
  ViewTitleActions,
} from "../../panels/plugins/views/view-title-actions";
import type {
  FileOpenHow,
  SearchHitPlace,
} from "../../panels/files/tree-shared";
import { usePanelSwitchMotion } from "./sidebar-tab";

/** Closed by a rail button that goes with it (the rail turned off, a
 *  phone's under the page): the keyboard goes to the bar's sidebar
 *  button now, as the button it was on is about to go - not to the page's
 *  top once it has. */
function focusBackToToggle() {
  const toggle = document.querySelector<HTMLElement>(
    ".window-bar-sidebar-toggle",
  );
  if (toggle) focusQuietly(toggle);
}

/** The left sidebar, with the activity rail that switches its tabs. */
export function Sidebar({
  open,
  presence,
  closing,
  mode,
  onModeChange,
  width,
  openFolder,
  activePath,
  activeContent,
  activeIsDocument,
  activeTabId,
  onToggle,
  onClose,
  onOpenFile,
  onEntryMoved,
  focusRequest,
  onFocusHandled,
  t,
}: {
  open: boolean;
  presence: PresenceHandle;
  closing: boolean;
  mode: SidebarTabId;
  onModeChange: (mode: SidebarTabId) => void;
  width: ReturnType<typeof useSidebarWidth>;
  openFolder: OpenFolder;
  activePath: string | null;
  activeContent: string;
  activeIsDocument: boolean;
  activeTabId: string;
  onToggle: () => void;
  onClose: () => void;
  /** `beside`: in a split beside the document in front. */
  /** `line`: a line found in it, to go to (1-based). */
  onOpenFile: (path: string, how?: FileOpenHow, at?: SearchHitPlace) => void;
  /** A file or folder was dragged into another folder in the tree. */
  onEntryMoved: (from: string, to: string) => void;
  /** The panel asked to take the keyboard as it was called out, by id. */
  focusRequest: SidebarTabId | null;
  onFocusHandled: () => void;
  t: Strings;
}) {
  // The tab chosen, or Files for one no longer there.
  const shown = sidebarTab(mode);
  // A tab dragged: drawn again in its new order.
  const [, moved] = useReducer((n: number) => n + 1, 0);
  const { settings } = useSettings();
  // Under the window bar the header's line is covered, and with no name to
  // draw it is folded away (activity-rail.css): a plugin's buttons for its
  // panel go to the top of the panel instead.
  const titleShown = useSideToTop() && settings.sidebarTitleShown;
  // The panel puts its buttons at its search row's end (ViewActionsHost).
  const [paneHoldsActions, setPaneHoldsActions] = useState(false);
  const phone = usePhoneLayout();
  // The name's row moves the window, as the bar beside it does.
  const dragRow = !phone;
  const frame = useSidebarFrame(open, !phone, width.width);
  const presenceRef = presence.ref;
  const asideRef = useCallback(
    (el: HTMLElement | null) => {
      presenceRef(el);
      frame.current = el;
    },
    [presenceRef, frame],
  );
  const body = usePanelSwitchMotion(shown.id, open);
  // The rail turned off comes with the sidebar and goes with it.
  const rail = railShown(settings, open, phone);
  return (
    <>
      {rail && (
        <ActivityRail
          tabs={railTabs()}
          shownId={shown.id}
          sidebarOpen={open}
          onSelect={(id) => {
            // Opened first: Search's own way in opens it outright too.
            if (!open) onToggle();
            onModeChange(id);
          }}
          onCloseSidebar={() => {
            const railGoes = !railShown(settings, false, phone);
            onToggle();
            if (railGoes) focusBackToToggle();
          }}
          onReorder={moved}
          t={t}
        />
      )}
      <aside
        ref={asideRef}
        aria-label={t.menuToggleSidebar}
        className={`sidebar ${open ? "" : "sidebar-collapsed"}`}
      >
        {/* Contents render only while open, and are inert while sliding
          away, so Tab can't land on a collapsed sidebar's buttons. */}
        {presence.mounted && (
          <>
            {/* At the window's top it is the bar's row there: its bare
                room and its name move the window. */}
            <div
              className="sidebar-header"
              inert={closing || undefined}
              data-tauri-drag-region={dragRow || undefined}
            >
              {/* With the rail holding the tabs, the pressed rail icon names
                  the panel: the name is kept for a screen reader only, and
                  the header is just the window bar's row (activity-rail.css).
                  Without the rail its tabs are here. */}
              {/* A plugin's buttons for its panel (menus "view/title")
                  end the name's line: no row of their own. */}
              <h2
                className="tx-pane-title sidebar-title"
                data-tauri-drag-region={dragRow || undefined}
              >
                {shown.label(t)}
              </h2>
              {titleShown && !paneHoldsActions && (
                <ViewTitleActions view={shown.id} />
              )}
            </div>
            <div
              ref={body}
              className="sidebar-body"
              inert={closing || undefined}
            >
              {!titleShown && !paneHoldsActions && (
                <ViewTitleActions view={shown.id} />
              )}
              <ViewActionsHost.Provider value={setPaneHoldsActions}>
                <shown.Panel
                  t={t}
                  openFolder={openFolder}
                  activePath={activePath}
                  activeContent={activeContent}
                  activeIsDocument={activeIsDocument}
                  activeTabId={activeTabId}
                  onOpenFile={onOpenFile}
                  onClose={onClose}
                  onEntryMoved={onEntryMoved}
                  focusRequest={focusRequest === shown.id}
                  onFocusHandled={onFocusHandled}
                />
              </ViewActionsHost.Provider>
            </div>
            {/* A phone's sidebar keeps the width the layout gives it. */}
            {!phone && (
              <ResizeHandle
                className="sidebar-resizer"
                edge="right"
                size={width.width}
                min={width.min}
                max={width.max}
                onResize={width.setWidth}
                onReset={width.resetWidth}
                label={t.sidebarResize}
              />
            )}
          </>
        )}
      </aside>
    </>
  );
}
