import type { Transaction } from "@milkdown/kit/prose/state";
import type { Slice } from "@milkdown/kit/prose/model";
import type { EditorView } from "@milkdown/kit/prose/view";
import { closeHistory } from "@milkdown/kit/prose/history";
import { resolveStrings } from "../../platform/i18n/strings";
import { showMessage } from "../../ui/controls/app-dialog";
import { fs } from "../../platform/ipc";
import { nativeFiles, isScopedUrl } from "../../platform/native-files";
import { isFarUrl } from "../../platform/far-files";
import type {
  Settings,
  ImageNamingMode,
} from "../../platform/prefs/SettingsContext";
import { IMAGE_FILE_EXTENSIONS, imageMimeForPath } from "./pasted-files";
import { unwrittenImageSrcs } from "../markdown/markdown-output";
import { linkHref, linkSource } from "../markdown/link-syntax";
import { currentStrings } from "../../platform/i18n/current";
import { explainError } from "../../platform/utils/error-explain";
import { LINK } from "../markdown/link-source";
import { announceFileCreated } from "../../platform/utils/events";
import IMAGE_TYPES from "../../platform/utils/image-types.json";
import { blobToBase64 } from "../../platform/utils/blob-base64";

/** Pictures pasted, dropped or picked, saved where the writer keeps them. */

/** The extension a picture is saved under, by its type: the first of
 *  image-types.json's names for it (jpg, tif). */
const EXT_BY_MIME: Record<string, string> = Object.entries(IMAGE_TYPES).reduce(
  (by, [ext, mime]) => ({ [mime]: ext, ...by }),
  {} as Record<string, string>,
);

