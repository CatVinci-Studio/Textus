import { beforeEach, expect, it, vi } from "vitest";
import { fs } from "../../platform/ipc";
import { showConfirm, showMessage } from "../../ui/controls/app-dialog";
import { unsavedDocumentAt } from "../../ui/registry/open-documents";
import { resolveStrings } from "../../platform/i18n/strings";
import { revertEdits, updateLinksAfterMove } from "./move-links";
import type { TextEncoding } from "../../platform/bindings/files";

vi.mock("../../platform/ipc", async () => ({
  fs: {
    ...(await import("../../shell/dev/stand-in-ipc")).standInLinks(),
    folderConventions: vi.fn(),
    documentLinkRoot: vi.fn(),
    folderDocuments: vi.fn(),
    indexFolder: vi.fn(),
    readDocument: vi.fn(),
    writeDocument: vi.fn(),
  },
}));
vi.mock("../../ui/controls/app-dialog", () => ({
  showConfirm: vi.fn(),
  showMessage: vi.fn(),
}));
vi.mock("../../ui/registry/open-documents", () => ({
  unsavedDocumentAt: vi.fn(),
}));

const t = resolveStrings("en");
// After /w/plan.md became /w/archive/plan.md; CRLF and a BOM must survive.
const disk: Record<string, string> = {
  "/w/index.md": "﻿# Index\r\n[p](plan.md) and [[plan]]\r\n",
  "/w/archive/plan.md": "![](pic.png)\n",
};
const at = <T>(value: T) => ({ value, app: "obsidian", root: "/w" });
/** A vault's conventions: wikilinks, and updates on a rename as given. */
const none = {
  sources: [],
  linkStyle: null,
  linkPath: null,
  linkRoot: null,
  updateLinks: null,
  attachments: null,
  softBreaks: null,
  templates: null,
  daily: null,
  weekly: null,
  monthly: null,
  templateFormats: null,
  newNotes: null,
  ignore: [],
  detected: null,
};
/** An Obsidian vault whose settings weren't taken into .textus: renames
 *  still follow its "update links" (the owner's rule for vaults). */
const vault = (update = "always") => ({
  ...none,
  sources: [{ app: "obsidian", root: "/w", notes: true }],
  detected: { ...none, linkStyle: at("wiki"), updateLinks: at(update) },
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fs.folderConventions).mockResolvedValue(none);
  vi.mocked(fs.documentLinkRoot).mockResolvedValue("/w");
  vi.mocked(fs.folderDocuments).mockResolvedValue({
    documents: Object.entries(disk).map(([path, text]) => ({
      path,
      rel: path.slice(3),
      text,
    })),
    truncated: false,
  });
  vi.mocked(fs.indexFolder).mockResolvedValue({
    files: [...Object.keys(disk), "/w/pic.png"].map((path) => ({
      path,
      rel: path.slice(3),
    })),
    truncated: false,
  });
  vi.mocked(fs.readDocument).mockImplementation(async (p) => read(disk[p]!));
  vi.mocked(fs.writeDocument).mockImplementation(async (path) => ({
    kind: "saved",
    path,
    version: "v2",
    encoding: "utf8",
  }));
  vi.mocked(unsavedDocumentAt).mockReturnValue(null);
});

/** A file's text as read, at one version, in UTF-8 unless said. */
const read = (text: string, encoding: TextEncoding = "utf8") => ({
  text,
  version: "v1",
  encoding,
});

const written = () =>
  Object.fromEntries(
    vi.mocked(fs.writeDocument).mock.calls.map(([path, text]) => [path, text]),
  );

it("asks first outside a vault, and changes nothing when told not to", async () => {
  vi.mocked(showConfirm).mockResolvedValue(false);
  await updateLinksAfterMove("/w/plan.md", "/w/archive/plan.md", "/w", t);
  expect(showConfirm).toHaveBeenCalledOnce();
  expect(fs.writeDocument).not.toHaveBeenCalled();
});

it("rewrites only the targets' bytes once the user agrees", async () => {
  vi.mocked(showConfirm).mockResolvedValue(true);
  await updateLinksAfterMove("/w/plan.md", "/w/archive/plan.md", "/w", t);
  expect(written()).toEqual({
    "/w/index.md": "﻿# Index\r\n[p](archive/plan.md) and [[plan]]\r\n",
    "/w/archive/plan.md": "![](../pic.png)\n",
  });
});

