// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useKeyed } from "./useKeyed";

describe("useKeyed", () => {
  it("keeps the first value while the key stays, and the new one once it changes", () => {
    const { result, rerender } = renderHook(
      ({ list }: { list: string[] }) => useKeyed(list, list.join()),
      { initialProps: { list: ["a", "b"] } },
    );
    const first = result.current;
    rerender({ list: ["a", "b"] });
    expect(result.current).toBe(first);
    const next = ["a", "c"];
    rerender({ list: next });
    expect(result.current).toBe(next);
  });
});
