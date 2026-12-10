import { useCallback } from "react";
import { editorViewCtx } from "@milkdown/kit/core";
import { selectAllIn } from "../keys/select-all";
import { insertMarkdown } from "../markdown/parse-markdown-source";
import type { EditorRunner } from "../useEditorRunner";
import { tellCopied } from "../clipboard-note/copied";
import { pastePlainText } from "./paste-plain";
import { clipboardIpc } from "../../platform/ipc";
import { plainTextOf } from "./plain-text";
import { htmlSource } from "./html-source";
import { definitionsIn } from "../markdown/link-reveal";
import { bareUrl, insertUrlLink } from "./paste-url";
import {
  selectedPictureAsPng,
  writeClipboard,
} from "../images/picture-clipboard";

export interface EditorClipboard {
  copyOrCut: (cut: boolean) => void;
  /** The selection's words as they read, for an app that shouldn't get
   *  the Markdown marks a copy's plain text carries. */
  copyAsPlainText: () => void;
  /** The selection as HTML source text, for a field that takes HTML code. */
  copyAsHtml: () => void;
  paste: () => void;
  pasteAsPlainText: () => void;
  selectAll: () => void;
  /** Inserts markdown text at the cursor, as pasting it would. */
  insertText: (text: string) => void;
}

/**
 * Clipboard actions for the menus, which can't go through the native
 * clipboard events: copy/cut put on the clipboard what Cmd+C does (the
 * formatted HTML, and the Markdown source as plain text), and paste hands
 * the clipboard's content to the editor's paste handling, as Cmd+V does.
 */
/** The clipboard as a paste event's data: its text, HTML and images; its
 *  text alone where the webview can't read more. */
async function clipboardData(): Promise<DataTransfer | null> {
  const data = new DataTransfer();
  try {
    for (const item of await navigator.clipboard.read()) {
      for (const type of item.types) {
        const blob = await item.getType(type);
        if (type.startsWith("image/"))
          data.items.add(new File([blob], "pasted", { type }));
        else if (type === "text/plain" || type === "text/html")
          data.setData(type, await blob.text());
      }
    }
  } catch {
    const text = await navigator.clipboard.readText().catch(() => "");
    if (text) data.setData("text/plain", text);
  }
  return data.items.length > 0 ? data : null;
}

export function useEditorClipboard(run: EditorRunner): EditorClipboard {
  const copyOrCut = useCallback(
    (cut: boolean) => {
      run((ctx) => {
        const view = ctx.get(editorViewCtx);
        const { state } = view;
        // What Cmd+C puts there: the formatted HTML, and the Markdown
        // source as plain text (copy-text-plugin.ts).
        const { dom, text } = view.serializeForClipboard(
          state.selection.content(),
        );
        const png = selectedPictureAsPng(view);
        void (async () => {
          if (text) {
            await writeClipboard(dom.innerHTML, text, png);
            // navigator.clipboard bypasses the DOM copy event.
            tellCopied(text, cut);
          }
          if (cut)
            view.dispatch(
              view.state.tr.deleteSelection().setMeta("uiEvent", "cut"),
            );
          view.focus();
        })();
      });
    },
    [run],
  );

  const copyAsPlainText = useCallback(() => {
    run((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { doc, selection } = view.state;
      const text = plainTextOf(selection.content().content, () =>
        definitionsIn(doc),
      );
      if (!text) return;
      void (async () => {
        await navigator.clipboard.writeText(text).catch(() => {});
        tellCopied(text);
        view.focus();
      })();
    });
  }, [run]);

  const copyAsHtml = useCallback(() => {
    run((ctx) => {
      const view = ctx.get(editorViewCtx);
      const { dom } = view.serializeForClipboard(
        view.state.selection.content(),
      );
      const html = htmlSource(dom);
      if (!html) return;
      void (async () => {
        await navigator.clipboard.writeText(html).catch(() => {});
        tellCopied(html);
        view.focus();
      })();
    });
  }, [run]);

  const insertText = useCallback(
    (text: string) => {
      run((ctx) => {
        const view = ctx.get(editorViewCtx);
        const url = bareUrl(text);
        if (url !== null && insertUrlLink(view, url)) {
          view.focus();
          return;
        }
        view.dispatch(
          insertMarkdown(view.state.tr, ctx, text)
            .setMeta("uiEvent", "paste")
            .scrollIntoView(),
        );
        view.focus();
      });
    },
    [run],
  );

  const paste = useCallback(() => {
    void (async () => {
      run((ctx) => ctx.get(editorViewCtx).focus());
      if (await clipboardIpc.pasteNatively().catch(() => false)) return;
      const data = await clipboardData();
      run((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.focus();
        if (data)
          view.dom.dispatchEvent(
            new ClipboardEvent("paste", {
              clipboardData: data,
              bubbles: true,
              cancelable: true,
            }),
          );
      });
    })();
  }, [run]);

  const pasteAsPlainText = useCallback(() => {
    run((ctx) => void pastePlainText(ctx.get(editorViewCtx)));
  }, [run]);

  const selectAll = useCallback(() => {
    run((ctx) => {
      const view = ctx.get(editorViewCtx);
      view.dispatch(view.state.tr.setSelection(selectAllIn(view.state)));
      view.focus();
    });
  }, [run]);

  return {
    copyOrCut,
    copyAsPlainText,
    copyAsHtml,
    paste,
    pasteAsPlainText,
    selectAll,
    insertText,
  };
}
