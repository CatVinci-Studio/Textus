import { describe, expect, it } from "vitest";
import { memoryFileStore, type FileStore } from "./file-store";
import { diskChanges, diskMirror } from "./disk-mirror";

describe("the visitor's file store", () => {
  it("keeps what is written and forgets what is removed", async () => {
    const store = memoryFileStore({ "/a.md": "a", "/b.md": "b" });
    await store.apply({ "/c.md": "c", "/a.md": "A" }, ["/b.md"]);
    expect(await store.all()).toEqual({ "/a.md": "A", "/c.md": "c" });
    await store.clear();
    expect(await store.all()).toEqual({});
  });

  it("hands out a copy, not its own map", async () => {
    const store = memoryFileStore({ "/a.md": "a" });
    const files = await store.all();
    files["/a.md"] = "changed";
    expect(await store.all()).toEqual({ "/a.md": "a" });
  });
});

describe("diskChanges", () => {
  it("lists the files written and the paths gone", () => {
    expect(
      diskChanges(
        { "/same.md": "x", "/edited.md": "old", "/gone.md": "g" },
        { "/same.md": "x", "/edited.md": "new", "/new.md": "n" },
      ),
    ).toEqual({
      put: { "/edited.md": "new", "/new.md": "n" },
      remove: ["/gone.md"],
    });
  });
});

describe("diskMirror", () => {
  it("writes only what changed since the last flush", async () => {
    const store = memoryFileStore({ "/a.md": "a", "/b.md": "b" });
    const writes: [Record<string, string>, readonly string[]][] = [];
    const watched: FileStore = {
      ...store,
      apply: (put, remove) => {
        writes.push([put, remove]);
        return store.apply(put, remove);
      },
    };
    const disk = { "/a.md": "a", "/b.md": "b" };
    const mirror = diskMirror(watched, disk);
    await mirror.flush();
    expect(writes).toEqual([]);
    disk["/a.md"] = "A";
    delete (disk as Record<string, string>)["/b.md"];
    await mirror.flush();
    await mirror.flush();
    expect(writes).toEqual([[{ "/a.md": "A" }, ["/b.md"]]]);
    expect(store.files).toEqual({ "/a.md": "A" });
  });

  it("keeps the page working when the store refuses a write", async () => {
    const refusing: FileStore = {
      ...memoryFileStore(),
      apply: () => Promise.reject(new Error("quota")),
    };
    const disk: Record<string, string> = {};
    const mirror = diskMirror(refusing, disk);
    disk["/a.md"] = "a";
    await expect(mirror.flush()).resolves.toBeUndefined();
  });

  it("lands writes in order, the newest last", async () => {
    const store = memoryFileStore();
    const started: string[] = [];
    const slow: FileStore = {
      ...store,
      apply: async (put, remove) => {
        started.push(put["/a.md"]);
        // The first write is slower than the second.
        await new Promise((resolve) =>
          setTimeout(resolve, started.length === 1 ? 20 : 0),
        );
        await store.apply(put, remove);
      },
    };
    const disk: Record<string, string> = { "/a.md": "1" };
    const mirror = diskMirror(slow, disk);
    disk["/a.md"] = "2";
    void mirror.flush();
    disk["/a.md"] = "3";
    await mirror.flush();
    expect(started).toEqual(["2", "3"]);
    expect(store.files).toEqual({ "/a.md": "3" });
  });
});
