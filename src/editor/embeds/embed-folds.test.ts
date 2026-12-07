// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { installTestLocalStorage } from "../../platform/dev/test-local-storage";
import {
  resetUiStateForTests,
  setUiState,
  uiList,
} from "../../platform/storage/ui-state";
import { embedFolded, setEmbedFolded } from "./embed-folds";
import { standIn } from "../../platform/utils/stand-in";

describe("folded embeds", () => {
  beforeAll(installTestLocalStorage);
  beforeEach(() => {
    localStorage.clear();
    resetUiStateForTests();
  });

  it("are remembered until unfolded", () => {
    setEmbedFolded("a.md\nb.md#", true);
    expect(embedFolded("a.md\nb.md#")).toBe(true);
    expect(embedFolded("a.md\nc.md#")).toBe(false);
    setEmbedFolded("a.md\nb.md#", false);
    expect(embedFolded("a.md\nb.md#")).toBe(false);
  });

  it("keep the 300 latest, the oldest going first", () => {
    for (let i = 0; i < 301; i++) setEmbedFolded(`k${i}`, true);
    expect(embedFolded("k0")).toBe(false);
    expect(embedFolded("k1")).toBe(true);
    expect(embedFolded("k300")).toBe(true);
  });

  it("kept apart before, are moved in with every drawn block's; what isn't a key is left", () => {
    setUiState("foldedEmbeds", standIn<string[]>("nonsense"));
    expect(embedFolded("nonsense")).toBe(false);
    setUiState("foldedEmbeds", standIn<string[]>(["a", 3]));
    setUiState("openedEmbeds", ["b"]);
    expect(embedFolded("a")).toBe(true);
    expect(uiList("foldedBlocks")).toEqual(["a"]);
    expect(uiList("openedBlocks")).toEqual(["b"]);
    expect(uiList("foldedEmbeds")).toEqual([]);
    expect(uiList("openedEmbeds")).toEqual([]);
  });
});
