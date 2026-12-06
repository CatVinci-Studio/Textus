// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const instance = vi.hoisted(() => ({
  current: [false, () => undefined] as [boolean, () => unknown],
}));
vi.mock("@milkdown/react", () => ({ useInstance: () => instance.current }));

import { useEditorRunner } from "./useEditorRunner";

describe("useEditorRunner", () => {
  it("answers undefined while no editor is there, loaded or not", () => {
    const { result } = renderHook(() => useEditorRunner());
    expect(result.current(() => 1)).toBeUndefined();
  });

  it("runs on the editor's Ctx once there is one", () => {
    instance.current = [
      false,
      () => ({ action: (fn: (ctx: string) => unknown) => fn("ctx") }),
    ];
    const { result } = renderHook(() => useEditorRunner());
    expect(result.current((ctx) => ctx)).toBe("ctx");
  });
});
