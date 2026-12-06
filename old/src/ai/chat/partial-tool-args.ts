/** A string field scanned out of an incomplete JSON fragment: what has
 *  arrived of its value, and whether the closing quote has been seen. */
export interface PartialString {
  value: string;
  complete: boolean;
}

/**
 * Best-effort scanner for a generate_image or add_comment `arguments`
 * string still streaming in: returns every flat string field whose value has started, however the
 * fragment ends. Display only; parseProposal on the complete arguments wins.
 */
export function parsePartialToolArgs(
  fragment: string,
): Record<string, PartialString> {
  const fields: Record<string, PartialString> = {};
  const n = fragment.length;
  let i = 0;

  const skipWhitespace = () => {
    while (i < n && /\s/.test(fragment[i])) i++;
  };

  /** Reads the JSON string starting at fragment[i] === '"', decoding
   *  escapes, stopping cleanly if the fragment ends first. */
  const readString = (): PartialString => {
    i++;
    let out = "";
    while (i < n) {
      const ch = fragment[i];
      if (ch === '"') {
        i++;
        return { value: out, complete: true };
      }
      if (ch === "\\") {
        if (i + 1 >= n) break; // escape cut off at the fragment boundary
        const esc = fragment[i + 1];
        if (esc === "u") {
          if (i + 6 > n) break; // \uXXXX cut off mid-hex
          const code = parseInt(fragment.slice(i + 2, i + 6), 16);
          if (!Number.isNaN(code)) out += String.fromCharCode(code);
          i += 6;
        } else {
          const simple: Record<string, string> = {
            '"': '"',
            "\\": "\\",
            "/": "/",
            b: "\b",
            f: "\f",
            n: "\n",
            r: "\r",
            t: "\t",
          };
          out += simple[esc] ?? esc;
          i += 2;
        }
      } else {
        out += ch;
        i++;
      }
    }
    i = n;
    return { value: out, complete: false };
  };

  skipWhitespace();
  if (fragment[i] !== "{") return fields;
  i++;

  for (;;) {
    skipWhitespace();
    if (i >= n || fragment[i] === "}") return fields;
    if (fragment[i] === ",") {
      i++;
      continue;
    }
    if (fragment[i] !== '"') return fields; // malformed - stop guessing
    const key = readString();
    if (!key.complete) return fields;
    skipWhitespace();
    if (i >= n || fragment[i] !== ":") return fields;
    i++;
    skipWhitespace();
    if (i >= n) return fields;
    if (fragment[i] === '"') {
      const value = readString();
      fields[key.value] = value;
      if (!value.complete) return fields;
    } else {
      while (i < n && fragment[i] !== "," && fragment[i] !== "}") i++;
    }
  }
}
