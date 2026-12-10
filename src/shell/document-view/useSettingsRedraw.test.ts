// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import { EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { Schema } from "@milkdown/kit/prose/model";
import { editorViewCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { DEFAULT_SETTINGS } from "../../platform/prefs/settings-table";
import type { Settings } from "../../platform/prefs/settings-types";
import { configChanged } from "../../editor/config-channel";
import { useSettingsRedraw } from "./useSettingsRedraw";
import { standIn } from "../../platform/utils/stand-in";

const schema = new Schema({
  nodes: { doc: { content: "text*" }, text: {} },
});

it("tells the editor which drawing settings changed, and nothing for others", () => {
  const sent: Transaction[] = [];
  const view = {
    state: EditorState.create({ schema }),
    dispatch: (tr: Transaction) => sent.push(tr),
  };
  const ctx = { get: (slice: unknown) => slice === editorViewCtx && view };
  const run = <T>(fn: (c: Ctx) => T) => fn(standIn<Ctx>(ctx));
  const { rerender } = renderHook(
    ({ settings }) => useSettingsRedraw(run, settings),
    { initialProps: { settings: DEFAULT_SETTINGS as Settings } },
  );
  expect(sent).toHaveLength(0);
  rerender({
    settings: { ...DEFAULT_SETTINGS, colorSwatches: "everywhere" } as Settings,
  });
  expect(sent).toHaveLength(1);
  expect(configChanged(sent[0], "colorSwatches")).toBe(true);
  expect(configChanged(sent[0], "language", "enableMath")).toBe(false);
  // A setting the drawing doesn't read: no transaction at all.
  rerender({
    settings: {
      ...DEFAULT_SETTINGS,
      colorSwatches: "everywhere",
      typewriterMode: !DEFAULT_SETTINGS.typewriterMode,
    } as Settings,
  });
  expect(sent).toHaveLength(1);
});
