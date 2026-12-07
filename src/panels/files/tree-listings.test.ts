import { expect, it } from "vitest";
import en from "../../platform/i18n/locales/en";
import type { Strings } from "../../platform/i18n/strings";
import {
  TreeListings,
  unreadableText,
  type Lister,
  type Listing,
} from "./tree-listings";
import { standIn } from "../../platform/utils/stand-in";

/** A lister answering at once, each folder holding one file; the batches
 *  it was handed. */
function instant() {
  const batches: string[][] = [];
  const lister: Lister = async (paths, _how, each) => {
    batches.push(paths);
    for (const path of paths)
      each(path, {
        entries: [
          {
            name: "a.md",
            path: `${path}/a.md`,
            is_dir: false,
            hidden: false,
            ignored: false,
            modified_ms: null,
          },
        ],
      });
  };
  return { lister, batches };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

it("keeps a bounded number of listings, never one a row shows", async () => {
  const { lister } = instant();
  const store = new TreeListings(lister);
  const stop = store.subscribe("/f0", () => {});
  for (let i = 0; i < 1000; i++) store.want(`/f${i}`, "k");
  await tick();
  expect(store.size).toBeLessThanOrEqual(401);
  expect(store.get("/f0")).toBeDefined();
  expect(store.get("/f999")).toBeDefined();
  expect(store.get("/f1")).toBeUndefined();
  stop();
});

it("reads the folders wanted in one tick together, and each once", async () => {
  const { lister, batches } = instant();
  const store = new TreeListings(lister);
  store.want("/a", "1");
  store.want("/a/b", "1");
  store.want("/a", "1");
  await tick();
  expect(batches).toEqual([["/a", "/a/b"]]);
  // Already read for this key: not again; folded, read again on opening.
  store.want("/a", "1");
  store.fold("/a/b");
  store.want("/a/b", "1");
  await tick();
  expect(batches).toEqual([["/a", "/a/b"], ["/a/b"]]);
});

it("an older answer that comes after a newer request is passed over", async () => {
  const answers: ((n: number) => void)[] = [];
  const store = new TreeListings(
    (paths, _how, each) =>
      new Promise((done) =>
        answers.push((n) => {
          for (const path of paths)
            each(path, {
              entries: [
                {
                  name: `${n}`,
                  path: `${path}/${n}`,
                  is_dir: false,
                  hidden: false,
                  ignored: false,
                  modified_ms: null,
                },
              ],
            });
          done();
        }),
      ),
  );
  store.want("/a", "1");
  await tick();
  store.want("/a", "2");
  await tick();
  answers[1](2);
  answers[0](1);
  await tick();
  expect(store.get("/a")?.entries[0].name).toBe("2");
  expect(store.get("/a")?.key).toBe("2");
});

it("says why a folder can't be read: the drive gone by its name, not answering, the folder gone, else the error", () => {
  const t = standIn<Strings>(en);
  const failed = (why?: Listing["why"]): Listing => ({
    key: "k",
    entries: [],
    failed: "Permission denied",
    ...(why && { why }),
  });
  expect(unreadableText(failed({ kind: "driveGone", drive: "Exams" }), t)).toBe(
    t.treeDriveGone.replace("{name}", "Exams"),
  );
  expect(unreadableText(failed({ kind: "notResponding" }), t)).toBe(
    t.treeDriveNotResponding,
  );
  expect(unreadableText(failed({ kind: "folderGone" }), t)).toBe(
    t.treeFolderGone,
  );
  expect(unreadableText(failed(), t)).toBe("Permission denied");
});

it("tells whether a folder lists a path by its own answer, with no clock", async () => {
  const { lister } = instant();
  const store = new TreeListings(lister);
  store.want("/d", "k");
  // On its way: the answer decides.
  const listed = store.whenListed("/d", "/d/a.md").listed;
  const missing = store.whenListed("/d", "/d/b.md").listed;
  expect(await listed).toBe(true);
  expect(await missing).toBe(false);
  // Listed already: at once.
  expect(await store.whenListed("/d", "/d/a.md").listed).toBe(true);
  // Not listed, nothing on its way: it is read for the answer.
  expect(await store.whenListed("/d", "/d/b.md").listed).toBe(false);
});

it("gives up waiting for a folder's answer when told, keeping nothing", () => {
  const store = new TreeListings(() => new Promise(() => {}));
  const waiting = store.whenListed("/far", "/far/a.md");
  waiting.stop();
  // cast: what is waited on is the store's own.
  const answered = (store as unknown as { answered: Map<string, unknown> })
    .answered;
  expect(answered.has("/far")).toBe(false);
});

it("draws a row being revealed wherever it is, until let go", () => {
  const store = new TreeListings(instant().lister);
  let drawn = 0;
  const stop = store.subscribe("/d", () => drawn++);
  const release = store.reveal("/d", "/d/a.md");
  expect(store.isRevealing("/d/a.md")).toBe(true);
  release();
  expect(store.isRevealing("/d/a.md")).toBe(false);
  expect(drawn).toBe(2);
  stop();
});
