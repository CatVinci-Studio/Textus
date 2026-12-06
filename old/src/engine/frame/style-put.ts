/** What the clock writes, through `put`. */
export type Written =
  "left" | "top" | "width" | "height" | "transform" | "clipPath" | "translate";

/** What the clock last wrote to each style, and what the engine held then:
 *  the engine may spell a value its own way (a long fraction cut short),
 *  and React may have written since. */
const written = new WeakMap<
  CSSStyleDeclaration,
  Map<Written, { wrote: string; held: string }>
>();

/** `s[prop] = value`, unless it holds that already. */
export function put(
  s: CSSStyleDeclaration,
  prop: Written,
  value: string,
): void {
  let last = written.get(s);
  const was = last?.get(prop);
  const held = s[prop];
  if (held === value || (was && was.wrote === value && was.held === held))
    return;
  s[prop] = value;
  if (!last) written.set(s, (last = new Map()));
  last.set(prop, { wrote: value, held: s[prop] });
}
