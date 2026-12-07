import { describe, expect, it, vi } from "vitest";

// A document picked through the system's file access: a far URL whose
// files are read by the native plugin, which knows when each changed.
const URL = "content://com.android.externalstorage.documents/document/a.md";
const times = new Map<string, number | null>([[URL, 1700]]);
const native = {
  modifiedMs: vi.fn(async (u: string) => times.get(u) ?? null),
  readBase64: vi.fn(async () => "YQ=="),
};

vi.mock("./native-files", () => ({
  nativeFiles: native,
  isScopedUrl: (p: string) => p.startsWith("content://"),
  newDocumentPath: vi.fn(),
}));
vi.mock("./backend", async () =>
  (await import("./backend.test-kit")).backendAnswering(async () => {
    throw new Error("the backend can't read a far URL");
  }),
);
vi.mock("./ipc-call", () => ({
  desktopActionCommand: vi.fn(),
  desktopQueryCommand: vi.fn(),
}));

const { fs } = await import("./ipc-files");

describe("a far document's time on disk", () => {
  // Without it the save-time check is skipped, and another device's edit
  // is written over without a word.
  it("is the native plugin's, so a change elsewhere is seen", async () => {
    expect(await fs.fileMtimeMs(URL)).toBe(1700);
    times.set(URL, 1800);
    expect(await fs.fileMtimeMs(URL)).toBe(1800);
  });

  it("is null where the provider gives none", async () => {
    times.set(URL, null);
    expect(await fs.fileMtimeMs(URL)).toBeNull();
  });

  // A file that isn't UTF-8 keeps its line endings from its bytes on save.
  it("has its bytes read where it is", async () => {
    expect(await fs.readBinaryFileBase64(URL)).toBe("YQ==");
  });
});
