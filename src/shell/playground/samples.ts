import type { Lang } from "../../platform/i18n/langs";

/** The folder the playground's files live in. */
export const PLAYGROUND_ROOT = "/Textus";

/** The English samples: seeded beside the Chinese ones for every other UI
 *  language. The novel stays Chinese everywhere. */
const ENGLISH_ONLY = ["Welcome.md", "AI draft.md"];

const isChinese = (lang: Lang) => lang === "zh" || lang === "zh-Hant";

/** The sample the AI's example answers are written for, as a visitor in
 *  `lang` has it: its name, without the extension. */
export const aiSampleName = (lang: Lang) =>
  isChinese(lang) ? "AI 写的草稿" : "AI draft";

/** Which samples a visitor in `lang` gets, by their path under
 *  samples/, and the one opened first. */
export function sampleChoice(
  lang: Lang,
  names: readonly string[],
): { names: string[]; open: string } {
  const chinese = isChinese(lang);
  return {
    names: names.filter((name) => !chinese || !ENGLISH_ONLY.includes(name)),
    open: chinese ? "AI 写的草稿.md" : "Welcome.md",
  };
}

type Loaders = Record<string, () => Promise<string>>;

/** Each sample's text by its path under samples/, as the build bundles
 *  them: one lazy chunk each, fetched on a first visit only. */
const SAMPLES = import.meta.glob<string>("./samples/**/*", {
  query: "?raw",
  import: "default",
});

/** The first visit's folder for `lang`: each file's text by its path, and
 *  the document to open. */
export async function seedFiles(
  lang: Lang,
  loaders: Loaders = SAMPLES,
): Promise<{ files: Record<string, string>; open: string }> {
  const byName = new Map(
    Object.entries(loaders).map(([key, load]) => [
      key.replace(/^\.\/samples\//, ""),
      load,
    ]),
  );
  const { names, open } = sampleChoice(lang, [...byName.keys()]);
  const texts = await Promise.all(names.map((name) => byName.get(name)!()));
  const files: Record<string, string> = {};
  names.forEach((name, i) => (files[`${PLAYGROUND_ROOT}/${name}`] = texts[i]));
  return { files, open: `${PLAYGROUND_ROOT}/${open}` };
}
