// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { holdsMemory, installMemoryTable, mapSize } from "./memory-table";

describe("memory table", () => {
  it("counts a map's entries and the text of its keys and values", () => {
    const map = new Map<string, unknown>([
      ["ab", "cdef"],
      ["g", { svg: "123" }],
    ]);
    expect(mapSize(map)).toEqual({ entries: 2, chars: 7 });
    expect(
      mapSize(map, (value) => (value as { svg?: string }).svg?.length ?? 4),
    ).toEqual({ entries: 2, chars: 10 });
  });

  it("reads each holder when the table is read, not when it is listed", () => {
    const cache = new Map<string, string>();
    holdsMemory("test: cache", () => mapSize(cache));
    installMemoryTable();
    const table = (
      window as unknown as {
        __textusMemory: () => Record<string, { entries: number }>;
      }
    ).__textusMemory;
    expect(table()["test: cache"]).toEqual({ entries: 0, chars: 0 });
    cache.set("key", "value");
    expect(table()["test: cache"]).toEqual({ entries: 1, chars: 8 });
  });
});
