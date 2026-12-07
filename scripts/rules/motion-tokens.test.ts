import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Timing comes from motion.css's tokens and movement from its shared moves,
// so one change there reaches everything and reduced motion reaches it too.
// Caught: the note badge named a keyframe that was nowhere, so it never
// animated; nine files each stopped their own loops for reduced motion, and
// the activity rail's working mark, in none of them, never stopped.

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));

/** Keyframes of their own, and why the shared moves don't cover them. */
const OWN_KEYFRAMES: Record<string, string> = {
  // "Working" loops.
  "panels/ai/chat/chat-progress.css agent-thinking-pulse": "thinking dots",
  "panels/ai/chat/chat-progress.css agent-caret-pulse": "caret while writing",
  "editor/editor-pending.css typing-caret-blink": "caret where AI types",
  // Two names, so each move starts the blink over.
  "editor/drawn-caret.css drawn-caret-blink-a": "the caret",
  "editor/drawn-caret.css drawn-caret-blink-b": "the caret",
  "panels/ai/revision/pending-picture.css pending-picture-drift":
    "picture being made",
  "panels/ai/revision/pending-picture.css pending-picture-sheen":
    "picture being made",
  // A state shown by colour or a stroke, not a part arriving.
  "panels/settings/settings-frame.css settings-search-hit":
    "tint fading as read",
  "panels/ai/margin/margin-cards.css review-link-draw": "connector drawn",
  "editor/editor-pending.css pending-strike-in": "strike arriving",
  "editor/editor-pending.css pending-landed": "tint after landing",
  "editor/editor-pending.css pending-fade-kept": "kept text settling",
};

/** A time written out: 200ms, 1.2s. Zero and 1ms (a step, not a motion)
 *  are not timing. */
const RAW_TIME = /(?<![\w-])(?!0m?s\b|1ms\b)\d*\.?\d+m?s\b/;
/** An easing written out: a keyword or a curve of its own. steps() is a
 *  blink's on and off, not a curve. */
const RAW_EASING =
  /(?<![\w-])(?:linear|ease(?:-in|-out|-in-out)?|cubic-bezier\()(?![\w-])/;

function stylesheets(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter(
      (file) =>
        file.endsWith(".css") &&
        !file.startsWith(join("ui", "motion", "motion")),
    )
    .map((file) => relative(SRC, join(SRC, file)).split(sep).join("/"));
}

/** A declaration's value with var() fallbacks taken out. */
function withoutFallbacks(value: string): string {
  return value.replace(/var\(\s*--[\w-]+\s*,[^()]*(\([^()]*\))?[^()]*\)/g, "");
}

describe("motion tokens", () => {
  const files = stylesheets();
  it("finds the stylesheets", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  for (const name of files) {
    const css = readFileSync(join(SRC, name), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      "",
    );
    it(name, () => {
      const timing = [
        ...css.matchAll(/(?:animation|transition)[\w-]*\s*:\s*([^;}]+)/g),
      ].map((m) => m[0].trim());
      const rawTimes = timing.filter((decl) =>
        RAW_TIME.test(withoutFallbacks(decl)),
      );
      // A 0s item is a switch (visibility at a fade's end): no curve.
      const rawEasings = timing.filter((decl) =>
        withoutFallbacks(decl)
          .split(/,(?![^(]*\))/)
          .some((item) => !/\s0s\b/.test(item) && RAW_EASING.test(item)),
      );
      const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)/g)]
        .map((m) => `${name} ${m[1]}`)
        .filter((entry) => !(entry in OWN_KEYFRAMES));
      expect({ rawTimes, rawEasings, keyframes }).toEqual({
        rawTimes: [],
        rawEasings: [],
        keyframes: [],
      });
    });
  }

  it("lists no keyframes that are gone", () => {
    const declared = new Set(
      files.flatMap((name) =>
        [
          ...readFileSync(join(SRC, name), "utf8").matchAll(
            /@keyframes\s+([\w-]+)/g,
          ),
        ].map((m) => `${name} ${m[1]}`),
      ),
    );
    expect(Object.keys(OWN_KEYFRAMES).filter((k) => !declared.has(k))).toEqual(
      [],
    );
  });

  it("names no keyframes that aren't there", () => {
    const all = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
      (file) => file.endsWith(".css"),
    );
    const sheets = all.map((file) =>
      readFileSync(join(SRC, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
    );
    const there = new Set(
      sheets.flatMap((css) =>
        [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1]),
      ),
    );
    const WORDS =
      /^(ease-in|ease-out|ease-in-out|step-start|step-end|alternate-reverse)$/;
    const missing = sheets.flatMap((css, at) =>
      [...css.matchAll(/animation(?:-name)?\s*:\s*([^;}]+)/g)].flatMap((m) =>
        m[1]
          .replace(/[\w-]+\([^()]*(\([^()]*\)[^()]*)*\)/g, " ")
          .split(/[\s,]+/)
          .filter(
            (word) =>
              /^[a-z][\w]*-[\w-]+$/.test(word) &&
              !WORDS.test(word) &&
              !there.has(word),
          )
          .map((word) => `${all[at]} ${word}`),
      ),
    );
    expect(missing).toEqual([]);
  });

  it("repeats a loop by the loop switch, never `infinite`", () => {
    const all = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
      (file) => file.endsWith(".css"),
    );
    const endless = all.filter((file) =>
      /animation[\w-]*\s*:[^;}]*\binfinite\b/.test(
        readFileSync(join(SRC, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""),
      ),
    );
    expect(endless).toEqual([]);
  });
});
