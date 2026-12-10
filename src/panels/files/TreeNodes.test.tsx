// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { useMemo, useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DirEntryInfo } from "../../platform/bindings/files";

/** A drive that answers each listing after 300 ms, as a slow share does. */
const LATENCY = 300;
const disk = vi.hoisted(() => ({
  folders: new Map<string, string[]>(),
  /** Calls to the backend, and folders asked for in them. */
  calls: 0,
  folders_asked: 0,
  /** Calls that asked for every entry's time, a stat each. */
  timed: 0,
  /** Why a folder can't be read, as the backend would say. */
  why: null as null | { kind: "driveGone"; drive: string },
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
vi.mock("../../platform/ipc", () => ({
  fs: {
    listDirs: (
      paths: string[],
      how: { times: boolean },
      each: (listing: {
        path: string;
        entries?: DirEntryInfo[];
        error?: string;
        why?: unknown;
      }) => void,
    ) => {
      disk.calls++;
      if (how.times) disk.timed++;
      disk.folders_asked += paths.length;
      return Promise.all(
        paths.map((path) =>
          later(() => entriesOf(path)).then(
            (entries) => each({ path, entries }),
            (err: Error) => each({ path, error: err.message, why: disk.why }),
          ),
        ),
      );
    },
  },
}));
/** Each file row drawn, counted: what an action costs the tree. */
const drawn = vi.hoisted(() => ({ rows: 0 }));
vi.mock("./TreeRows", async (real) => {
  const rows = await real<typeof import("./TreeRows")>();
  const { createElement, memo } = await import("react");
  const Counted = (props: Parameters<typeof rows.FileNode>[0]) => {
    drawn.rows++;
    return createElement(rows.FileNode, props);
  };
  return { ...rows, FileNode: memo(Counted) };
});
vi.mock("../../platform/prefs/SettingsContext", () => ({
  useSettings: () => ({
    t: { treeDriveGone: "{name} is disconnected" },
    settings: { language: "en" },
  }),
}));

const { DirNode } = await import("./TreeNodes");
const { TreeContext, TreeRowActionsContext } = await import("./tree-shared");
const { OpenFolders } = await import("./useDiskWatch");
const { treeListings } = await import("./tree-listings");
const { ROWS_AT_ONCE } = await import("./TreeRowsInSight");

beforeEach(() => {
  vi.useFakeTimers();
  disk.folders.clear();
  disk.calls = 0;
  disk.folders_asked = 0;
  disk.timed = 0;
  disk.why = null;
  drawn.rows = 0;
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

/** One handler for the tree's life, as FileTree's. */
const noSelect = () => {};

/** Each tree shown is a session of its own, as FileTree's. */
let session = 0;

function Tree({
  root = "/r",
  activePath = null,
  refreshed = 0,
}: {
  root?: string;
  activePath?: string | null;
  /** Bumped: every open folder read again, as the disk watch asks. */
  refreshed?: number;
}) {
  const [base] = useState(() => ({
    ...shared,
    session: `${++session}`,
    openMemory: treeListings.openIn(root),
  }));
  const value = useMemo(() => ({ ...base, refreshed }), [base, refreshed]);
  return (
    <TreeContext.Provider value={value}>
      <TreeRowActionsContext.Provider value={shared}>
        <DirNode
          path={root}
          depth={0}
          activePath={activePath}
          onFileSelect={noSelect}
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
  // Sorted by name: no entry's time asked for.
  expect(disk.timed).toBe(0);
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
  expect(container.querySelector(".tree-failed")).not.toBeNull();
  disk.folders.set("/e/gone", ["back.md"]);
  click(container, "/e/gone");
  click(container, "/e/gone");
  await wait(LATENCY);
  expect(rowShown(container, "/e/gone/back.md")).toBe(true);
  expect(container.querySelector(".tree-failed")).toBeNull();
});

it("a share gone shows only why, none of its old rows, and shows again on its own once back", async () => {
  disk.folders.set("/s", ["exams/", "a.md"]);
  disk.folders.set("/s/exams", ["guide/", "q.md"]);
  disk.folders.set("/s/exams/guide", ["c.md"]);
  const { container, rerender } = render(<Tree root="/s" />);
  await wait(LATENCY);
  click(container, "/s/exams");
  await wait(LATENCY);
  click(container, "/s/exams/guide");
  await wait(LATENCY);
  expect(rowShown(container, "/s/exams/guide/c.md")).toBe(true);

  // The share drops: every open folder fails to read, the backend saying
  // the drive is gone.
  const kept = new Map(disk.folders);
  disk.folders.clear();
  disk.why = { kind: "driveGone", drive: "s" };
  rerender(<Tree root="/s" refreshed={1} />);
  await wait(LATENCY);
  expect(container.querySelectorAll(".tree-failed")).toHaveLength(1);
  expect(container.querySelector(".tree-failed")!.textContent).toContain(
    "s is disconnected",
  );
  expect(container.querySelector("[data-path]")).toBeNull();
  expect(treeListings.get("/s")?.why).toEqual({
    kind: "driveGone",
    drive: "s",
  });

  // Back: nothing reads it on a timer; the disk hub, which looks at what
  // the tree follows, tells of it, and it is read again with no Try Again,
  // the folders open as they were.
  for (const [k, v] of kept) disk.folders.set(k, v);
  disk.why = null;
  await wait(60_000);
  expect(container.querySelectorAll(".tree-failed")).toHaveLength(1);
  rerender(<Tree root="/s" refreshed={2} />);
  await wait(LATENCY * 3);
  expect(container.querySelector(".tree-failed")).toBeNull();
  expect(rowShown(container, "/s/exams/guide/c.md")).toBe(true);
});

it("a big folder mounts only the rows it shows; a tab switch draws only the rows it changes, a reread with no change none", async () => {
  const names = Array.from({ length: 2000 }, (_, i) => `第${i}章.md`);
  disk.folders.set("/big", names);
  const view = render(<Tree root="/big" />);
  await wait(LATENCY);
  const mounted = drawn.rows;
  // About two screens, however big the folder.
  expect(mounted).toBeLessThanOrEqual(ROWS_AT_ONCE);

  drawn.rows = 0;
  view.rerender(<Tree root="/big" activePath="/big/第1章.md" />);
  view.rerender(<Tree root="/big" activePath="/big/第2章.md" />);
  // On, then off and on: three rows, not the folder.
  expect(drawn.rows).toBe(3);

  drawn.rows = 0;
  view.rerender(<Tree root="/big" activePath="/big/第2章.md" refreshed={1} />);
  await wait(LATENCY);
  expect(disk.folders_asked).toBeGreaterThan(1);
  expect(drawn.rows).toBe(0);
  console.info(
    `2,000-file folder: ${mounted} rows mounted; tab switch 3 rows; unchanged reread 0 rows`,
  );
});
