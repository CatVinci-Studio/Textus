import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import type { CoreEnv } from "../editor-core-env";

/**
 * A kind of block the editor has beyond plain text - a table, a formula,
 * code, a picture, a diagram, HTML, what a plugin draws - as one
 * registration: which Markdown it is, what it is in the document and how
 * that is written back, how it is drawn. The editor reads the registered
 * kinds where it is put together (editor-core-syntax.ts,
 * editor-core-input.ts) and knows none by name: a new kind is a
 * registration, with no change to the editor.
 */
export interface BlockType {
  name: string;
  /** Which Markdown it is: what reads it out of the text (remark). */
  markdown?: Part;
  /** What it is in the document: the node, which reads it from the
   *  Markdown tree and writes it back to Markdown. */
  node?: Part;
  /** How it is drawn: node views, decorations, what follows its text. */
  draws?: Part;
  /** Its own keys and typed shortcuts, ahead of the editor's. */
  keys?: Part;
  /** What it takes of a paste or a drop, ahead of the editor's own. */
  takes?: Part;
}

/** A part's plugins for one editor; `env.editing` leaves out of a
 *  read-only preview what is only for writing. */
type Part = (env: CoreEnv) => (MilkdownPlugin | MilkdownPlugin[])[];

const types: BlockType[] = [];
const loaders: (() => Promise<unknown>)[] = [];

/** Registers a kind of block, for every editor made from now on; the
 *  answer takes it out again. */
export function registerBlockType(type: BlockType): () => void {
  types.push(type);
  return () => {
    const at = types.indexOf(type);
    if (at >= 0) types.splice(at, 1);
  };
}

/** Kinds whose module isn't loaded with the window: `load` registers them,
 *  and is awaited before an editor is made on its own (a preview). */
export function registerBlockTypesLater(load: () => Promise<unknown>): void {
  loaders.push(load);
}

/** Every kind registered later, loaded. */
export async function blockTypesLoaded(): Promise<void> {
  await Promise.all(loaders.map((load) => load()));
}

/** Where the editor reads the registered kinds, in its load order. */
type Slot = "keys" | "reads" | "draws" | "takes";

const PARTS: Record<Slot, (keyof Omit<BlockType, "name">)[]> = {
  keys: ["keys"],
  reads: ["markdown", "node"],
  draws: ["draws"],
  takes: ["takes"],
};

/** The plugins of every registered kind for `slot`, kinds in the order
 *  they registered. */
export function blockParts(slot: Slot, env: CoreEnv): MilkdownPlugin[] {
  return types.flatMap((type) =>
    PARTS[slot].flatMap((part) => type[part]?.(env).flat() ?? []),
  );
}
