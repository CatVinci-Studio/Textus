import { describe, expect, it, vi } from "vitest";
import table from "../../../src-tauri/src/commands/vault/link-cases.json";
import { standInResolveAmong } from "./link-stand-in";

// The table's plugin document types, on as a running plugin's.
vi.mock("../../panels/plugins/store/plugin-records", () => ({
  pluginsSnapshot: () => [],
  runningPlugins: () => [
    {
      manifest: {
        contributes: {
          documentTypes: [{ extensions: ["qmd"], keep: null }],
        },
      },
    },
  ],
}));

const ROOT = "/v";
const at = (rel: string) => `${ROOT}/${rel}`;

describe("the browser's stand-in for the backend's resolver", () => {
  it("follows the case table Rust's resolver runs (vault/link-cases.json)", () => {
    expect(table.pluginDocuments).toEqual(["qmd"]);
    const files = table.files.map(at);
    for (const c of table.cases) {
      const [found] = standInResolveAmong(ROOT, files, [
        { note: c.note, wiki: c.wiki, from: at(c.from) },
      ]);
      const got = found?.exists ? found.path : null;
      expect(got, c.name).toBe(c.expect === null ? null : at(c.expect));
    }
  });

  it("places a link to nothing where following it makes it, nowhere above the top", () => {
    const files = ["Note.md", "a/y.md"].map(at);
    const ask = (note: string, wiki: boolean, from: string) =>
      standInResolveAmong(ROOT, files, [{ note, wiki, from: at(from) }])[0];
    expect(ask("New", true, "a/y.md")).toEqual({
      path: at("a/New.md"),
      exists: false,
    });
    expect(ask("../x.md", false, "Note.md")).toBeNull();
    expect(ask("../Note.md", false, "a/y.md")?.path).toBe(at("Note.md"));
  });
});
