import { beforeEach, describe, expect, it, vi } from "vitest";
import { version as APP_VERSION } from "../../../../package.json";
import { manifestAsRead } from "./manifest-as-read";
import { standIn } from "../../../platform/utils/stand-in";

const installed = new Map<string, string>();
const dev = new Set<string>();
const ipc = {
  catalog: vi.fn(),
  cachedCatalog: vi.fn(() => Promise.resolve(null)),
  skillCatalog: vi.fn(() => Promise.resolve([])),
  installFromCatalog: vi.fn(() => Promise.resolve()),
};
vi.mock("../../../platform/ipc", () => ({ plugins: ipc }));
let textusAi = true;
vi.mock("../../../platform/capabilities", async (actual) => ({
  ...(await actual<typeof import("../../../platform/capabilities")>()),
  get hasTextusAi() {
    return textusAi;
  },
}));
vi.mock("../manager", () => ({
  loadPlugins: vi.fn(() => Promise.resolve()),
}));
vi.mock("./plugin-records", async (actual) => ({
  ...(await actual<typeof import("./plugin-records")>()),
  pluginName: (r: { id: string }) => r.id,
  pluginText: (_r: unknown, text: string) => text,
  pluginRecord: (id: string) =>
    installed.has(id)
      ? {
          id,
          status: "on",
          origin: dev.has(id) ? "dev" : "installed",
          manifest: { version: installed.get(id) },
        }
      : undefined,
}));
vi.mock("../plugin-switches", () => ({
  setPluginEnabled: vi.fn(() => Promise.resolve()),
}));

const {
  catalogSnapshot,
  installFromCatalog,
  loadCatalog,
  offeredItems,
  searchCatalog,
  sortCatalog,
  updateFor,
} = await import("./catalog");

const [major, minor] = APP_VERSION.split(".").map(Number);
const NEWER = `${major}.${minor + 1}.0`;

const entry = (id: string, version: string, engine: string) => ({
  id,
  // What the backend reads off the range (catalog/fitting.rs).
  needsTextus: engine === `>=${NEWER}` ? NEWER : null,
  version,
  official: true,
  size: 1,
  screenshots: [],
  readme: {},
  // As Rust reads it (manifest/read.rs).
  manifest: manifestAsRead(fields({ id, version, engine })),
});

function fields(m: { id: string; version: string; engine: string }) {
  return {
    id: m.id,
    name: m.id,
    version: m.version,
    publisher: "catvinci",
    engines: { textus: m.engine },
  };
}

describe("catalog versions this Textus can run", () => {
  beforeEach(async () => {
    installed.clear();
    installed.set("catvinci.old", "0.1.0");
    installed.set("catvinci.ok", "0.1.0");
    ipc.installFromCatalog.mockClear();
    ipc.catalog.mockResolvedValue([
      entry("catvinci.old", "0.2.0", `>=${NEWER}`),
      entry("catvinci.ok", "0.2.0", `>=${APP_VERSION}`),
      entry("catvinci.new", "1.0.0", `>=${NEWER}`),
    ]);
    await loadCatalog(true);
  });

  it("offers an update only when the new version runs here", () => {
    expect(updateFor("catvinci.ok")).toBe("0.2.0");
    expect(updateFor("catvinci.old")).toBeNull();
  });

  it("never offers the catalog's build over a developer's loaded folder", () => {
    dev.add("catvinci.ok");
    expect(updateFor("catvinci.ok")).toBeNull();
    dev.delete("catvinci.ok");
  });

  it("names the Textus a plugin needs, and refuses to install it", async () => {
    await expect(installFromCatalog("catvinci.new")).rejects.toThrow(NEWER);
    expect(ipc.installFromCatalog).not.toHaveBeenCalled();
    await installFromCatalog("catvinci.ok");
    expect(ipc.installFromCatalog).toHaveBeenCalledWith("catvinci.ok");
  });
});

describe("the catalog without Textus AI (iOS)", () => {
  const tools = {
    aiTools: [
      {
        name: "search",
        description: "Searches",
        parameters: { type: "object" },
      },
    ],
  };
  const withManifest = (id: string, extra: object) => {
    const e = entry(id, "1.0.0", `>=${APP_VERSION}`);
    const read = fields({ id, version: "1.0.0", engine: `>=${APP_VERSION}` });
    return { ...e, manifest: manifestAsRead({ ...read, ...extra }) };
  };

  it("leaves out a plugin that says it needs Textus AI", async () => {
    ipc.catalog.mockResolvedValue([
      withManifest("catvinci.keenable", {
        needsTextusAi: true,
        contributes: tools,
      }),
      withManifest("catvinci.heading-numbers", { contributes: tools }),
    ]);
    textusAi = false;
    await loadCatalog(true);
    const shown = (s = catalogSnapshot()) =>
      s.status === "ready" ? s.items.map((i) => i.id) : [];
    expect(shown()).toEqual(["catvinci.heading-numbers"]);
    textusAi = true;
    await loadCatalog(true);
    expect(shown()).toEqual(["catvinci.keenable", "catvinci.heading-numbers"]);
  });
});

describe("the catalog list", () => {
  const item = (
    id: string,
    description: string,
    installs?: number,
    updated?: string,
  ) =>
    standIn<Parameters<typeof searchCatalog>[0][number]>({
      id,
      installs,
      updated,
      manifest: { name: id, description, author: "CatVinci Studio" },
    });
  const list = [
    item("catvinci.kanban", "Boards of cards", 50, "2026-11-01"),
    item("catvinci.graph", "A graph view of your notes", 90, "2026-10-01"),
    item("catvinci.abc", "Music notation", 10, "2026-11-05"),
  ];
  const ids = (l: typeof list) => l.map((i) => i.id);

  it("finds a plugin when every word is in its name, description or maker", () => {
    expect(ids(searchCatalog(list, "kanban"))).toEqual(["catvinci.kanban"]);
    expect(ids(searchCatalog(list, "catvinci graph view"))).toEqual([
      "catvinci.graph",
    ]);
    expect(searchCatalog(list, "CatVinci Studio")).toHaveLength(3);
    expect(searchCatalog(list, "no such plugin")).toHaveLength(0);
  });

  it("sorts the most installed first, the latest first, or by name", () => {
    expect(ids(sortCatalog(list, "popular"))).toEqual([
      "catvinci.graph",
      "catvinci.kanban",
      "catvinci.abc",
    ]);
    expect(ids(sortCatalog(list, "newest"))[0]).toBe("catvinci.abc");
    expect(ids(sortCatalog(list, "name"))).toEqual([
      "catvinci.abc",
      "catvinci.graph",
      "catvinci.kanban",
    ]);
  });
});

describe("the market's list", () => {
  it("leaves out what is installed and what is unlisted, still updated where installed", () => {
    const of = (id: string, unlisted?: boolean) =>
      ({ id, unlisted }) as Parameters<typeof offeredItems>[0][number];
    const items = [of("a"), of("pages", true), of("b")];
    expect(offeredItems(items, new Set(["b"])).map((i) => i.id)).toEqual(["a"]);
  });
});
