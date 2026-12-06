// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { watchFilesFromApps } from "./files-from-apps";

vi.mock("../platform/ipc", () => ({
  fs: { writeBase64File: vi.fn(), listDir: vi.fn(async () => []) },
}));
vi.mock("../platform/native-files", () => ({
  nativeFiles: { scratchPath: async (n: string) => `/tmp/${n}` },
}));
vi.mock("../platform/documents-path", () => ({
  documentsDir: async () => "/docs",
}));

it("takes a drop of another app's files without stopping it on its way", () => {
  const stop = watchFilesFromApps(async () => {});
  const heard = vi.fn();
  document.body.addEventListener("drop", heard);
  const drop = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(drop, "dataTransfer", {
    value: { types: ["Files"], files: [new File(["x"], "a.md")] },
  });
  document.body.dispatchEvent(drop);
  expect(drop.defaultPrevented).toBe(true);
  expect(heard).toHaveBeenCalledTimes(1);
  stop();
});
