import { ownError } from "./utils/error-text";
import { blobToBase64 } from "./utils/blob-base64";
import type { ImageHost } from "./prefs/SettingsContext";
import type * as Generated from "./bindings/files";
import { rawRequestBody } from "./capabilities";
import { call, command } from "./ipc-call";
import { volumeOf } from "./volume";

/** Refused where the document's volume keeps no pictures beside it (a far
 *  folder); undefined where it does. */
function picturesBeside(docPath: string | null): Promise<never> | undefined {
  return docPath && !volumeOf(docPath).pictures
    ? Promise.reject(new Error(ownError("farPictures")))
    : undefined;
}

/** Backend commands for a document's pictures; part of `fs`. */
export const pictureCommands = {
  /** A picture pasted or dropped as bytes, saved where the document's
   *  pictures go: sent as its bytes, or as base64 where the platform's IPC
   *  carries only text (`rawRequestBody`) or base64 is all it has. Where
   *  it goes, and the name asked for it (`stem`), ride in the headers, as `save_pasted_image` in
   *  src-tauri/src/commands/fs.rs reads them. */
  savePastedImage: async (
    docPath: string | null,
    data: Blob | string,
    ext: string,
    folder: string,
    stem: string | null = null,
  ): Promise<Generated.SavedImage> => {
    const refused = picturesBeside(docPath);
    if (refused) return refused;
    const body =
      typeof data === "string"
        ? data
        : rawRequestBody
          ? new Uint8Array(await data.arrayBuffer())
          : await blobToBase64(data);
    return call<Generated.SavedImage>("save_pasted_image", body, {
      headers: {
        "doc-path": encodeURIComponent(docPath ?? ""),
        ext: encodeURIComponent(ext),
        folder: encodeURIComponent(folder),
        ...(stem ? { stem: encodeURIComponent(stem) } : {}),
      },
    });
  },
  /** A picture file on disk, copied by the backend where a pasted one
   *  would be saved. */
  saveImageFile: (
    docPath: string | null,
    source: string,
    ext: string,
    folder: string,
    stem: string | null = null,
  ) =>
    picturesBeside(docPath) ??
    command("save_image_file", docPath, source, ext, folder, stem),
  /** A file dropped from a file manager, copied where the document's
   *  pictures go, to link to. */
  saveDroppedFile: (docPath: string, source: string, folder: string) =>
    picturesBeside(docPath) ??
    command("save_dropped_file", docPath, source, folder),
  /** A replaced picture's file to the Trash, only from the document's folder
   *  or the drafts' images. Desktop only. */
  movePictureToTrash: (docPath: string | null, path: string) =>
    volumeOf(path).pictures
      ? command("move_picture_to_trash", docPath, path)
      : Promise.resolve(null),
  uploadImage: (
    host: ImageHost,
    dataBase64: string,
    mime: string,
    filename: string,
    endpoint: string,
    urlField: string,
  ) =>
    command(
      "upload_image",
      host,
      dataBase64,
      mime,
      filename,
      endpoint,
      urlField,
    ),
};
