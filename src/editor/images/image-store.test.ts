// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { closeViews, openView } from "../editor-view-kit";
import { DEFAULT_SETTINGS } from "../../platform/prefs/settings-types";
import { fs } from "../../platform/ipc";
import { fileImage, saveAndInsertImages } from "./image-store";
import { FILE_CREATED_EVENT } from "../../platform/utils/events";

afterEach(closeViews);

const image = { name: "p.png", type: "image/png", base64: async () => "eA==" };
const store = {
  docPath: () => "/vault/notes/a.md",
  settings: () => DEFAULT_SETTINGS,
  requestName: async () => null,
  onError: () => "failed",
};

it("inserts a pasted picture as the vault's ![[…]] embed when it writes wiki links", async () => {
  const save = vi
    .spyOn(fs, "savePastedImage")
    .mockResolvedValue({ src: "../p.png", embed: "![[p.png]]", path: null });
  const t = await openView("Text ");
  await saveAndInsertImages(t.view, [image], store);
  expect(t.markdown()).toContain("![[p.png]]");
  // Every picture type the paste takes is saved, .avif too.
  save.mockResolvedValue({ src: "assets/a.avif", embed: null, path: null });
  await saveAndInsertImages(t.view, [{ ...image, type: "image/avif" }], store);
  expect(save.mock.calls.at(-1)?.[2]).toBe("avif");
  save.mockResolvedValue({ src: "assets/q.png", embed: null, path: null });
  await saveAndInsertImages(t.view, [image], store);
  expect(t.markdown()).toContain("![](assets/q.png)");
});

it("tells of the picture file it saved in the document's folder", async () => {
  vi.spyOn(fs, "savePastedImage").mockResolvedValue({
    src: "assets/r.png",
    embed: null,
    path: "/vault/notes/assets/r.png",
  });
  const created: string[] = [];
  const hear = (e: Event) => created.push((e as CustomEvent<string>).detail);
  window.addEventListener(FILE_CREATED_EVENT, hear);
  const t = await openView("Text ");
  await saveAndInsertImages(t.view, [image], store);
  window.removeEventListener(FILE_CREATED_EVENT, hear);
  expect(created).toEqual(["/vault/notes/assets/r.png"]);
});

it("copies a picture file on disk in the backend, its bytes never read into the page", async () => {
  const read = vi.spyOn(fs, "readBinaryFileBase64");
  const pasted = vi.spyOn(fs, "savePastedImage");
  const copied = vi.spyOn(fs, "saveImageFile").mockResolvedValue({
    src: "assets/image-1.jpg",
    embed: null,
    path: "/vault/notes/assets/image-1.jpg",
  });
  const t = await openView("Text ");
  await saveAndInsertImages(t.view, [fileImage("/photos/big.jpg")], store);
  expect(copied).toHaveBeenCalledWith(
    "/vault/notes/a.md",
    "/photos/big.jpg",
    "jpg",
    DEFAULT_SETTINGS.imageFolder,
    null,
  );
  expect(read).not.toHaveBeenCalled();
  expect(pasted).not.toHaveBeenCalled();
  expect(t.markdown()).toContain("![](assets/image-1.jpg)");
});

it("names a picture saved beside the document as Settings > Images says: its own name, or the one asked for", async () => {
  const pasted = vi
    .spyOn(fs, "savePastedImage")
    .mockResolvedValue({ src: "assets/x.png", embed: null, path: null });
  const copied = vi
    .spyOn(fs, "saveImageFile")
    .mockResolvedValue({ src: "assets/x.jpg", embed: null, path: null });
  const named = (imageNamingMode: "auto" | "original" | "ask") => ({
    ...store,
    settings: () => ({ ...DEFAULT_SETTINGS, imageNamingMode }),
    requestName: async () => "Summer trip",
  });
  const t = await openView("Text ");
  // Automatic: the backend's own image-<time>.
  await saveAndInsertImages(t.view, [image], named("auto"));
  expect(pasted.mock.calls.at(-1)?.[4]).toBeNull();
  await saveAndInsertImages(
    t.view,
    [fileImage("/photos/big day.jpg")],
    named("original"),
  );
  expect(copied.mock.calls.at(-1)?.[4]).toBe("big day");
  await saveAndInsertImages(t.view, [image], named("ask"));
  expect(pasted.mock.calls.at(-1)?.[4]).toBe("Summer trip");
});
