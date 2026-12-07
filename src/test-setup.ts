// Unit tests render in any language straight away: every language's strings
// are loaded before they run.
import { LANGS, loadLocale } from "./platform/i18n/strings";
import { standIn } from "./platform/utils/stand-in";

await Promise.all(LANGS.map(loadLocale));

// Popups keep themselves in the window by watching their size; jsdom has no
// ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// The editor measures where its caret is; jsdom lays nothing out.
if (typeof Range !== "undefined") {
  Range.prototype.getClientRects ??= () => standIn<DOMRectList>([]);
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
}
