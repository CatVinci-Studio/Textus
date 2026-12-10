// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { EditorRunner } from "../useEditorRunner";
import { useFocusModeRefresh } from "./useFocusModeRefresh";
import { standIn } from "../../platform/utils/stand-in";

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("zen");
});

/** A runner over an editor that counts what is dispatched to it. */
function counted() {
  const dispatch = vi.fn();
  const view = { dispatch, state: { tr: { setMeta: () => ({}) } } };
  const run = standIn<EditorRunner>((fn: (ctx: unknown) => unknown) =>
    fn({ get: () => view }),
  );
  return { run, dispatch };
}

it("an editor brought to the front updates nothing while neither typewriter nor zen draws", () => {
  const { run, dispatch } = counted();
  const { rerender } = renderHook(
    ({ active, typewriter }) => useFocusModeRefresh(run, active, typewriter),
    { initialProps: { active: false, typewriter: false } },
  );
  // A click into its island and out again, twice.
  for (const active of [true, false, true, false])
    rerender({ active, typewriter: false });
  expect(dispatch).not.toHaveBeenCalled();
  // Typewriter on: brought to the front, it centres the caret again.
  rerender({ active: true, typewriter: true });
  expect(dispatch).toHaveBeenCalledTimes(1);
  rerender({ active: false, typewriter: true });
  rerender({ active: true, typewriter: true });
  expect(dispatch).toHaveBeenCalledTimes(2);
  // Turned off: once more, to stop centring.
  rerender({ active: true, typewriter: false });
  expect(dispatch).toHaveBeenCalledTimes(3);
  // In zen, its focus follows the editor in front.
  document.documentElement.classList.add("zen");
  rerender({ active: false, typewriter: false });
  rerender({ active: true, typewriter: false });
  expect(dispatch).toHaveBeenCalledTimes(4);
});
