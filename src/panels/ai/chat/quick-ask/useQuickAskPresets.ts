import { useEffect, type RefObject } from "react";
import type { PanelMode } from "../../../../platform/prefs/settings-values";
import { takeQuickAskPresets } from "../composer-asks";
import { presetMessage, type AiPreset } from "./ai-presets";
import { useLatest } from "../../../../platform/utils/hooks/useLatest";

/**
 * A composer sends a one-click action as if the writer had typed it: in
 * the preset's mode, once the workspace's skills are known so its `/skill`
 * resolves as typed would. Quick Ask's takes the editor menu's; the
 * panel's is handed its buttons' through its handle.
 */
export interface QuickAskPresetsHost {
  /** This composer is Quick Ask's. */
  on: boolean;
  /** The action waiting to be sent, and setting it. */
  asked: AiPreset | null;
  setAsked: (preset: AiPreset | null) => void;
  input: RefObject<HTMLTextAreaElement | null>;
  mode: PanelMode;
  setMode: (mode: PanelMode) => void;
  submit: (text: string) => void;
}

export function useQuickAskPresets({
  on,
  input,
  asked,
  setAsked,
  skills,
  skillsLoaded,
  mode,
  setMode,
  submit,
}: QuickAskPresetsHost & {
  skills: readonly { name: string }[];
  skillsLoaded: boolean;
}) {
  // New each render; read on the render that sends.
  const latest = useLatest({ submit, setMode });
  useEffect(() => {
    if (!on) return;
    return takeQuickAskPresets(setAsked, () => {
      const el = input.current;
      return !!el && el.getClientRects().length > 0;
    });
  }, [on, input, setAsked]);
  useEffect(() => {
    if (!asked) return;
    // Sent on the render that has its mode, so `submit` reads that mode.
    if (mode !== asked.mode) return latest.current.setMode(asked.mode);
    if (!skillsLoaded) return;
    setAsked(null);
    latest.current.submit(presetMessage(asked, skills));
  }, [asked, setAsked, mode, skillsLoaded, skills, latest]);
}
