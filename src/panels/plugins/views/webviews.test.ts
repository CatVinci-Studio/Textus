import { describe, expect, it } from "vitest";
import {
  closingWebview,
  createWebview,
  releaseWebview,
  webview,
  webviewForKey,
  removeWebview,
  setWebviewState,
  webviewState,
} from "./webviews";

describe("a plugin page's kept state", () => {
  it("is kept for the latest code blocks only", () => {
    for (let i = 0; i < 600; i++) {
      const record = createWebview("p", "codeBlock", `/a.md\np:x:${i}`);
      setWebviewState(record.key, { i });
      removeWebview(record.id);
    }
    expect(webviewState("/a.md\np:x:0")).toBeUndefined();
    expect(webviewState("/a.md\np:x:599")).toEqual({ i: 599 });
  });

  it("stays for a view however many blocks come after", () => {
    const view = createWebview("p", "sidebar", "p:side");
    setWebviewState(view.key, "open");
    for (let i = 0; i < 600; i++) {
      const record = createWebview("p", "codeBlock", `/b.md\np:x:${i}`);
      setWebviewState(record.key, i);
      removeWebview(record.id);
    }
    expect(webviewState("p:side")).toBe("open");
  });
});

describe("a plugin page let go", () => {
  it("is kept until its page has closed, out of lookups meanwhile", async () => {
    const record = createWebview("p", "view", "tab:t1");
    let closed!: () => void;
    closingWebview(record.id, new Promise<void>((done) => (closed = done)));
    const released: string[] = [];
    releaseWebview(record.id, (r) => released.push(r.id));
    // Still there for what the page said on its way out.
    expect(webview(record.id)).toBe(record);
    expect(webviewForKey("tab:t1")).toBeUndefined();
    expect(released).toEqual([]);
    closed();
    await new Promise((done) => setTimeout(done, 0));
    expect(webview(record.id)).toBeUndefined();
    expect(released).toEqual([record.id]);
  });

  it("goes at once when no page of it is closing", () => {
    const record = createWebview("p", "sidebar", "p:list");
    releaseWebview(record.id, () => {});
    expect(webview(record.id)).toBeUndefined();
  });
});
