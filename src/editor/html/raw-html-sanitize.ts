/**
 * Renders raw HTML through the shared allow-list. A snippet whose outermost
 * tag isn't allowed returns null, so the caller shows the raw text.
 */

import { ALLOWED_TAGS, INLINE_TAGS, sanitizeNodes } from "./html-policy";
import { drawHtmlMath, mayHaveHtmlMath } from "./html-math";
import { loadKatex } from "../math/katex-loader";
import { onMemoryIdle } from "../../utils/memory-idle";
import { holdsMemory, mapSize } from "../../utils/memory-table";

type RenderedHtml = { html: string; inline: boolean } | null;

// The preview re-renders every fragment on each edit, and the output
// depends on the text alone. Bounded.
const renderCache = new Map<string, RenderedHtml>();
holdsMemory("html: sanitized fragments", () =>
  mapSize(renderCache, (shown) => shown?.html.length ?? 0),
);
const RENDER_CACHE_MAX = 500;
onMemoryIdle(() => renderCache.clear());

export function renderWhitelistedHtml(raw: string): RenderedHtml {
  const cached = renderCache.get(raw);
  if (cached !== undefined) return cached;
  const { rendered, final } = renderUncached(raw);
  // Formulas waiting for KaTeX: drawn again on a later pass, not cached.
  if (!final) return rendered;
  if (renderCache.size >= RENDER_CACHE_MAX) renderCache.clear();
  renderCache.set(raw, rendered);
  return rendered;
}

function renderUncached(raw: string): {
  rendered: RenderedHtml;
  final: boolean;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { rendered: null, final: true };

  const parsed = new DOMParser().parseFromString(trimmed, "text/html");
  const body = parsed.body;
  const firstElement = Array.from(body.childNodes).find(
    (n) => n.nodeType === Node.ELEMENT_NODE,
  ) as Element | undefined;
  if (!firstElement || !ALLOWED_TAGS.has(firstElement.localName.toLowerCase()))
    return { rendered: null, final: true };

  // Built in the inert parsed document: an <img> made in the live page would
  // start loading before it was shown.
  const wrapper = parsed.createElement("div");
  sanitizeNodes(Array.from(body.childNodes), wrapper, { linkTarget: true });
  // KaTeX's output after the allow-list, which would strip its classes.
  let final = true;
  if (mayHaveHtmlMath(wrapper.textContent ?? "") && !drawHtmlMath(wrapper)) {
    final = false;
    void loadKatex();
  }
  // Inline iff nothing block-level survived at the top, as GitHub renders a
  // lone <img> or <kbd>.
  const inline = Array.from(wrapper.children).every((el) =>
    INLINE_TAGS.has(el.tagName.toLowerCase()),
  );
  return { rendered: { html: wrapper.innerHTML, inline }, final };
}
