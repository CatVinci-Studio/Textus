import { remarkCtx } from "@milkdown/kit/core";
import { Fragment, Slice } from "@milkdown/kit/prose/model";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import {
  Plugin,
  PluginKey,
  TextSelection,
  type EditorState,
  type Transaction,
} from "@milkdown/kit/prose/state";
import { ReplaceAroundStep, ReplaceStep } from "@milkdown/kit/prose/transform";
import { Decoration, type EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";
import {
  applyReveal,
  revealAll,
  type Reveal,
  type RevealState,
} from "../reveal-state";
import { showDocImage } from "../images/image-plugin";
import { isImeKeyEvent } from "../keys/ime";
import { stateWithLiveSelection } from "../live-selection";
import { labelParts, type LabelPart } from "./link-label";
import { LINK } from "./link-source";
import { nodesBetween } from "../top-level-blocks";
import {
  destRange,
  encodedRuns,
  hiddenLinkParts,
  inlinedReference,
  isDanglingReference,
  linkHref,
  normalLabel,
  parseLink,
  readDefinition,
} from "./link-syntax";

/**
 * A link reads as its text, as in Typora; its Markdown shows while the caret
 * is on it. The source is always in the document: only decorations change,
 * so undo, redo and input methods see ordinary text.
 */

const key = new PluginKey<RevealState>("link-reveal");

const isLink = (node: ProseNode) => node.type.name === LINK;
const DEFINITION = "link_definition";

/** The source of every `[ref]: url` definition in `doc`. */
export function definitionsIn(doc: ProseNode): string[] {
  const found: string[] = [];
  doc.descendants((node) => {
    if (!node.isTextblock) return true;
    if (node.firstChild?.type.name === DEFINITION)
      found.push(node.firstChild.textContent);
    return false;
  });
  return found;
}

/** The labels `doc` defines, as normalLabel reads them. */
export function definedLabels(doc: ProseNode): Set<string> {
  return labelsOf(definitionsIn(doc));
}

/** The labels the definitions `sources` define, as normalLabel reads them. */
function labelsOf(sources: readonly string[]): Set<string> {
  const labels = sources.map((source) => readDefinition(source));
  return new Set(
    labels.flatMap((found) => (found ? [normalLabel(found.label)] : [])),
  );
}

/** Whether `fragment` holds a definition node anywhere. */
function holdsDefinition(fragment: Fragment): boolean {
  let found = false;
  fragment.descendants((node) => {
    found ||= node.type.name === DEFINITION;
    return !found;
  });
  return found;
}

/** Steps past which one look at the whole document costs less than a walk
 *  from the top for each. */
const MANY_STEPS = 16;

/** Whether `tr` changed a definition's line, before or after its steps. */
export function touchesDefinition(tr: Transaction): boolean {
  // A replacement only moves the nodes the document or its slice holds:
  // with no definition among them, no step's documents have one. Walking
  // each step's documents from the top cost a Replace All of 35,000
  // matches most of a second.
  if (
    tr.steps.length > MANY_STEPS &&
    tr.steps.every(
      (step) =>
        (step instanceof ReplaceStep || step instanceof ReplaceAroundStep) &&
        !holdsDefinition(step.slice.content),
    ) &&
    !holdsDefinition(tr.before.content)
  )
    return false;
  const inRange = (doc: ProseNode, from: number, to: number) => {
    let hit = false;
    nodesBetween(doc, from, Math.min(to, doc.content.size), (node) => {
      hit ||= node.isTextblock && node.firstChild?.type.name === DEFINITION;
      return !hit && !node.isTextblock;
    });
    return hit;
  };
  return tr.steps.some((step, i) => {
    let hit = false;
    step.getMap().forEach((oldFrom, oldTo, newFrom, newTo) => {
      hit ||=
        inRange(tr.docs[i], oldFrom, oldTo) ||
        inRange(tr.docs[i + 1] ?? tr.doc, newFrom, newTo);
    });
    return hit;
  });
}

/** Each label's parts, kept while it is drawn: labels repeat and rarely
 *  change. */
function cachedLabels(parse: (markdown: string) => unknown) {
  const cache = new Map<string, LabelPart[]>();
  return (label: string) => {
    let parts = cache.get(label);
    if (!parts) {
      parts = labelParts(label, parse);
      if (cache.size > 256) cache.clear();
      cache.set(label, parts);
    }
    return parts;
  };
}

function labelDecorations(
  parts: LabelPart[],
  at: number,
  docPath: () => string | null,
): Decoration[] {
  return parts.flatMap((part) => {
    const from = at + part.from;
    const to = at + part.to;
    if (part.kind === "hide")
      return [Decoration.inline(from, to, { class: "link-source-hidden" })];
    if (part.kind === "tag")
      return [Decoration.inline(from, to, { nodeName: part.tag })];
    return [
      Decoration.inline(from, to, { class: "link-source-hidden" }),
      Decoration.widget(
        from,
        () => {
          const img = document.createElement("img");
          img.alt = part.alt;
          img.className = "link-image";
          showDocImage(img, part.src, docPath());
          return img;
        },
        { key: `link-image:${part.src}`, side: -1 },
      ),
    ];
  });
}

/** Each percent-escape run in `range` of a link's source drawn as what it
 *  stands for; the file keeps the escapes. */
function decodedRuns(
  text: string,
  range: [number, number],
  at: number,
): Decoration[] {
  return encodedRuns(text, ...range).flatMap((run) => [
    Decoration.inline(at + run.from, at + run.to, {
      class: "link-source-hidden",
    }),
    Decoration.widget(
      at + run.from,
      () => {
        const span = document.createElement("span");
        span.className = "link-source-decoded";
        span.textContent = run.text;
        return span;
      },
      { key: `decoded:${run.text}`, side: 1 },
    ),
  ]);
}

function linkReveal(
  label: (text: string) => LabelPart[],
  docPath: () => string | null,
  defined: () => Set<string>,
  /** The document's definitions' sources: where a reference leads. */
  definitions: () => string[],
): Reveal {
  return {
    match: isLink,
    // A definition added or removed changes which references are links.
    config: defined,
    decorate(node, pos, touches) {
      const text = node.textContent;
      const end = pos + node.nodeSize;
      // A reference's address is its definition's, shown on hover too.
      const href = linkHref(text, definitions);
      const shown = touches(pos, end);
      // The class marks the link whose source shows, for tests.
      const out = [
        Decoration.node(pos, end, {
          ...(href !== null && { href }),
          ...(shown && { class: "link-source" }),
        }),
      ];
      // With no definition, a reference reopens as text: its source shows.
      const parts = isDanglingReference(text, defined())
        ? null
        : hiddenLinkParts(text);
      if (!parts) return out;
      for (const [from, to] of parts)
        out.push(
          Decoration.inline(pos + 1 + from, pos + 1 + to, {
            class: shown ? "link-source-syntax" : "link-source-hidden",
            spellcheck: "false",
          }),
        );
      const link = parseLink(text)!;
      // A destination on screen reads `%20` as a space.
      const dest = destRange(text);
      if (dest && (shown || link.label[0] === link.label[1]))
        out.push(...decodedRuns(text, dest, pos + 1));
      if (!shown && parts.length === 2 && parts[0][1] === link.label[0])
        out.push(
          ...labelDecorations(
            label(text.slice(...link.label)),
            pos + 1 + link.label[0],
            docPath,
          ),
        );
      return out;
    },
  };
}

/** `slice` with each reference link written out as an inline one. */
function inlineReferences(slice: Slice, doc: ProseNode): Slice {
  const definitions = () => definitionsIn(doc);
  const map = (content: Fragment): Fragment => {
    const nodes: ProseNode[] = [];
    content.forEach((node) => {
      const inlined = isLink(node)
        ? inlinedReference(node.textContent, definitions)
        : null;
      nodes.push(
        inlined
          ? node.type.create(null, node.type.schema.text(inlined))
          : node.isText || isLink(node)
            ? node
            : node.copy(map(node.content)),
      );
    });
    return Fragment.from(nodes);
  };
  return new Slice(map(slice.content), slice.openStart, slice.openEnd);
}

/** The URL of the link at `target` in `view`, references read against the
 *  document's definitions; null off a link. */
export function linkHrefAt(
  view: EditorView,
  target: EventTarget | null,
): string | null {
  const el = (target as Element | null)?.closest?.(`[data-type="${LINK}"]`);
  if (!el || !view.dom.contains(el)) return null;
  let node: ProseNode | null;
  try {
    node = view.state.doc.nodeAt(view.posAtDOM(el, 0) - 1);
  } catch {
    return null;
  }
  if (!node || !isLink(node)) return null;
  const doc = view.state.doc;
  return linkHref(node.textContent, () => definitionsIn(doc));
}

/**
 * Where Left or Right takes a caret at or next to an edge of a link: past
 * the edge, or onto it from the character beside it. Just outside and just
 * inside are one place on screen, and the browser's own step stopped at the
 * other, or behind syntax still hidden. Null where its step is fine.
 */
export function arrowPastLinkEdge(
  state: EditorState,
  dir: 1 | -1,
): number | null {
  const { selection, doc } = state;
  if (!selection.empty) return null;
  const { $from, from } = selection;
  // One character away, the step lands just outside the link.
  const $next = doc.resolve(from + dir);
  const beside = dir === 1 ? $next.nodeAfter : $next.nodeBefore;
  const between = dir === 1 ? $from.nodeAfter : $from.nodeBefore;
  if (
    !isLink($from.parent) &&
    between?.isText &&
    $next.parent === $from.parent &&
    beside &&
    isLink(beside)
  )
    return from + dir;
  let start: number;
  if (isLink($from.parent)) start = $from.before();
  else if ($from.nodeAfter && isLink($from.nodeAfter)) start = from;
  else if ($from.nodeBefore && isLink($from.nodeBefore))
    start = from - $from.nodeBefore.nodeSize;
  else return null;
  const node = doc.nodeAt(start)!;
  const end = start + node.nodeSize;
  if (node.content.size === 0) return null;
  const atStart = from === start || from === start + 1;
  const atEnd = from === end || from === end - 1;
  if (dir === 1) {
    // Before the link or at its start: past its first character; at its end,
    // past the character after it.
    if (atStart) return start + 2;
    if (atEnd && doc.resolve(end).nodeAfter?.isText) return end + 1;
    return null;
  }
  if (atEnd) return end - 2;
  if (atStart && doc.resolve(start).nodeBefore?.isText) return start - 1;
  return null;
}

const PLAIN_ARROWS: Record<string, 1 | -1> = { ArrowLeft: -1, ArrowRight: 1 };
const DELETES: Record<string, 1 | -1> = { Backspace: -1, Delete: 1 };

/** The escape run (`%20`, shown as a space) the caret steps or deletes
 *  over toward `dir`, as document positions; null where there is none. */
function escapeRunAt(
  state: EditorState,
  dir: 1 | -1,
): { from: number; to: number } | null {
  const { selection } = state;
  const { $from } = selection;
  if (!selection.empty || !isLink($from.parent)) return null;
  const text = $from.parent.textContent;
  const dest = destRange(text);
  if (!dest) return null;
  const at = $from.parentOffset;
  const run = encodedRuns(text, ...dest).find((r) =>
    dir === 1 ? r.from <= at && at < r.to : r.from < at && at <= r.to,
  );
  if (!run) return null;
  const start = $from.start();
  return { from: start + run.from, to: start + run.to };
}

/** Enter in a link: at either end, the line breaks beside it; inside, the
 *  source is split as the text it is. */
function enterInLink(view: EditorView): void {
  const { selection } = view.state;
  const { $from } = selection;
  if (!selection.empty || !isLink($from.parent)) return;
  const node = $from.parent;
  const start = $from.before();
  const tr = view.state.tr;
  if ($from.parentOffset === 0)
    tr.setSelection(TextSelection.create(tr.doc, start));
  else if ($from.parentOffset === node.content.size)
    tr.setSelection(TextSelection.create(tr.doc, start + node.nodeSize));
  else
    tr.replaceWith(
      start,
      start + node.nodeSize,
      view.state.schema.text(node.textContent),
    ).setSelection(TextSelection.create(tr.doc, start + $from.parentOffset));
  view.dispatch(tr);
}

/** A link at or beside the caret whose destination has `%20` drawn as a
 *  space: iOS's own typing there is read back from the page in pieces. */
function besideDecodedLink(state: EditorState): boolean {
  const { $from, empty } = state.selection;
  if (!empty) return false;
  return [$from.parent, $from.nodeBefore, $from.nodeAfter].some((node) => {
    if (!node || !isLink(node)) return false;
    const dest = destRange(node.textContent);
    return !!dest && encodedRuns(node.textContent, ...dest).length > 0;
  });
}

/** A character typed beside such a link, put in as typing in the editor
 *  is (its input rules first), not left to the page. */
function typeBesideDecodedLink(view: EditorView, event: InputEvent): boolean {
  if (event.inputType !== "insertText" || !event.data || view.composing)
    return false;
  if (!besideDecodedLink(view.state)) return false;
  event.preventDefault();
  const { from, to } = view.state.selection;
  const text = event.data;
  const typed = () => view.state.tr.insertText(text, from, to);
  if (!view.someProp("handleTextInput", (f) => f(view, from, to, text, typed)))
    view.dispatch(typed().scrollIntoView());
  return true;
}

export function createLinkRevealPlugin(docPath: () => string | null) {
  return $prose((ctx) => {
    let defined = new Set<string>();
    let definitions: string[] = [];
    // A new set whenever a definition changes, its address too: the reveal
    // draws its links again by it (config).
    const track = (doc: ProseNode) => {
      const now = definitionsIn(doc);
      if (now.join("\n") === definitions.join("\n")) return;
      definitions = now;
      defined = labelsOf(now);
    };
    const reveal = linkReveal(
      cachedLabels((markdown) => ctx.get(remarkCtx).parse(markdown)),
      docPath,
      () => defined,
      () => definitions,
    );
    return new Plugin<RevealState>({
      key,
      state: {
        init: (_config, state) => {
          track(state.doc);
          return revealAll(state, reveal);
        },
        apply: (tr, prev, oldState, newState) => {
          if (tr.docChanged && touchesDefinition(tr)) track(newState.doc);
          return applyReveal(tr, prev, oldState, newState, reveal);
        },
      },
      props: {
        decorations: (state) => key.getState(state)?.set,
        // Pasted where its definition isn't, a reference would link nowhere.
        transformCopied: (slice, view) =>
          inlineReferences(slice, view.state.doc),
        handleDOMEvents: {
          beforeinput: (view, event) =>
            typeBesideDecodedLink(view, event as InputEvent),
        },
        handleKeyDown(view, event) {
          if (isImeKeyEvent(view, event)) return false;
          if (event.key === "Enter") {
            enterInLink(view);
            return false;
          }
          const modified =
            event.shiftKey || event.altKey || event.ctrlKey || event.metaKey;
          const dir = PLAIN_ARROWS[event.key];
          // `%20` reads as one space, so it is passed or deleted as one.
          const step = dir ?? DELETES[event.key];
          const run = step && !modified ? escapeRunAt(view.state, step) : null;
          if (run) {
            event.preventDefault();
            const tr = dir
              ? view.state.tr.setSelection(
                  TextSelection.create(
                    view.state.doc,
                    dir === 1 ? run.to : run.from,
                  ),
                )
              : view.state.tr.delete(run.from, run.to);
            view.dispatch(tr);
            return true;
          }
          if (!dir || modified) return false;
          // Arrows pressed fast run ahead of the state's selection.
          const to = arrowPastLinkEdge(stateWithLiveSelection(view), dir);
          if (to === null) return false;
          event.preventDefault();
          view.dispatch(
            view.state.tr.setSelection(
              TextSelection.create(view.state.doc, to),
            ),
          );
          return true;
        },
      },
    });
  });
}
