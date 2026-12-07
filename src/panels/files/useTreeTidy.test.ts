// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { DiskState } from "../../platform/bindings/files";
import type { TreeSelection } from "./tree-selection";

const states = vi.hoisted(() => new Map<string, DiskState>());
vi.mock("../../platform/ipc", () => ({
  fs: { diskState: async (path: string) => states.get(path) },
}));
const { useTreeTidy } = await import("./useTreeTidy");

it("lets go of a picked row the disk says is gone, not one on a drive that can't be looked at now", async () => {
  states.set("/n/gone.md", { kind: "gone" });
  states.set("/share/away.md", {
    kind: "unavailable",
    error: "not responding",
  });
  states.set("/n/here.md", { kind: "present", version: "v" });
  const keepOnly = vi.fn();
  // cast: the hook reads only the picked paths and keepOnly.
  const selection = {
    paths: new Set(["/n/gone.md", "/share/away.md", "/n/here.md"]),
    keepOnly,
  } as unknown as TreeSelection;
  const renaming = { path: "/share/away.md", set: vi.fn() };
  renderHook(() => useTreeTidy({ selection, renaming }, () => {}, 1));
  await waitFor(() => expect(keepOnly).toHaveBeenCalled());
  const kept = keepOnly.mock.calls[0][0] as (path: string) => boolean;
  expect(["/n/gone.md", "/share/away.md", "/n/here.md"].filter(kept)).toEqual([
    "/share/away.md",
    "/n/here.md",
  ]);
  expect(renaming.set).not.toHaveBeenCalled();
});