export function safeImageStem(name: string): string {
  const withoutExtension = name.replace(/\.[^.]*$/, "");
  return (
    Array.from(withoutExtension)
      .filter((character) => (character.codePointAt(0) ?? 0) >= 32)
      .join("")
      .replace(/[<>:"/\\|?*]/g, "-")
      .replace(/[. ]+$/g, "")
      .trim() || "image"
  );
}

function automaticImageStem(): string {
  const now = new Date();
  const two = (value: number) => String(value).padStart(2, "0");
  const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  const random = Math.random().toString(36).slice(2, 6).padEnd(4, "0");
  return `${stamp}-${random}`;
}

export function imageStemForMode(
  file: { name: string },
  mode: ImageNamingMode,
): string {
  return mode === "auto" ? automaticImageStem() : safeImageStem(file.name);
}

/** An image to store. Its bytes are read only once it is known to be
 *  wanted, since a file-manager copy only names a file on disk. */
interface PastedImage {
  name: string;
  type: string;
  base64: () => Promise<string>;
  /** Its bytes, where it has them (pasted, dropped from a page): saved as
   *  they are, never turned into base64 for it. */
  blob?: Blob;
  /** A file the backend reads itself: then copied there, never read here. */
  path?: string;
}

export interface ImageStore {
  docPath: () => string | null;
  settings: () => Settings;
  requestName: (stem: string, extension: string) => Promise<string | null>;
  onError: () => string;
}

/** A stored image: its src, and in a vault that writes wiki links the
 *  `![[…]]` to insert instead. */
export interface StoredImage {
  src: string;
  embed?: string | null;
}

/** The src alone, where a picture already in the document is stored. */
async function storeImage(
  image: PastedImage,
  store: ImageStore,
): Promise<string | null> {
  return (await storeImageAs(image, store))?.src ?? null;
}

/** Saves one image as Settings > Images says: its src, and the embed a vault
 *  wants where a new image goes in. Null when it can't be stored or naming
 *  was cancelled. */
export async function storeImageAs(
  image: PastedImage,
  store: ImageStore,
): Promise<StoredImage | null> {
  const ext = EXT_BY_MIME[image.type];
  if (!ext) return null;
  const current = store.settings();
  const hosted = current.imageStorageMode === "image-host";
  const host = current.imageHost;
  if (hosted && host === "custom" && !current.imageUploadEndpoint.trim())
    throw new Error("image host upload endpoint is not configured");
  // Named one way wherever it goes (Settings > Images > Naming). Beside
  // the document, "automatic" is the backend's own `image-<time>`.
  const naming = current.imageNamingMode;
  let stem =
    hosted || naming !== "auto" ? imageStemForMode(image, naming) : null;
  if (stem !== null && naming === "ask") {
    const chosen = await store.requestName(stem, ext);
    if (chosen === null) return null;
    stem = safeImageStem(chosen);
  }
  if (hosted && stem !== null) {
    const { src } = await fs.uploadImage(
      host,
      await image.base64(),
      image.type,
      `${stem}.${ext}`,
      host === "picgo"
        ? current.imagePicgoEndpoint
        : current.imageUploadEndpoint,
      current.imageUploadUrlField || "url",
    );
    return { src };
  }
  return saveToImageFolder(image, ext, store, stem);
}

/** A stored picture as the Markdown to write: the vault's embed where it
 *  has one, else `![alt](src)`. */
export function storedMarkdown(stored: StoredImage, alt = ""): string {
  return stored.embed ?? `!${linkSource(alt, stored.src)}`;
}

/** In the folder the document's own conventions name (a vault's attachment
 *  folder, Typora's front matter), else Settings > Images > Folder. */
function saveToImageFolder(
  image: PastedImage,
  ext: string,
  store: Pick<ImageStore, "docPath" | "settings">,
  stem: string | null = null,
): Promise<StoredImage> {
  const docPath = store.docPath();
  const folder = store.settings().imageFolder;
  const { path } = image;
  return (
    path
      ? fs.saveImageFile(docPath, path, ext, folder, stem)
      : (image.blob ? Promise.resolve(image.blob) : image.base64()).then(
          (data) => fs.savePastedImage(docPath, data, ext, folder, stem),
        )
  ).then((saved) => {
    if (saved.path) announceFileCreated(saved.path);
    return saved;
  });
}

/** Copies an image file into the image folder whatever the storage mode,
 *  for an Obsidian embed. Null for a file type the store doesn't take. */
export async function copyToImageFolder(
  path: string,
  store: Pick<ImageStore, "docPath" | "settings">,
): Promise<StoredImage | null> {
  const image = fileImage(path);
  const ext = EXT_BY_MIME[image.type];
  return ext ? saveToImageFolder(image, ext, store) : null;
}

export function reportFailure(
  err: unknown,
  store: ImageStore,
  message = store.onError(),
): void {
  console.error("saving pasted image failed:", err);
  // The reason underneath ("PicGo isn't running") is something the user can fix.
  void showMessage(`${message}\n${explainError(err, currentStrings())}`, {
    tone: "error",
  });
}

export async function saveAndInsertImages(
  view: EditorView,
  images: PastedImage[],
  store: ImageStore,
): Promise<void> {
  for (const image of images) {
    try {
      const stored = await storeImageAs(image, store);
      if (stored === null) continue;
      const { image: imageNode, obsidian_embed: embedNode } =
        view.state.schema.nodes;
      const node =
        stored.embed && embedNode
          ? embedNode.create({}, view.state.schema.text(stored.embed))
          : imageNode?.create({ src: stored.src });
      if (!node) return;
      view.dispatch(view.state.tr.replaceSelectionWith(node).scrollIntoView());
    } catch (err) {
      reportFailure(err, store);
    }
  }
}

/** The `blob:` srcs of the images in a slice. */
export function blobImageSrcs(slice: Slice): string[] {
  const srcs = new Set<string>();
  slice.content.descendants((node) => {
    const src: unknown = node.attrs.src;
    if (
      node.type.name === "image" &&
      typeof src === "string" &&
      src.startsWith("blob:")
    )
      srcs.add(src);
  });
  return [...srcs];
}

/**
 * Stores each `blob:` image a paste just inserted and points it at the
 * stored copy. WebKitGTK pastes a screenshot as `<img src="blob:...">` with
 * no file, and a blob URL in the markdown is gone on reopen.
 */
export async function storeBlobImages(
  view: EditorView,
  srcs: string[],
  store: ImageStore,
  stored: Map<string, string>,
): Promise<void> {
  for (const blobSrc of srcs) unwrittenImageSrcs.add(blobSrc);
  for (const blobSrc of srcs) {
    try {
      const blob = await (await fetch(blobSrc)).blob();
      // WebKit makes these blobs as PNG; an untyped one is taken for PNG too.
      const type = blob.type.startsWith("image/") ? blob.type : "image/png";
      const src = await storeImage(
        { name: "image", type, blob, base64: () => blobToBase64(blob) },
        store,
      );
      if (src === null) continue;
      stored.set(blobSrc, src);
      const tr = swapStoredBlobs(view.state.tr, stored, [
        [0, view.state.doc.content.size],
      ]);
      if (tr) view.dispatch(tr);
    } catch (err) {
      reportFailure(err, store);
    } finally {
      unwrittenImageSrcs.delete(blobSrc);
    }
  }
}

/**
 * Points every image in `ranges` whose src is a stored blob at the stored
 * file, outside the history: as an undo step, an undo put the blob back.
 * An undo or redo can still bring one back, so this also runs per transaction.
 */
export function swapStoredBlobs(
  tr: Transaction,
  stored: Map<string, string>,
  ranges: [number, number][],
): Transaction | null {
  if (stored.size === 0) return null;
  for (const [from, to] of ranges)
    tr.doc.nodesBetween(from, to, (node, pos) => {
      const src = stored.get(node.attrs.src as string);
      if (node.type.name === "image" && src)
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, src });
    });
  return tr.docChanged ? tr.setMeta("addToHistory", false) : null;
}

