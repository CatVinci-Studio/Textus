import { useEffect, useMemo, useState } from "react";
import { ai, type SkillListItem } from "../../../../platform/ipc";
import { useSettings } from "../../../../platform/prefs/SettingsContext";
import { aiButtons, type AiButton } from "./ai-presets";

// The last list read, so a menu opened again shows its skills at once.
let lastSkills: SkillListItem[] = [];

/** The buttons in force, the skills added among them read for `docPath`'s
 *  folder (only once any is added). */
export function useAiButtons(
  docPath: string | null,
  workspaceRoot: string | null,
): AiButton[] {
  const { settings, t } = useSettings();
  const { aiButtonsHidden, aiButtonsAdded, aiTranslateTo, language } = settings;
  const [skills, setSkills] = useState(lastSkills);
  const wantsSkills = aiButtonsAdded.length > 0;
  useEffect(() => {
    if (!wantsSkills) return;
    let cancelled = false;
    ai.listSkills(docPath, workspaceRoot)
      .then((list) => {
        if (cancelled || !Array.isArray(list)) return;
        lastSkills = list;
        setSkills(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [wantsSkills, aiButtonsAdded, docPath, workspaceRoot]);
  return useMemo(
    () =>
      aiButtons(
        t,
        language,
        { aiButtonsHidden, aiButtonsAdded, aiTranslateTo },
        skills,
      ),
    [t, language, aiButtonsHidden, aiButtonsAdded, aiTranslateTo, skills],
  );
}