it("updates at once in an Obsidian vault unless the vault turned that off", async () => {
  vi.mocked(fs.folderConventions).mockResolvedValue(vault());
  await updateLinksAfterMove("/w/plan.md", "/w/archive/plan.md", "/w", t);
  expect(showConfirm).not.toHaveBeenCalled();
  expect(Object.keys(written())).toHaveLength(2);

  vi.mocked(fs.writeDocument).mockClear();
  vi.mocked(fs.folderConventions).mockResolvedValue(vault("ask"));
  vi.mocked(showConfirm).mockResolvedValue(false);
  await updateLinksAfterMove("/w/plan.md", "/w/archive/plan.md", "/w", t);
  expect(showConfirm).toHaveBeenCalledOnce();
  expect(fs.writeDocument).not.toHaveBeenCalled();
});

it("edits a document with unsaved changes in its tab, not on disk", async () => {
  vi.mocked(fs.folderConventions).mockResolvedValue(vault());
  const replaceText = vi.fn(() => true);
  vi.mocked(unsavedDocumentAt).mockImplementation((path: string) =>
    path === "/w/index.md"
      ? { text: () => "typed [p](plan.md)", revision: () => "r1", replaceText }
      : null,
  );
  await updateLinksAfterMove("/w/plan.md", "/w/archive/plan.md", "/w", t);
  expect(replaceText).toHaveBeenCalledWith("typed [p](archive/plan.md)", "r1");
  expect(Object.keys(written())).toEqual(["/w/archive/plan.md"]);
});

it("does nothing in a folder too broad to search", async () => {
  vi.mocked(fs.indexFolder).mockRejectedValue("Too broad. [tooBroad]");
  await updateLinksAfterMove("/plan.md", "/a/plan.md", "/", t);
  expect(showConfirm).not.toHaveBeenCalled();
});

it("returns what it wrote, which an undo takes back where it is unchanged since", async () => {
  vi.mocked(showConfirm).mockResolvedValue(true);
  const edits = await updateLinksAfterMove(
    "/w/plan.md",
    "/w/archive/plan.md",
    "/w",
    t,
  );
  expect(edits.map((e) => e.path)).toEqual([
    "/w/index.md",
    "/w/archive/plan.md",
  ]);
  // Moved back: the moved document's edit is found where it went back to;
  // one typed in since is left as it is, and said.
  const now: Record<string, string> = {
    "/w/index.md": edits[0]!.after,
    "/w/plan.md": "typed since",
  };
  vi.mocked(fs.readDocument).mockImplementation(async (p) => read(now[p]!));
  vi.mocked(fs.writeDocument).mockClear();
  const back = await revertEdits(
    edits,
    [{ from: "/w/plan.md", to: "/w/archive/plan.md" }],
    t,
  );
  expect(written()).toEqual({ "/w/index.md": disk["/w/index.md"] });
  expect(back).toEqual([
    { path: "/w/index.md", before: edits[0]!.after, after: edits[0]!.before },
  ]);
  expect(showMessage).toHaveBeenCalledOnce();
});

it("writes a GBK document back in its own encoding, over the version read", async () => {
  vi.mocked(showConfirm).mockResolvedValue(true);
  vi.mocked(fs.readDocument).mockImplementation(async (p) =>
    read(disk[p]!, p === "/w/index.md" ? "gb18030" : "utf8"),
  );
  await updateLinksAfterMove("/w/plan.md", "/w/archive/plan.md", "/w", t);
  expect(fs.writeDocument).toHaveBeenCalledWith(
    "/w/index.md",
    "\uFEFF# Index\r\n[p](archive/plan.md) and [[plan]]\r\n",
    "v1",
    "gb18030",
  );
});

it("leaves a file changed since it was read, and says so", async () => {
  vi.mocked(showConfirm).mockResolvedValue(true);
  vi.mocked(fs.writeDocument).mockResolvedValue({
    kind: "changed",
    version: "v9",
  });
  const edits = await updateLinksAfterMove(
    "/w/plan.md",
    "/w/archive/plan.md",
    "/w",
    t,
  );
  expect(edits).toEqual([]);
  expect(showMessage).toHaveBeenCalledOnce();
});
