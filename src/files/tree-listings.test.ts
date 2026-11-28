import { expect, it } from "vitest";
import { TreeListings, type Lister } from "./tree-listings";

/** A lister answering at once, each folder holding one file; the batches
 *  it was handed. */
function instant() {
  const batches: string[][] = [];
  const lister: Lister = async (paths, _times, each) => {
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
    (paths, _times, each) =>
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
