// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DirEntryInfo } from "../platform/bindings/files";

/** A drive that answers each listing after 300 ms, as a slow share does. */
const LATENCY = 300;
const disk = vi.hoisted(() => ({
  folders: new Map<string, string[]>(),
  /** Calls to the backend, and folders asked for in them. */
  calls: 0,
  folders_asked: 0,
}));
function entriesOf(path: string): DirEntryInfo[] {
  const names = disk.folders.get(path);
  if (!names) throw new Error("No such file or directory (os error 2)");
  return names.map((name) => ({
    name: name.replace(/\/$/, ""),
    path: `${path}/${name.replace(/\/$/, "")}`,
    is_dir: name.endsWith("/"),
    hidden: name.startsWith("."),
    ignored: false,
    modified_ms: null,
  }));
}
const later = <T,>(make: () => T) =>
  new Promise<T>((resolve, reject) =>
    setTimeout(() => {
      try {
        resolve(make());
      } catch (err) {
        reject(err);
      }
    }, LATENCY),
  );
vi.mock("../platform/ipc", () => ({
  fs: {
    listDirs: (
      paths: string[],
      each: (listing: {
        path: string;
        entries?: DirEntryInfo[];
        error?: string;
      }) => void,
    ) => {
      disk.calls++;
      disk.folders_asked += paths.length;
      return Promise.all(
        paths.map((path) =>
          later(() => entriesOf(path)).then(
            (entries) => each({ path, entries }),
            (err: Error) => each({ path, error: err.message }),
          ),
        ),
      );
    },
  },
}));
vi.mock("../prefs/SettingsContext", () => ({
  useSettings: () => ({ t: {}, settings: { language: "en" } }),
}));

const { DirNode } = await import("./TreeNodes");
const { TreeContext, TreeRowActionsContext } = await import("./tree-shared");
const { OpenFolders } = await import("./useDiskWatch");
const { treeListings } = await import("./tree-listings");

beforeEach(() => {
  vi.useFakeTimers();
  disk.folders.clear();
  disk.calls = 0;
  disk.folders_asked = 0;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const openFolders = new OpenFolders();
const shared = {
  sort: "name" as const,
  scope: "all" as const,
  showHidden: false,
  versions: {},
  stale: {},
  refreshed: 0,
  openFolders,
  collapsed: {},
  dropInto: null,
  onRowMenu: null,
  onRowPointerDown: null,
  onRowPick: null,
  draft: null,
  finishDraft: async () => null,
  newDocument: null,
  reveal: null,
};

/** Each tree shown is a session of its own, as FileTree's. */
let session = 0;

function Tree({
  root = "/r",
  activePath = null,
}: {
  root?: string;
  activePath?: string | null;
}) {
  const [value] = useState(() => ({
    ...shared,
    session: `${++session}`,
    openMemory: treeListings.openIn(root),
  }));
  return (
    <TreeContext.Provider value={value}>
      <TreeRowActionsContext.Provider value={shared}>
        <DirNode
          path={root}
          depth={0}
          activePath={activePath}
          onFileSelect={() => {}}
        />
      </TreeRowActionsContext.Provider>
    </TreeContext.Provider>
  );
}

const rowShown = (container: HTMLElement, path: string) =>
  !!container.querySelector(`[data-path="${path}"]`);

/** Advances the clock until `path`'s row is drawn; the ms it took. */
async function msUntilShown(container: HTMLElement, path: string) {
  let ms = 0;
  while (!rowShown(container, path) && ms < 10_000) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    ms += 10;
  }
  return ms;
}

/** Lets the clock run `ms`, the answers due meanwhile coming in. */
const wait = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const click = (container: HTMLElement, path: string) =>
  act(() => {
    container.querySelector<HTMLElement>(`[data-path="${path}"]`)!.click();
  });

it("a tree closed and opened again draws its open folders at once, and reads them again together", async () => {
  // Four levels down to the open document: /r/a/b/c/d/doc.md.
  disk.folders.set("/r", ["a/", "x.md"]);
  disk.folders.set("/r/a", ["b/", "a.md"]);
  disk.folders.set("/r/a/b", ["c/"]);
  disk.folders.set("/r/a/b/c", ["d/"]);
  disk.folders.set("/r/a/b/c/d", ["doc.md"]);
  const doc = "/r/a/b/c/d/doc.md";
  const first = render(<Tree activePath={doc} />);
  const cold = await msUntilShown(first.container, doc);
  first.unmount();

  // Changed on disk while the tree was away.
  disk.folders.set("/r/a/b/c/d", ["doc.md", "new.md"]);
  const coldCalls = disk.calls;
  disk.calls = 0;
  disk.folders_asked = 0;
  const again = render(<Tree activePath={doc} />);
  const drawnAtOnce = rowShown(again.container, doc);
  await wait(0);
  const asked = disk.folders_asked;
  const calls = disk.calls;
  const fresh = await msUntilShown(again.container, "/r/a/b/c/d/new.md");
  console.info(
    `5 open folders on a 300 ms drive: first open ${cold} ms; reopen drawn at once: ${drawnAtOnce}, read again in ${fresh} ms`,
  );
  // The way down to the document asked for with the root, in one call.
  expect(cold).toBeLessThanOrEqual(LATENCY);
  expect(coldCalls).toBe(1);
  expect(drawnAtOnce).toBe(true);
  // Every open folder asked for at once, not one level after another.
  expect(asked).toBe(5);
  expect(calls).toBe(1);
  expect(fresh).toBeLessThanOrEqual(LATENCY);
});

it("the folders opened by hand stay open when the tree shows again; those in a folded one don't", async () => {
  disk.folders.set("/m", ["a/", "b/"]);
  disk.folders.set("/m/a", ["inner/"]);
  disk.folders.set("/m/a/inner", ["deep.md"]);
  disk.folders.set("/m/b", ["b.md"]);
  const first = render(<Tree root="/m" />);
  await wait(LATENCY);
  click(first.container, "/m/a");
  await wait(LATENCY);
  click(first.container, "/m/a/inner");
  click(first.container, "/m/b");
  await wait(LATENCY);
  expect(rowShown(first.container, "/m/a/inner/deep.md")).toBe(true);
  // Folding a folds what is open in it too, as it always has.
  click(first.container, "/m/a");
  first.unmount();

  const again = render(<Tree root="/m" />);
  expect(rowShown(again.container, "/m/b/b.md")).toBe(true);
  expect(rowShown(again.container, "/m/a/inner")).toBe(false);
  click(again.container, "/m/a");
  expect(
    again.container
      .querySelector('[data-path="/m/a/inner"]')
      ?.getAttribute("aria-expanded"),
  ).toBe("false");
});

it("a folder that can't be read says why, and is read again when it opens again", async () => {
  disk.folders.set("/e", ["gone/"]);
  const { container } = render(<Tree root="/e" />);
  await wait(LATENCY);
  click(container, "/e/gone");
  await wait(LATENCY);
  expect(container.querySelector(".tx-list-note")).not.toBeNull();
  disk.folders.set("/e/gone", ["back.md"]);
  click(container, "/e/gone");
  click(container, "/e/gone");
  await wait(LATENCY);
  expect(rowShown(container, "/e/gone/back.md")).toBe(true);
  expect(container.querySelector(".tx-list-note")).toBeNull();
});
