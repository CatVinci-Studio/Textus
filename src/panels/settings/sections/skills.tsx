import { fill } from "../../../platform/i18n/fill";
import { SettingsGroup } from "../pages/SettingsGroup";
import { useCallback, useEffect, useState } from "react";
import { MODES } from "../../ai/modes";
import { useSettings } from "../../../platform/prefs/SettingsContext";
import type { Strings } from "../../../platform/i18n/strings";
import { skillText } from "../../ai/skills/texts";
import { BUILTIN_SKILLS } from "../../ai/skills/builtin";
import { listFromWorkspace } from "../../ai/chat/skill-picker";
import {
  AGENT_MODES,
  type AgentMode,
} from "../../../platform/prefs/settings-values";
import { ModeChoice } from "../../ai/chat/ModeChoice";
import type { AgentSkill } from "../../ai/types";
import { ai, type SkillListItem } from "../../../platform/ipc";
import { showConfirm } from "../../../ui/controls/app-dialog";
import { IconButton } from "../../../ui/controls/IconButton";
import { TrashIcon } from "../../../ui/controls/icons";
import { canTrashFiles } from "../../../platform/capabilities";
import { withoutCreation } from "../../ai/chat/creations";
import { Select } from "../../../ui/controls/Select";
import { SettingRow } from "./controls";
import {
  CONVENTION_PROFILES,
  conventionsLanguageName,
  conventionsProfileName,
  isConventionsValue,
} from "../../ai/writing-conventions";
import { WRITING_CONVENTIONS_AUTOMATIC } from "../../../platform/ipc-ai-types";
import { matchesWords } from "../../../platform/utils/match-words";
import { explainError } from "../../../platform/utils/error-explain";
import { createSubscribers } from "../../../platform/utils/store";
import { ShowAsButton } from "./ai-button-switch";

// Settings > Textus AI: skills and the Writing conventions row. Skills are
// files, so these rows mirror and open them rather than embedding an editor.

/** Fired after a skill changes here, so every section showing the list
 *  reloads it. */
const skillChanges = createSubscribers();
export const onSkillsChanged = skillChanges.subscribe;
export const announceChange = skillChanges.publish;

/** The skill list as Settings shows it: built-ins and the global layer.
 *  `list` is null where the backend has none. */
