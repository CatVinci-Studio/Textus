// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue({ src: "assets/a.png" }),
  Channel: class {
    onmessage: unknown = null;
  },
}));
const platform = vi.hoisted(() => ({ raw: true }));
vi.mock("./capabilities", async (actual) => ({
  ...(await actual<typeof import("./capabilities")>()),
  get rawRequestBody() {
    return platform.raw;
  },
}));

import { fs } from "./ipc";
import { standIn } from "../utils/stand-in";

afterEach(() => vi.mocked(invoke).mockClear());

const picture = () =>
  new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });

describe("a pasted picture to the backend", () => {
  it("goes as its bytes, where it goes in the headers", async () => {
    platform.raw = true;
    await fs.savePastedImage("/notes/ä b.md", picture(), "png", "assets");
    const [cmd, body, options] = vi.mocked(invoke).mock.calls[0];
    expect(cmd).toBe("save_pasted_image");
    expect(body).toBeInstanceOf(Uint8Array);
    expect([...standIn<Uint8Array>(body)]).toEqual([137, 80, 78, 71]);
    expect(options?.headers).toEqual({
      "doc-path": encodeURIComponent("/notes/ä b.md"),
      ext: "png",
      folder: "assets",
    });
  });

  it("goes as base64 where the IPC carries no body (Android)", async () => {
    platform.raw = false;
    await fs.savePastedImage(null, picture(), "png", "assets");
    const [, body, options] = vi.mocked(invoke).mock.calls[0];
    expect(body).toBe(btoa(String.fromCharCode(137, 80, 78, 71)));
    expect((options?.headers as Record<string, string>)["doc-path"]).toBe("");
  });
});
