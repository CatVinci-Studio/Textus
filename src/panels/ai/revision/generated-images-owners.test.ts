import { describe, expect, it, vi } from "vitest";
import {
  claimGeneratedImages,
  generatedImageUrl,
  loadGeneratedImage,
} from "./generated-images";
import { closeTabScope } from "../../../platform/utils/tab-scope";

const backend = vi.hoisted(() => ({
  generatedImage: vi.fn(() =>
    Promise.resolve({
      mime: "image/png",
      ext: "png",
      width: 1,
      height: 1,
      dataBase64: "iVBORw0KGgo=",
    }),
  ),
  discardGeneratedImage: vi.fn(() => Promise.resolve()),
}));
vi.mock("../../../platform/ipc", () => ({ ai: backend }));

describe("an AI picture's copy in the window", () => {
  it("goes when the last tab showing it closes, and the backend keeps its own", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    await loadGeneratedImage("pic1");
    const url = generatedImageUrl("pic1");
    expect(url).toMatch(/^blob:/);
    claimGeneratedImages("tab-a", ["pic1"]);
    claimGeneratedImages("tab-b", ["pic1"]);
    closeTabScope("tab-a");
    expect(generatedImageUrl("pic1")).toBe(url);
    closeTabScope("tab-b");
    expect(generatedImageUrl("pic1")).toBeNull();
    expect(revoke).toHaveBeenCalledWith(url);
    expect(backend.discardGeneratedImage).not.toHaveBeenCalled();
    // Shown again (a kept proposal reopened): loaded afresh.
    expect(await loadGeneratedImage("pic1")).toBe(true);
    expect(backend.generatedImage).toHaveBeenCalledTimes(2);
  });
});