function useSkillList() {
  const [list, setList] = useState<SkillListItem[] | null>(null);
  const [workspaceSkills, setWorkspaceSkills] = useState<AgentSkill[]>([]);

  const reload = useCallback(() => {
    ai.listSkills(null, null)
      .then((items) => setList(Array.isArray(items) ? items : null))
      .catch(() => setList(null));
    // Both null = the global layer only, which is exactly what's editable.
    ai.loadAgentWorkspace(null, null)
      .then((ws) => setWorkspaceSkills(ws?.skills ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    reload();
    return onSkillsChanged(reload);
  }, [reload]);

  return { list, setList, workspaceSkills };
}

/** Import Skill…: picks a skill file and copies it into the global
 *  skills folder; every list showing skills reloads. */
export async function importSkill(): Promise<void> {
  await ai.importAgentSkill();
  announceChange();
}

/// The Skills row and the user's own skills under it.
/// The user's own skills, each with the modes it applies in (at least one).
/// A skill with a built-in's name says it replaces it.
export function OwnSkillsList({
  t,
  query = "",
  onFilesDeleted,
}: {
  t: Strings;
  query?: string;
  /** Tabs open on a deleted skill's files close, so they aren't saved back. */
  onFilesDeleted?: (paths: string[]) => void;
}) {
  const { settings, setSettings } = useSettings();
  const lang = settings.language;
  const { list, setList, workspaceSkills } = useSkillList();
  const madeHere = (name: string) =>
    settings.creations.some((c) => c.kind === "skill" && c.id === name);
  const [error, setError] = useState<string | null>(null);
  const own: SkillListItem[] = (
    list
      ? // Copies made by Customize… show under Built-in skills instead.
        list.filter((item) => item.source !== "builtin" && !item.basedOn)
      : listFromWorkspace(workspaceSkills)
  ).filter((item) =>
    matchesWords(
      `${item.name}\n${(item.labels?.[lang] ?? item.labels?.en)?.label ?? ""}`,
      query,
    ),
  );

  async function setOff(skill: SkillListItem, off: boolean) {
    setError(null);
    const before = list;
    setList(
      (list ?? []).map((i) => (i.name === skill.name ? { ...i, off } : i)),
    );
    try {
      await ai.setSkillOff(skill.name, skill.source, null, null, off);
      announceChange();
    } catch (err) {
      setList(before);
      setError(explainError(err, t));
    }
  }

  async function setModes(skill: SkillListItem, modes: AgentMode[]) {
    if (modes.length === 0) return;
    setError(null);
    const before = list;
    // At once on screen; put back if the backend says no.
    setList(
      (list ?? []).map((i) => (i.name === skill.name ? { ...i, modes } : i)),
    );
    try {
      await ai.setSkillModes(skill.name, skill.source, null, null, modes);
      announceChange();
    } catch (err) {
      setList(before);
      setError(explainError(err, t));
    }
  }

  async function remove(skill: SkillListItem, label: string) {
    setError(null);
    const ok = await showConfirm(
      fill(canTrashFiles ? t.skillDeleteAsk : t.skillDeleteAskMobile, {
        name: label,
      }),
      { okLabel: t.skillDelete, cancelLabel: t.cancel, danger: true },
    );
    if (!ok) return;
    try {
      const deleted = await ai.deleteGlobalSkill(skill.name);
      setList((list ?? []).filter((i) => i.name !== skill.name));
      setSettings({
        creations: withoutCreation(settings.creations, "skill", skill.name),
      });
      announceChange();
      if (deleted.length > 0) onFilesDeleted?.(deleted);
    } catch (err) {
      setError(explainError(err, t));
    }
  }

  if (own.length === 0)
    return (
      <p className="tx-list-note">
        {query.trim()
          ? fill(t.skillPickerNoMatch, { query: query.trim() })
          : fill(t.skillsInstalledNone, { section: t.extensionsAvailable })}
      </p>
    );
  return (
    <div className="settings-skill-list">
      {error && (
        <div className="settings-error" role="alert">
          {error}
        </div>
      )}
      {own.map((skill) => {
        const words = skill.labels?.[lang] ?? skill.labels?.en;
        const shadows = skill.overridesBuiltin;
        const modes = skill.modes ?? ["write"];
        return (
          <div
            key={skill.name}
            className="settings-skill-item"
            data-skill={skill.name}
            data-off={skill.off ? "" : undefined}
          >
            <span className="settings-skill-text">
              <span className="settings-skill-title">
                <span className="settings-skill-name">
                  {words?.label ?? skill.name}
                </span>
                {(shadows || skill.source === "project") && (
                  <span className="tx-badge">
                    {shadows ? t.agentSkillsShadows : t.skillGroupProject}
                  </span>
                )}
                {madeHere(skill.name) && (
                  <span className="tx-badge">{t.madeByTextusAi}</span>
                )}
              </span>
              <span className="tx-truncate settings-skill-desc">
                <span className="settings-builtin-skill-name">
                  /{skill.name}
                </span>
                {` · ${words?.hint ?? skill.description}`}
              </span>
            </span>
            <span className="settings-skill-modes">
              <ModeChoice
                t={t}
                modes={modes}
                disabled={skill.off}
                onChange={(next) => void setModes(skill, next)}
              />
            </span>
            {!skill.off && (
              <ShowAsButton
                t={t}
                name={skill.name}
                label={words?.label ?? skill.name}
              />
            )}
            {skill.source === "global" && (
              <IconButton
                label={t.skillDelete}
                onClick={() => void remove(skill, words?.label ?? skill.name)}
              >
                <TrashIcon />
              </IconButton>
            )}
            {/* Off for now, its modes kept for when it comes back on. */}
            <input
              type="checkbox"
              className="tx-switch"
              role="switch"
              aria-label={words?.label ?? skill.name}
              checked={!skill.off}
              onChange={(e) => void setOff(skill, !e.target.checked)}
            />
          </div>
        );
      })}
    </div>
  );
}

/// The built-in skills by mode, always on. Customize… copies one into the
/// global skills folder and opens it; Reset deletes the copy.
export function BuiltinSkillsSection({
  t,
  onOpenFile,
  onFilesDeleted,
  onClose,
  bare = false,
  title,
}: {
  t: Strings;
  /** Its rows only, for a section that lists them with others. */
  bare?: boolean;
  /** The group's title where the page's own name already says "skills". */
  title?: string;
  onOpenFile: (path: string) => void;
  onFilesDeleted?: (paths: string[]) => void;
  onClose: () => void;
}) {
  const { settings } = useSettings();
  const lang = settings.language;
  const { list } = useSkillList();
  const [error, setError] = useState<string | null>(null);
  const failed = (err: unknown) => setError(explainError(err, t));

  // One item per name: the built-in, a Customize… copy (`basedOn`), or the
  // user's own skill that replaces it outright.
  const item = (name: string) => list?.find((i) => i.name === name);
  const isCopy = (i: SkillListItem | undefined) =>
    !!i && i.source !== "builtin" && !!i.basedOn;
  const isOwn = (i: SkillListItem | undefined) =>
    !!i && i.source !== "builtin" && !i.basedOn;

  async function openCopy(name: string) {
    setError(null);
    try {
      const path = await ai.customizeBuiltinSkill(name);
      announceChange();
      onClose(); // the editor is behind the settings panel
      onOpenFile(path);
    } catch (err) {
      failed(err);
    }
  }

  async function reset(name: string, label: string) {
    setError(null);
    const ok = await showConfirm(
      fill(t.agentSkillsResetConfirm, { name: label }),
      { okLabel: t.agentSkillsReset, cancelLabel: t.cancel, danger: true },
    );
    if (!ok) return;
    try {
      const deleted = await ai.resetBuiltinSkill(name);
      announceChange();
      if (Array.isArray(deleted) && deleted.length > 0) {
        onFilesDeleted?.(deleted);
      }
    } catch (err) {
      failed(err);
    }
  }

  const rows = (
    <>
      {error && (
        <div className="settings-error" role="alert">
          {error}
        </div>
      )}
      {AGENT_MODES.map((mode) => ({
        mode,
        names: BUILTIN_SKILLS.filter((s) => s.mode === mode),
      }))
        .filter(({ names }) => names.length > 0)
        .map(({ mode, names }) => (
          <div
            key={mode}
            className="settings-builtin-category"
            role="group"
            aria-label={t[MODES[mode].label]}
            data-mode={mode}
          >
            <div
              className="tx-list-heading settings-builtin-category-title"
              aria-hidden="true"
            >
              {t[MODES[mode].label]}
            </div>
            {names.map(({ name }) => {
              const text = skillText(lang, name);
              const current = item(name);
              const customized = isCopy(current);
              const own = isOwn(current);
              // The copy predates the bundled built-in's latest version.
              const outdated = customized && !!current?.builtinUpdated;
              return (
                <div
                  key={name}
                  className="settings-row settings-builtin-skill"
                  data-skill={name}
                >
                  <div className="settings-row-text">
                    <div className="settings-row-label">
                      {text.label}
                      <span className="tx-badge" data-search-ignore>
                        {customized
                          ? t.agentSkillsCustomized
                          : own
                            ? t.agentSkillsShadows
                            : t.agentSkillsBuiltinTag}
                      </span>
                      {outdated && (
                        <span
                          className="tx-badge"
                          data-tone="accent"
                          data-search-ignore
                        >
                          {t.agentSkillsBuiltinUpdated}
                        </span>
                      )}
                    </div>
                    <div className="settings-row-hint">
                      <span className="settings-builtin-skill-name">
                        /{name}
                      </span>
                      {" · "}
                      {text.hint}
                    </div>
                    {outdated && (
                      <div className="settings-row-hint settings-skill-update-hint">
                        {t.agentSkillsBuiltinUpdatedHint}
                      </div>
                    )}
                  </div>
                  <div className="settings-row-control">
                    <span className="settings-skill-actions">
                      {own || customized ? (
                        <button
                          className="tx-button text-button settings-inline-button"
                          aria-label={`${t.agentSkillsOpen}: ${text.label}`}
                          onClick={() => openCopy(name)}
                        >
                          {t.agentSkillsOpen}
                        </button>
                      ) : (
                        <button
                          className="tx-button text-button settings-inline-button"
                          aria-label={`${t.agentSkillsCustomize}: ${text.label}`}
                          onClick={() => openCopy(name)}
                        >
                          {t.agentSkillsCustomize}
                        </button>
                      )}
                      {customized && (
                        <button
                          className="tx-button text-button settings-inline-button"
                          aria-label={`${t.agentSkillsReset}: ${text.label}`}
                          onClick={() => reset(name, text.label)}
                        >
                          {t.agentSkillsReset}
                        </button>
                      )}
                    </span>
                    <ShowAsButton t={t} name={name} label={text.label} />
                  </div>
                </div>
              );
            })}
          </div>
        ))}
    </>
  );
  if (bare) return rows;
  return (
    <SettingsGroup title={title ?? t.agentSkillsBuiltin}>{rows}</SettingsGroup>
  );
}

/// Writing conventions: Automatic, or one profile, grouped by document
/// language.
export function WritingConventionsRow({ t }: { t: Strings }) {
  const { settings, setSettings } = useSettings();
  const lang = settings.language;
  const value = settings.writingConventions;
  const known = isConventionsValue(value);
  return (
    <SettingRow label={t.writingConventionsLabel}>
      <Select
        className="settings-select"
        aria-label={t.writingConventionsLabel}
        value={value}
        onChange={(e) => setSettings({ writingConventions: e.target.value })}
      >
        <option value={WRITING_CONVENTIONS_AUTOMATIC}>
          {t.writingConventionsAuto}
        </option>
        {/* A newer build's profile stays selectable, by its own name. */}
        {!known && <option value={value}>{value}</option>}
        {CONVENTION_PROFILES.map((group) => (
          <optgroup
            key={group.language}
            label={conventionsLanguageName(lang, group.language)}
          >
            {group.profiles.map((profile) => (
              <option key={profile} value={profile}>
                {conventionsProfileName(t, lang, profile)}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
    </SettingRow>
  );
}
