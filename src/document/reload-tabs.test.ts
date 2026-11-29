// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

const process = vi.hoisted(() => {
  let text = "";
  return {
    keep: vi.fn(async (value: string) => void (text = value)),
    kept: vi.fn(async () => text),
  };
});
vi.mock("../platform/ipc", () => ({
  drafts: { keepPageTabs: process.keep, keptPageTabs: process.kept },
}));

import { keptTabs, readKeptTabs, writeKeptTabs } from "./reload-tabs";
import type { DocTab } from "./doc-tabs";

const tab = (over: Partial<DocTab>): DocTab => ({
  id: "a",
  path: "/n/a.md",
  content: "same",
  savedContent: "same",
  diskMtime: 1,
  sourceMode: false,
  reloadKey: 0,
  ...over,
});

afterEach(() => sessionStorage.clear());

describe("keptTabs", () => {
  it("keeps a saved document by its path and an unsaved one with its text", () => {
    const kept = keptTabs(
      [
        tab({}),
        tab({ id: "b", path: "/n/b.md", content: "edited" }),
        tab({ id: "c", path: null, content: "draft", savedContent: "" }),
      ],
      "b",
      true,
    );
    expect(kept.active).toBe(1);
    expect(kept.tabs[0]).toEqual({ id: "a", path: "/n/a.md" });
    expect(kept.tabs[1].text?.content).toBe("edited");
    expect(kept.tabs[2]).toMatchObject({
      path: null,
      text: { content: "draft" },
    });
  });

  it("keeps no text with draft recovery off, and a plugin view by what it shows", () => {
    const view = { plugin: "pdf", view: "reader", kind: "view" } as const;
    const kept = keptTabs(
      [tab({ content: "edited" }), tab({ id: "pdf", path: null, view })],
      "pdf",
      false,
    );
    expect(kept.tabs).toEqual([
      { id: "a", path: "/n/a.md" },
      { id: "pdf", path: null, view },
    ]);
    expect(kept.active).toBe(1);
  });
});

describe("the kept tabs in sessionStorage", () => {
  it("come back as they were written", async () => {
    const kept = keptTabs([tab({ content: "edited" })], "a", true);
    writeKeptTabs(kept);
    expect(await readKeptTabs()).toEqual(kept);
  });

  it("past the quota, go without text or id, so no draft is moved away", async () => {
    const kept = keptTabs([tab({ content: "edited" })], "a", true);
    const set = Storage.prototype.setItem;
    let calls = 0;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (calls++ === 0) throw new DOMException("full", "QuotaExceededError");
      set.call(this, key, value);
    };
    try {
      writeKeptTabs(kept);
    } finally {
      Storage.prototype.setItem = set;
    }
    const back = (await readKeptTabs())!.tabs[0];
    expect([back.id, back.text]).toEqual([undefined, undefined]);
  });

  it("after a pause in typing, write the text of the document typed in, not every unsaved one's", async () => {
    const big = "x".repeat(1000);
    const write = (a: string) =>
      writeKeptTabs(
        keptTabs(
          [
            tab({ id: "t1", content: a }),
            tab({ id: "t2", path: "/n/b.md", content: `${big}b` }),
          ],
          "t1",
          true,
        ),
      );
    write(`${big}a`);
    const set = vi.spyOn(Storage.prototype, "setItem");
    write(`${big}a2`);
    const keys = set.mock.calls.map(([key]) => key);
    set.mockRestore();
    expect(keys).toEqual([
      "textus-reload-tabs:text:t1",
      "textus-reload-tabs",
      "textus-tab-order",
    ]);
    const back = (await readKeptTabs())!.tabs;
    expect(back.map((t) => t.text?.content)).toEqual([`${big}a2`, `${big}b`]);
    // A tab closed takes its text with it.
    writeKeptTabs(keptTabs([tab({ id: "t1", content: "c" })], "t1", true));
    expect(sessionStorage.getItem("textus-reload-tabs:text:t2")).toBeNull();
  });

  it("are none in a new window", async () => {
    expect(await readKeptTabs()).toBeNull();
  });

  it("on Android are kept by the app's process, through its own commands and nothing a web page can reach", async () => {
    // The bridge every frame sees has no way to read or write them.
    const bridge = { top: () => 0 };
    (window as unknown as Record<string, unknown>).TextusAndroid = bridge;
    try {
      const kept = keptTabs([tab({ content: "edited" })], "a", true);
      writeKeptTabs(kept);
      expect(process.keep).toHaveBeenCalledWith(JSON.stringify(kept));
      expect(sessionStorage.getItem("textus-reload-tabs")).toBeNull();
      expect(await readKeptTabs()).toEqual(kept);
      expect(Object.keys(bridge)).toEqual(["top"]);
    } finally {
      delete (window as unknown as Record<string, unknown>).TextusAndroid;
    }
  });
});
