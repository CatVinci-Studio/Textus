import { fill } from "../../../platform/i18n/fill";
import type { Settings } from "../../../platform/prefs/SettingsContext";
import type { Strings } from "../../../platform/i18n/strings";
import { showNotice } from "../../../ui/controls/notices";
import { keepInList, uiList } from "../../../platform/storage/ui-state";
import type { Requirement } from "../store/manifest-types";
import { pluginName, pluginRecord, windowInfo } from "../store/plugin-records";
import {
  requirementLabel,
  requirementMet,
  turnOnRequirement,
} from "../store/requirements";

const BACKGROUND: Requirement = { setting: "runInBackground" };
/** Told in this window, should ui-state not be kept (no settings file). */
const toldNow = new Set<string>();

export type SettingsAccess = () => {
  settings: Settings;
  setSettings: (patch: Partial<Settings>) => void;
};
/** The window's settings, while it is connected (schedule-window.ts). */
let windowSettings: SettingsAccess | null = null;
/** Plugins that scheduled before the window's settings were connected. */
const waiting = new Set<string>();

export function setNoticeSettings(access: SettingsAccess): void {
  windowSettings = access;
  for (const id of waiting) pluginScheduled(id);
  waiting.clear();
}

/** Lets go of `access`, unless a later connection has replaced it: a
 *  window's connections can end after the next one has begun. */
export function clearNoticeSettings(access: SettingsAccess): void {
  if (windowSettings === access) windowSettings = null;
}

/** A plugin scheduled a job, from its code or its background code. */
export function pluginScheduled(id: string): void {
  const record = pluginRecord(id);
  const access = windowSettings?.();
  if (!access) waiting.add(id);
  else if (record)
    tellOfScheduling(
      id,
      pluginName(record),
      windowInfo().strings(),
      access.settings,
      access.setSettings,
    );
}

/** With background mode off, the first time a plugin schedules a job a
 *  notice says its jobs fire only while Textus runs, with a button that
 *  turns background mode on. */
function tellOfScheduling(
  plugin: string,
  name: string,
  t: Strings,
  settings: Settings,
  setSettings: (patch: Partial<Settings>) => void,
): void {
  if (requirementMet(BACKGROUND, settings)) return;
  if (uiList("pluginsToldOfSchedule").includes(plugin) || toldNow.has(plugin))
    return;
  toldNow.add(plugin);
  keepInList("pluginsToldOfSchedule", plugin, true);
  showNotice(
    fill(t.pluginScheduleNotice, {
      name,
      setting: requirementLabel(BACKGROUND, t),
    }),
    {
      source: name,
      action: {
        label: t.pluginTurnOn,
        run: () => setSettings(turnOnRequirement(BACKGROUND)),
      },
    },
  );
}
