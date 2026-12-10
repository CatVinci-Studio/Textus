import type { EditorView } from "@milkdown/kit/prose/view";
import { dropEditors } from "../file-drop/file-drop-insert";
import { fileImage, pickImageFile, saveAndInsertImages } from "./image-store";

/** Insert > Image…: a picture picked in the system's file dialog, stored
 *  and put in at the caret as a pasted or dropped one is. */
export async function insertImageFromFile(view: EditorView): Promise<void> {
  const store = dropEditors.get(view)?.store;
  if (!store) return;
  const path = await pickImageFile(store.settings().language);
  if (!path || view.isDestroyed) return;
  await saveAndInsertImages(view, [fileImage(path)], store);
  view.focus();
}