/** The link targets of a slice that holds links and nothing else. */
export function onlyLinkHrefs(slice: Slice): string[] {
  const hrefs: string[] = [];
  let other = false;
  slice.content.descendants((node) => {
    if (other) return false;
    if (node.type.name === LINK) {
      const href = linkHref(node.textContent);
      if (href && hrefs[hrefs.length - 1] !== href) hrefs.push(href);
      return false;
    }
    if (node.isText) {
      if (node.text?.trim()) other = true;
    } else if (node.isLeaf && node.type.name !== "hardbreak") other = true;
    return true;
  });
  return other ? [] : hrefs;
}

/** The images `clipboardImageSources` found, to store. */
export function pastedImages(sources: {
  files: File[];
  paths: string[];
}): PastedImage[] {
  return [
    ...sources.files.map((file) => ({
      name: file.name,
      type: file.type,
      blob: file,
      base64: () => blobToBase64(file),
    })),
    ...sources.paths.map(fileImage),
  ];
}

/** An image file on disk, read through the backend once it's stored; one
 *  picked in the Files app (a URL) through the native plugin, which holds
 *  its scope. */
export function fileImage(path: string): PastedImage {
  const name = path.slice(
    Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1,
  );
  const picked = isScopedUrl(path);
  return {
    name: picked ? decodeURIComponent(name) : name,
    type: imageMimeForPath(path) ?? "",
    base64: () =>
      picked ? nativeFiles.readBase64(path) : fs.readBinaryFileBase64(path),
    ...(!picked && !isFarUrl(path) && { path }),
  };
}

/** Asks for an image file in the native picker; null when cancelled. */
export function pickImageFile(language: Settings["language"]) {
  return fs.openImageFileDialog(
    resolveStrings(language).missingImageFilter,
    IMAGE_FILE_EXTENSIONS,
  );
}

/**
 * "Choose image…" on a missing image's card: the picked file is stored as a
 * dropped one is. Alt text and title stay; the change is one undo step.
 */
export async function replaceImage(
  view: EditorView,
  getPos: () => number | undefined,
  store: ImageStore,
): Promise<void> {
  const language = store.settings().language;
  const path = await pickImageFile(language);
  if (!path) return;
  try {
    const src = await storeImage(fileImage(path), store);
    if (src === null) return;
    const pos = getPos();
    const node = pos === undefined ? null : view.state.doc.nodeAt(pos);
    if (pos === undefined || node?.type.name !== "image") return;
    view.dispatch(
      closeHistory(
        view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, src }),
      ),
    );
  } catch (err) {
    reportFailure(
      err,
      store,
      resolveStrings(language).missingImageChooseFailed,
    );
  }
}
