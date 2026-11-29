import { isCustomEntry } from "./custom-endpoints";

/** The one order providers are listed in, wherever they are offered for
 *  choosing: hosted ones (those `connected` first), then the local ones
 *  (Ollama, Magpie: the catalog's `local` flag), then the user's own
 *  endpoints. The catalog's order is kept inside each part. */
export function orderProviders<
  E extends { id: string; local: boolean; auth: readonly string[] },
>(catalog: readonly E[], connected?: (entry: E) => boolean): E[] {
  const place = (e: E) =>
    isCustomEntry(e) ? 3 : e.local ? 2 : connected?.(e) ? 0 : 1;
  // Array.sort is stable, so the catalog's order survives each tie.
  return [...catalog].sort((a, b) => place(a) - place(b));
}
