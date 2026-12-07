import { useEffect, useRef } from "react";
import { editorViewCtx } from "@milkdown/kit/core";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { EditorRunner } from "../../../editor/useEditorRunner";
import { ownNotes as ownNotesIpc } from "../../../platform/ipc";
import { showPrompt } from "../../../ui/controls/app-dialog";
import type { Strings } from "../../../platform/i18n/strings";
import { useLatest } from "../../../platform/utils/hooks/useLatest";
import {
  numberNotes,
  reviewNotesKey,
  type ReviewNote,
} from "./review-notes-plugin";
import {
  holdNotes,
  newNoteId,
  notesChanged,
} from "../../../editor/notes/notes-by-path";
import { NOTES_WRITE_MS } from "../../../platform/utils/timing";
import {
  locateOwnNote,
  locateOwnNotes,
  parseOwnNotes,
  storedOwnNote,
  type StoredOwnNote,
} from "../../../editor/notes/own-notes";

function setNotes(view: EditorView, notes: ReviewNote[]) {
  view.dispatch(
    view.state.tr.setMeta(reviewNotesKey, {
      type: "set",
      notes: [...notes].sort((a, b) => a.from - b.from),
    }),
  );
}

/** The writer's own notes, in the same margin and plugin as the AI's. Kept in
 *  the app's data; an unsaved document holds them in memory until saved. */
