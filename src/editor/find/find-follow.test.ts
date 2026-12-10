// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { editorViewCtx, type Editor } from "@milkdown/kit/core";
import { undo as pmUndo } from "@milkdown/kit/prose/history";
import { history, undo as cmUndo } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createTestEditor } from "../editor-test-kit";
import { cmFind, sourceFind } from "./cm-find";
import type { FindBackend } from "./find-backend";
import { NO_FIND, type FindState } from "./find-query";
import { pmFind } from "./pm-find";
import { useFindReplace } from "./useFindReplace";
import { standIn } from "../../platform/utils/stand-in";

let editor: Editor | null = null;
afterEach(() => {
  cleanup();
  editor?.destroy();
  editor = null;
});

const search = {
  type: "search",
  query: "cat",
  caseSensitive: false,
  useRegex: false,
} as const;

/** Replace All, then its undo: what `follow` heard after each. */
function replaceAllAndUndo(find: FindBackend, undo: () => void) {
  const heard: number[] = [];
  const stop = find.follow((s) => heard.push(s.matches.length));
  const { matches } = find.apply(search);
  find.replace(matches.map((m) => ({ ...m, text: "dog" })));
  undo();
  stop();
  undo();
  return { found: matches.length, heard };
}

it("tells the rich document's find bar what an edit did to its search", async () => {
  editor = await createTestEditor("a cat\n\nanother cat and a cat");
  const view = editor.ctx.get(editorViewCtx);
  const find = pmFind(((fn: (ctx: Editor["ctx"]) => unknown) =>
    editor!.action(fn)) as Parameters<typeof pmFind>[0]);
  const { found, heard } = replaceAllAndUndo(find, () =>
    pmUndo(view.state, view.dispatch),
  );
  expect(found).toBe(3);
  expect(heard).toEqual([0, 3]);
});

it("tells the source's find bar what an edit did to its search", () => {
  const view = new EditorView({
    state: EditorState.create({
      doc: "a cat\nanother cat and a cat",
      extensions: [history(), sourceFind],
    }),
  });
  const { found, heard } = replaceAllAndUndo(
    cmFind(() => view),
    () => cmUndo(view),
  );
  expect(found).toBe(3);
  expect(heard).toEqual([0, 3]);
  view.destroy();
});

it("keeps the bar's count and buttons with the document as it changes", () => {
  let tell: ((s: FindState) => void) | null = null;
  const matches = [
    { from: 1, to: 4, text: "cat", groups: [] },
    { from: 8, to: 11, text: "cat", groups: [] },
  ];
  const backend = standIn<FindBackend>({
    apply: () => ({ ...NO_FIND, query: "cat", matches: [], activeIndex: -1 }),
    state: () => NO_FIND,
    follow: (listener: (s: FindState) => void) => {
      tell = listener;
      return () => (tell = null);
    },
    selectedText: () => "",
    reveal: () => {},
    clear: () => {},
  });
  const { result } = renderHook(() => useFindReplace(backend));
  act(() => result.current.show());
  act(() => result.current.setQuery("cat"));
  expect(result.current.status.matchCount).toBe(0);
  // An undo brings the matches back: the count, and Replace All with it.
  act(() => tell!({ ...NO_FIND, query: "cat", matches, activeIndex: 0 }));
  expect(result.current.status.matchCount).toBe(2);
});
