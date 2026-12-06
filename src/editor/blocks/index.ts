// Every kind of block - table, math, code, picture, diagram, a README's
// HTML, a plugin's block - is one entry here: which Markdown it takes, how
// it is drawn, how it goes back to Markdown. Adding a kind changes nothing
// in the editor itself.
//
// A draft, fixed in step 3 when the first kind moves in.

export interface BlockKind<Data = unknown> {
  name: string;
  /** null: this Markdown is not this kind of block. */
  parse(markdown: string): Data | null;
  /** parse(serialize(data)) gives data back; a block nobody changed is
   *  saved as the bytes it was read from. */
  serialize(data: Data): string;
  /** Draws into host; returns what undoes it. */
  render(
    host: HTMLElement,
    data: Data,
    change: (next: Data) => void,
  ): () => void;
}

export const blockKinds: BlockKind[] = [];