export function useOwnNotes({
  run,
  filePath,
  notes,
  t,
}: {
  run: EditorRunner;
  filePath: string | null;
  /** All the plugin's notes, the AI's too. */
  notes: ReviewNote[];
  t: Strings;
}) {
  // The path the notes in the editor are for: until it is loaded, nothing
  // is written (an empty list would delete the kept file).
  const loadedFor = useRef<string | null>(null);
  const written = useRef<string | null>(null);
  // Kept notes whose passage isn't in the text as it reads now: they stay
  // in the file, for when it is.
  const unplaced = useRef<StoredOwnNote[]>([]);
  // The last list not yet written: sent at once if the editor goes first.
  const unsent = useRef<(() => void) | null>(null);
  const notesRef = useLatest(notes);

  useEffect(() => {
    if (!filePath || loadedFor.current === filePath) return;
    const ready = run((ctx) => ctx.get(editorViewCtx));
    if (!ready) return;
    // Saved under a new name with notes already on it: they go along.
    if (
      loadedFor.current === null &&
      notesRef.current.some((n) => n.by === "me")
    ) {
      loadedFor.current = filePath;
      return;
    }
    if (loadedFor.current !== null) {
      loadedFor.current = filePath;
      written.current = null;
      return;
    }
    let alive = true;
    // Notes that can't be read stay unloaded: none is written over them.
    void ownNotesIpc.read(filePath, "notes").then(
      (text) => {
        if (!alive) return;
        const kept = parseOwnNotes(text);
        run((ctx) => {
          const view = ctx.get(editorViewCtx);
          const current = reviewNotesKey.getState(view.state)?.notes ?? [];
          unplaced.current = [];
          const ranges = locateOwnNotes(view.state.doc, kept);
          const placed = kept.flatMap((note, i) => {
            const range = ranges[i];
            if (!range) unplaced.current.push(note);
            return range
              ? [
                  {
                    id: note.id,
                    ...range,
                    comment: note.comment,
                    by: "me" as const,
                    ...(note.author ? { author: note.author } : {}),
                  },
                ]
              : [];
          });
          if (placed.length) setNotes(view, numberNotes(current, placed));
        });
        written.current = text;
        loadedFor.current = filePath;
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [filePath, run, notesRef]);

  useEffect(() => {
    if (!filePath || loadedFor.current !== filePath) return;
    const list = run((ctx) => {
      const doc = ctx.get(editorViewCtx).state.doc;
      return notes
        .filter((n) => n.by === "me")
        .map((n) => storedOwnNote(doc, n));
    });
    if (!list) return;
    const text = JSON.stringify([...list, ...unplaced.current]);
    if (text === (written.current ?? "[]")) {
      unsent.current = null;
      return;
    }
    const send = () => {
      unsent.current = null;
      written.current = text;
      void ownNotesIpc.write(filePath, "notes", text).then(
        () => notesChanged(filePath),
        () => {
          written.current = null;
        },
      );
    };
    unsent.current = send;
    const timer = window.setTimeout(send, NOTES_WRITE_MS);
    return () => window.clearTimeout(timer);
  }, [filePath, notes, run]);
  useEffect(() => () => unsent.current?.(), []);

  // Plugins' comments on this document go through its editor.
  useEffect(() => {
    if (!filePath) return;
    return holdNotes(filePath, {
      ready: () => loadedFor.current === filePath,
      list: () =>
        run((ctx) => {
          const doc = ctx.get(editorViewCtx).state.doc;
          return notesRef.current
            .filter((n) => n.by === "me")
            .map((n) => storedOwnNote(doc, n));
        })?.concat(unplaced.current) ?? [],
      add: ({ anchor, comment, author }) =>
        run((ctx) => {
          const view = ctx.get(editorViewCtx);
          const range = locateOwnNote(view.state.doc, {
            id: "",
            comment,
            anchor,
            before: "",
          });
          if (!range) return null;
          const id = newNoteId("plugin");
          const current = reviewNotesKey.getState(view.state)?.notes ?? [];
          setNotes(
            view,
            numberNotes(current, [{ id, ...range, comment, by: "me", author }]),
          );
          return id;
        }) ?? null,
      remove: (id) =>
        run((ctx) => {
          const view = ctx.get(editorViewCtx);
          const notes = reviewNotesKey.getState(view.state)?.notes ?? [];
          const kept = unplaced.current.filter((n) => n.id !== id);
          if (
            kept.length === unplaced.current.length &&
            !notes.some((n) => n.id === id && n.by === "me")
          )
            return false;
          unplaced.current = kept;
          // A new list even when only an unplaced note went: it is written.
          setNotes(
            view,
            notes.filter((n) => n.id !== id),
          );
          return true;
        }) ?? false,
    });
  }, [filePath, run, notesRef]);

  /** Asks for a note on the selection - inside its paragraph - and puts it
   *  in the margin. */
  async function addNote() {
    const range = run((ctx) => {
      const { selection } = ctx.get(editorViewCtx).state;
      if (selection.empty) return null;
      const $from = selection.$from;
      if (!$from.parent.isTextblock) return null;
      return { from: selection.from, to: Math.min(selection.to, $from.end()) };
    });
    if (!range || range.from >= range.to) return;
    const comment = (
      await showPrompt(t.ownNotePrompt, "", {
        title: t.ownNoteAdd,
        okLabel: t.ownNoteSave,
        cancelLabel: t.cancel,
      })
    )?.trim();
    if (!comment) return;
    run((ctx) => {
      const view = ctx.get(editorViewCtx);
      const current = reviewNotesKey.getState(view.state)?.notes ?? [];
      const id = newNoteId("me");
      setNotes(
        view,
        numberNotes(current, [{ id, ...range, comment, by: "me" }]),
      );
    });
  }

  /** Changes an own note's words. */
  async function editNote(note: ReviewNote) {
    const comment = (
      await showPrompt(t.ownNotePrompt, note.comment, {
        title: t.ownNoteEditTitle,
        okLabel: t.ownNoteSave,
        cancelLabel: t.cancel,
      })
    )?.trim();
    if (!comment || comment === note.comment) return;
    run((ctx) => {
      const view = ctx.get(editorViewCtx);
      const current = reviewNotesKey.getState(view.state)?.notes ?? [];
      setNotes(
        view,
        current.map((n) => (n.id === note.id ? { ...n, comment } : n)),
      );
    });
  }

  return { addNote, editNote };
}
