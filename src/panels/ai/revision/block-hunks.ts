import { keySteps } from "../../../platform/utils/lcs";
/** A place that differs: the document's blocks [from, to) were the earlier
 *  text's [baseFrom, baseTo). */
export interface Hunk {
  from: number;
  to: number;
  baseFrom: number;
  baseTo: number;
}

/** Where `now` differs from `base`, block by block (longest common run).
 *  Past what one table can diff, `anchored` still finds each place (for
 *  marks to review); without it the middle is one place. */
export function blockHunks(
  base: readonly string[],
  now: readonly string[],
  { anchored = false } = {},
): Hunk[] {
  const steps = keySteps(base, now, "insert", anchored);
  const hunks: Hunk[] = [];
  let i = 0;
  let j = 0;
  let open: Hunk | null = null;
  const close = () => {
    if (open) hunks.push({ ...open, baseTo: i, to: j });
    open = null;
  };
  for (const step of steps) {
    if (step === "same") {
      close();
      i++;
      j++;
      continue;
    }
    open ??= { from: j, to: j, baseFrom: i, baseTo: i };
    if (step === "insert") j++;
    else i++;
  }
  close();
  return hunks;
}
