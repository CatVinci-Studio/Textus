import { useEffect, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { SourceEditor, type SourceEditorProps } from "./SourceEditor";
import { useSourceImagePaste } from "./useSourceImagePaste";
import { sourceCompletion } from "./source-completion";
import { setSourceImageStore } from "./source-view-registry";

/** A document's source: a pasted picture is stored beside the file
 *  (`docPath`, null while unsaved) and written as Markdown, as a paste in the
 *  rich editor is; a link's path completes from the folder, as there. */
export function DocSourceEditor({
  docPath,
  ...props
}: SourceEditorProps & { docPath: string | null }) {
  const viewRef = useRef<EditorView | null>(null);
  const pathRef = useRef(docPath);
  pathRef.current = docPath;
  // Built once: the editor reads its extensions as it mounts.
  const [extensions] = useState(() => [
    sourceCompletion(() => pathRef.current),
  ]);
  const images = useSourceImagePaste(
    docPath,
    (markdown) => {
      const view = viewRef.current;
      // A tab switched while the picture was being stored: nowhere to put it.
      if (!view || !view.dom.isConnected) return;
      view.dispatch(view.state.replaceSelection(markdown), {
        scrollIntoView: true,
      });
      view.focus();
    },
    { readOnly: props.readOnly },
  );
  // Files dropped on it are stored the same way (file-rooms.ts).
  const { tabId, readOnly } = props;
  const storeRef = useRef(images.store);
  storeRef.current = images.store;
  useEffect(() => {
    if (!tabId || readOnly) return;
    return setSourceImageStore(tabId, {
      docPath: () => storeRef.current.docPath(),
      settings: () => storeRef.current.settings(),
      requestName: (...args) => storeRef.current.requestName(...args),
      onError: (...args) => storeRef.current.onError(...args),
    });
  }, [tabId, readOnly]);
  return (
    <>
      <SourceEditor
        {...props}
        extensions={extensions}
        onPaste={(event, view) => {
          viewRef.current = view;
          return images.onPaste(event);
        }}
      />
      {images.dialog}
    </>
  );
}
