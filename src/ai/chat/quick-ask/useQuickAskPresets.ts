import { useEffect, useState, type RefObject } from "react";
import type { PanelMode } from "../../../prefs/settings-values";
import { takeQuickAskPresets } from "../composer-asks";
import { presetMessage, type AiPreset } from "./ai-presets";
import { useLatest } from "../../../utils/hooks/useLatest";

/**
 * Quick Ask's composer takes the editor menu's one-click actions and sends
 * each as if the writer had typed it: in the preset's mode, once the
 * workspace's skills are known so its `/skill` resolves as typed would.
 */
export interface QuickAskPresetsHost {
  /** This composer is Quick Ask's. */
  on: boolean;
  input: RefObject<HTMLTextAreaElement | null>;
  mode: PanelMode;
  setMode: (mode: PanelMode) => void;
  submit: (text: string) => void;
}

export function useQuickAskPresets({
  on,
  input,
  skills,
  skillsLoaded,
  mode,
  setMode,
  submit,
}: QuickAskPresetsHost & {
  skills: readonly { name: string }[];
  skillsLoaded: boolean;
}) {
  const [asked, setAsked] = useState<AiPreset | null>(null);
  // New each render; read on the render that sends.
  const latest = useLatest({ submit, setMode });
  useEffect(() => {
    if (!on) return;
    return takeQuickAskPresets(setAsked, () => {
      const el = input.current;
      return !!el && el.getClientRects().length > 0;
    });
  }, [on, input]);
  useEffect(() => {
    if (!asked) return;
    // Sent on the render that has its mode, so `submit` reads that mode.
    if (mode !== asked.mode) return latest.current.setMode(asked.mode);
    if (!skillsLoaded) return;
    setAsked(null);
    latest.current.submit(presetMessage(asked, skills));
  }, [asked, mode, skillsLoaded, skills, latest]);
}
