import { expect, it, vi } from "vitest";

const answer = vi.hoisted(() => ({ dir: null as string | null }));
vi.mock("@tauri-apps/api/path", () => ({
  documentDir: async () => answer.dir,
}));

it("says there is no Documents folder when the backend names none, and asks again", async () => {
  const { documentsDir, knownDocumentsDir } = await import("./documents-path");
  await expect(documentsDir()).rejects.toThrow("no Documents folder");
  expect(knownDocumentsDir()).toBeNull();
  answer.dir = "/var/mobile/Documents";
  await expect(documentsDir()).resolves.toBe("/var/mobile/Documents/");
  expect(knownDocumentsDir()).toBe("/var/mobile/Documents/");
});
