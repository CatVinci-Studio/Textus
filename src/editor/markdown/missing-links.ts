import { scopedView } from "../scoped-view";
import { onDocumentOpened } from "../../platform/utils/open-document";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { type EditorView } from "@milkdown/kit/prose/view";
import { Marks, drawsLayer, textMark } from "../layers/layers";
import { $prose } from "@milkdown/kit/utils";
import { fs } from "../../platform/ipc";
import { isFarUrl } from "../../platform/far-files";
import { windowFolder } from "../../platform/window-folder";
import { entriesChanged, onDiskChanged } from "../../platform/disk-changes";
import { parseNoteLink } from "../../platform/utils/note-link";
import { metaDecorations } from "../meta-decorations";
import { holdsMemory, mapSize } from "../../platform/utils/memory-table";

/**
 * Wikilinks to notes that don't exist yet, dimmed as Obsidian dims them; a
 * click still makes the note. Asked as clicks resolve them, once per name
 * until a file is written or the window comes back.
 */

const key = new PluginKey<Marks>("missing-links");
const WAIT_MS = 300;

/** Whether a link's note exists, by document and name. */
let known = new Map<string, Promise<boolean>>();
const forget = () => {
  known = new Map();
};
holdsMemory("note links: known", () => mapSize(known, () => 0));
// One forgetting for the window, before any editor asks again: a note
// made, moved or gone, or the window back from another app.
let forgetting = false;
function forgetOnChange() {
  if (forgetting) return;
  forgetting = true;
  onDiskChanged((changed) => {
    if (entriesChanged(changed)) forget();
  });
  window.addEventListener("focus", forget);
  onDocumentOpened(forget);
}

/** Whether each note exists. The names not yet known are asked in one
 *  call: a note of thousands of links asked them one call each. */
function exist(docPath: string, notes: string[]): Promise<boolean[]> {
  const id = (note: string) => `${docPath}\n${note}`;
  const ask = [...new Set(notes.filter((note) => !known.has(id(note))))];
  if (ask.length) {
    const answers = fs
      .resolveNoteLinks(docPath, ask, windowFolder(), true)
      // One answer per name asked, in order; a name with none (or no
      // answer at all: no folder to look in) counts as there - never
      // dimmed for not knowing.
      .then(
        (targets) => ask.map((_, i) => targets?.[i]?.exists ?? true),
        () => ask.map(() => true),
      );
    ask.forEach((note, i) =>
      known.set(
        id(note),
        answers.then((found) => found[i]),
      ),
    );
  }
  return Promise.all(notes.map((note) => known.get(id(note))!));
}

async function missingIn(view: EditorView, docPath: string) {
  const links: { from: number; to: number; note: string }[] = [];
  view.state.doc.descendants((node, pos) => {
    if (node.type.name !== "wikilink") return true;
    const note = parseNoteLink(node.textContent)?.note;
    if (note) links.push({ from: pos, to: pos + node.nodeSize, note });
    return false;
  });
  const doc = view.state.doc;
  const found = await exist(
    docPath,
    links.map((l) => l.note),
  );
  if (view.state.doc !== doc) return null;
  const missing = links.filter((_, i) => !found[i]);
  // The same links dimmed as now: nothing to send.
  const now = key.getState(view.state)?.find() ?? [];
  if (
    now.length === missing.length &&
    now.every((d, i) => d.from === missing[i].from && d.to === missing[i].to)
  )
    return null;
  return Marks.of(
    doc,
    missing.map((l) => textMark(l.from, l.to, { class: "wikilink-missing" })),
  );
}

export function createMissingLinksPlugin(docPath: () => string | null) {
  return $prose(
    () =>
      new Plugin<Marks>({
        key,
        state: metaDecorations(key),
        props: {
          ...drawsLayer("missing links", (state) => key.getState(state)),
        },
        view: scopedView("missing-links", (view, scope) => {
          let cancel = () => {};
          const check = () => {
            cancel();
            cancel = scope.timeout(() => {
              const path = docPath();
              if (!path || isFarUrl(path)) return;
              void missingIn(view, path).then((set) => {
                if (set && !scope.disposed)
                  view.dispatch(view.state.tr.setMeta(key, set));
              });
            }, WAIT_MS);
          };
          // A click on a missing link makes its note, then opens it.
          forgetOnChange();
          scope.listen(window, "focus", check);
          scope.add(
            onDiskChanged((changed) => {
              if (entriesChanged(changed)) check();
            }),
          );
          scope.add(onDocumentOpened(check));
          check();
          return {
            update(next, prev) {
              if (next.state.doc !== prev.doc) check();
            },
          };
        }),
      }),
  );
}
