import type { ComponentType } from "react";
import type { Strings } from "../../platform/i18n/strings";
import { useSettings } from "../../platform/prefs/SettingsContext";
import type { DocTab } from "../../editor/document/doc-tabs";
import { textFileOf } from "../../editor/document/document-name";
import { tabReadOnly } from "../../editor/document/read-only";
import {
  ReadingViewIcon,
  RichViewIcon,
  SourceViewIcon,
  SplitViewIcon,
} from "../../ui/controls/icons";
import { Tooltip } from "../../ui/controls/Tooltip";
import { useMenuButton } from "../../ui/controls/useMenuButton";
import {
  viewModeNow,
  type ViewModeChoice,
} from "../../ui/registry/menu/command-state";
import { viewModeItems } from "../view-mode-items";

const ICONS: Record<ViewModeChoice, ComponentType> = {
  default: RichViewIcon,
  source: SourceViewIcon,
  split: SplitViewIcon,
  "read-only": ReadingViewIcon,
};

/** A document with a view to choose: a text file is always its source, and
 *  the licenses are always read. */
const hasViews = (tab: DocTab) =>
  !textFileOf(tab.path) && tab.helpDoc !== "licenses";

/** The view the document is in, beside its count; pressed, View › Mode's
 *  four (#930). */
export function ViewModeButton({
  tab,
  onChoose,
  t,
}: {
  tab: DocTab;
  onChoose: (mode: ViewModeChoice) => void;
  t: Strings;
}) {
  const { settings } = useSettings();
  const now = viewModeNow({
    readOnly: tabReadOnly(tab),
    sourceMode: tab.sourceMode && !tab.splitView,
    splitView: tab.sourceMode && !!tab.splitView,
  });
  const { button, menu } = useMenuButton(
    () => viewModeItems(t, now, onChoose, settings.shortcuts),
    { title: t.viewModeLabel, alignEnd: true },
  );
  if (!hasViews(tab)) return null;
  const Icon = ICONS[now];
  return (
    <>
      <Tooltip text={t.viewModeLabel} side="above">
        <button
          type="button"
          className="view-mode-button"
          aria-label={t.viewModeLabel}
          {...button}
        >
          <Icon />
        </button>
      </Tooltip>
      {menu}
    </>
  );
}
