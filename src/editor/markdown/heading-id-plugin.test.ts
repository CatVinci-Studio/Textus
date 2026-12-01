import { describe, expect, it } from "vitest";
import {
  Fragment,
  Schema,
  Slice,
  type Node as ProseNode,
} from "@milkdown/kit/prose/model";
import { EditorState, type Transaction } from "@milkdown/kit/prose/state";
import { touchesHeading, withHeadingIds } from "./heading-id-plugin";
import { ReplaceEachStep } from "../find/replace-each";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    heading: { content: "text*", group: "block" },
    paragraph: { content: "text*", group: "block" },
    text: {},
  },
});

// "# Title" then a paragraph: heading 0..7, paragraph 7..13.
const state = EditorState.create({
  doc: schema.node("doc", null, [
    schema.node("heading", null, [schema.text("Title")]),
    schema.node("paragraph", null, [schema.text("body")]),
  ]),
});

describe("touchesHeading", () => {
  it("is false for typing in a paragraph", () => {
    expect(touchesHeading(state.tr.insertText("x", 9))).toBe(false);
  });

  it("is true for typing in a heading", () => {
    expect(touchesHeading(state.tr.insertText("x", 3))).toBe(true);
  });

  it("is true for a heading deleted or added", () => {
    expect(touchesHeading(state.tr.delete(0, 7))).toBe(true);
    const heading = schema.node("heading", null, [schema.text("New")]);
    expect(touchesHeading(state.tr.insert(13, heading))).toBe(true);
  });

  it("tells as a walk of each step's documents does, over many steps", () => {
    // The walk: each step's ranges looked up in its documents from the top.
    const walked = (tr: Transaction) =>
      tr.mapping.maps.some((map, i) => {
        let found = false;
        map.forEach((oldStart, oldEnd, newStart, newEnd) => {
          const look = (doc: ProseNode, from: number, to: number) =>
            doc.nodesBetween(from, to, (node) => {
              if (node.type.name === "heading") found = true;
              return !found && !node.isTextblock;
            });
          look(tr.docs[i], oldStart, oldEnd);
          look(tr.docs[i + 1] ?? tr.doc, newStart, newEnd);
        });
        return found;
      });
    // Headings few and far apart, so many steps miss them all.
    const blocks = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) =>
      schema.node(i % 6 === 5 ? "heading" : "paragraph", null, [
        schema.text("abcdef"),
      ]),
    );
    const start = EditorState.create({
      doc: schema.node("doc", null, blocks),
    });
    let seed = 5;
    const random = (n: number) => {
      seed = (seed * 16807) % 2147483647;
      return seed % n;
    };
    let touched = 0;
    for (let round = 0; round < 300; round++) {
      const tr = start.tr;
      for (let k = 1 + random(8); k > 0; k--) {
        const size = tr.doc.content.size;
        const at = random(size + 1);
        const pick = [0, 0, 1, 2, 3, 4, 4][random(7)];
        const type = random(2) ? "heading" : "paragraph";
        const fits = Math.max(1, Math.min(at, size - 1));
        // An edit the document can't take (a block inside a block) is skipped.
        try {
          if (pick === 0) tr.insertText("x", fits);
          else if (pick === 1) tr.delete(at, Math.min(size, at + random(6)));
          else if (pick === 2)
            tr.insert(
              tr.doc.resolve(fits).before(1),
              schema.node(type, null, [schema.text("new")]),
            );
          else if (pick === 3) tr.setBlockType(fits, fits, schema.nodes[type]);
          else
            tr.insertText(
              "yz",
              fits,
              Math.max(fits, Math.min(size - 1, at + 2)),
            );
        } catch {
          // Not this one.
        }
      }
      expect(touchesHeading(tr)).toBe(walked(tr));
      if (walked(tr)) touched++;
    }
    // Both answers came up.
    expect(touched).toBeGreaterThan(10);
    expect(touched).toBeLessThan(290);
  });

  it("looks up a step of many ranges from each range's block, not the top", () => {
    const doc = schema.node(
      "doc",
      null,
      Array.from({ length: 200 }, (_, i) =>
        schema.node(i === 150 ? "heading" : "paragraph", null, [
          schema.text("abcdef"),
        ]),
      ),
    );
    // One letter in each block from the `first`th on, in one step.
    const replaceEach = (first: number) =>
      EditorState.create({ doc }).tr.step(
        new ReplaceEachStep(
          Array.from({ length: 200 - first }, (_, i) => ({
            from: (first + i) * 8 + 2,
            to: (first + i) * 8 + 3,
            slice: new Slice(Fragment.from(schema.text("x")), 0, 0),
          })),
        ),
      );
    for (const [first, touches] of [
      [160, false],
      [100, true],
    ] as const) {
      const tr = replaceEach(first);
      for (const d of [tr.before, tr.doc])
        d.nodesBetween = () => {
          throw new Error("walked from the top");
        };
      expect(touchesHeading(tr)).toBe(touches);
      for (const d of [tr.before, tr.doc])
        delete (d as Partial<ProseNode>).nodesBetween;
    }
  });

  it("looks at a keystroke where it was typed, not at every heading", () => {
    for (const [at, touches] of [
      [9, false],
      [3, true],
    ] as const) {
      const tr = state.tr.insertText("x", at);
      tr.before.descendants = () => {
        throw new Error("walked every heading");
      };
      expect(touchesHeading(tr)).toBe(touches);
      delete (tr.before as Partial<ProseNode>).descendants;
    }
  });

  it("is true for a paragraph turned into a heading", () => {
    const tr = state.tr.setBlockType(8, 8, schema.nodes.heading);
    expect(touchesHeading(tr)).toBe(true);
  });
});

describe("withHeadingIds", () => {
  const withIds = new Schema({
    nodes: {
      doc: { content: "block+" },
      heading: {
        content: "text*",
        group: "block",
        attrs: { id: { default: "" } },
      },
      paragraph: { content: "text*", group: "block" },
      quote: { content: "block+", group: "block" },
      text: {},
    },
  });
  const h = (text: string) =>
    withIds.node("heading", null, [withIds.text(text)]);
  const p = withIds.node("paragraph", null, [withIds.text("body")]);
  const idOf = (node: { textContent: string }) =>
    node.textContent.toLowerCase();

  it("writes each heading's id, repeats numbered, nested ones too", () => {
    const doc = withIds.node("doc", null, [
      h("A"),
      p,
      withIds.node("quote", null, [h("A")]),
      h("B"),
      h("Constructor"),
    ]);
    const ids: string[] = [];
    withHeadingIds(doc, idOf).descendants((node) => {
      if (node.type.name === "heading") ids.push(node.attrs.id as string);
    });
    // Repeats as GitHub and headingIndex number them.
    // A name an object already has is a heading like any other.
    expect(ids).toEqual(["a", "a-1", "b", "constructor"]);
  });

  it("keeps every block without a heading, and a document with its ids", () => {
    const doc = withIds.node("doc", null, [h("A"), p]);
    const next = withHeadingIds(doc, idOf);
    expect(next.child(1)).toBe(doc.child(1));
    expect(withHeadingIds(next, idOf)).toBe(next);
  });
});
