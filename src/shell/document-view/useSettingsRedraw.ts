import { useEffect, useRef } from "react";
import { editorViewCtx } from "@milkdown/kit/core";
import type { EditorRunner } from "../../editor/useEditorRunner";
import type { Settings } from "../../platform/prefs/SettingsContext";
import {
  CONFIG_KEYS,
  configChange,
  type ConfigKey,
} from "../../editor/config-channel";

/**
 * The settings the editor's drawing reads (language, line numbers,
 * swatches, diagrams, formulas, line breaks), told to its plugins as they
 * change: one transaction naming the keys that did (config-channel.ts).
 */
export function useSettingsRedraw(run: EditorRunner, settings: Settings) {
  const last = useRef<Pick<Settings, ConfigKey> | null>(null);
  useEffect(() => {
    const now = Object.fromEntries(
      CONFIG_KEYS.map((key) => [key, settings[key]]),
    ) as Pick<Settings, ConfigKey>;
    const was = last.current;
    last.current = now;
    const keys = was ? CONFIG_KEYS.filter((key) => was[key] !== now[key]) : [];
    if (!keys.length) return;
    run((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(configChange(view.state, keys));
    });
  }, [settings, run]);
}
