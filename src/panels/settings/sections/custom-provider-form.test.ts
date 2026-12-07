import { describe, expect, it } from "vitest";
import { PROVIDER_CATALOG } from "../../../platform/bindings/ai";
import { behavesLikeChoices } from "./custom-provider-form";

describe("what a custom endpoint can be set up as", () => {
  it("offers the catalog's OpenAI-compatible servers, not other dialects or itself", () => {
    const ids = behavesLikeChoices(PROVIDER_CATALOG).map((e) => e.id);
    expect(ids).toEqual(
      expect.arrayContaining(["deepseek", "doubao", "minimax", "ollama"]),
    );
    for (const not of ["openai", "anthropic", "custom"])
      expect(ids).not.toContain(not);
  });
});
