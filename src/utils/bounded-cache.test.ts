// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { BoundedCache, textBytes } from "./bounded-cache";
import { releaseIdleMemory } from "./memory-idle";
import { installMemoryTable } from "./memory-table";
import { Scope } from "./scope";

const table = () => {
  installMemoryTable();
  return (
    window as unknown as {
      __textusMemory: () => Record<string, { entries: number; bytes?: number }>;
    }
  ).__textusMemory();
};

describe("BoundedCache", () => {
  it("lets the entries used longest ago go past its bytes, one used again being fresh", () => {
    const cache = new BoundedCache<string, string>({
      name: "test: lru",
      maxBytes: 3 * 10,
      weigh: () => 10,
    });
    cache.set("a", "1");
    cache.set("b", "2");
    cache.set("c", "3");
    cache.get("a");
    cache.set("d", "4");
    expect([...cache.keys()]).toEqual(["c", "a", "d"]);
    expect(cache.bytes).toBe(30);
  });

  it("is never emptied whole at its cap, and keeps the newest however big", () => {
    const cache = new BoundedCache<string, string>({
      name: "test: big",
      maxBytes: 100,
      weigh: textBytes(),
    });
    cache.set("a", "x".repeat(10));
    cache.set("b", "x".repeat(10));
    cache.set("c", "x".repeat(10));
    expect(cache.size).toBe(3);
    cache.set("huge", "x".repeat(500));
    expect([...cache.keys()]).toEqual(["huge"]);
  });

  it("weighs itself in the memory table and gives its entries back when idle", () => {
    const cache = new BoundedCache<string, string>({
      name: "test: listed",
      maxBytes: 1000,
      weigh: textBytes(),
    });
    cache.set("ab", "cdef");
    expect(table()["test: listed"]).toEqual({ entries: 1, bytes: 12 });
    releaseIdleMemory();
    expect(cache.size).toBe(0);
  });

  it("leaves the table with its owner", () => {
    const owner = new Scope("test");
    const cache = new BoundedCache<string, string>({
      name: "test: owned",
      maxBytes: 1000,
      weigh: textBytes(),
      owner,
    });
    cache.set("a", "b");
    expect(table()["test: owned"]?.entries).toBe(1);
    owner.dispose();
    expect(table()["test: owned"]).toBeUndefined();
  });
});
