// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const layout = vi.hoisted(() => ({
  tabs: [] as { id: string; path: string }[],
  listeners: new Set<() => void>(),
}));
vi.mock("../../../engine/layout/store", async (actual) => ({
  ...(await actual<object>()),
  windowTabs: () => layout.tabs,
  subscribeSplit: (listener: () => void) => {
    layout.listeners.add(listener);
    return () => layout.listeners.delete(listener);
  },
}));
vi.mock("../chat-history", () => ({
  loadConversationTurns: () => Promise.resolve([]),
}));
vi.mock("../../../ai/workspace/ai-root", () => ({ aiRoot: () => null }));

import {
  conversationFor,
  resetConversationsForTests,
} from "./conversation-registry";
import { setLiveConversation } from "../conversation-scope";

/** The window's one tab shows `path`. */
function visit(path: string) {
  layout.tabs = [{ id: "t", path }];
  for (const listener of layout.listeners) listener();
}

/** Starts conversation `id` as the live one of `path`'s scope. */
function talk(path: string, id: string) {
  visit(path);
  const model = conversationFor(id, path);
  setLiveConversation(path, id);
  return model;
}

describe("the window's conversations of folders it has left", () => {
  beforeEach(() => {
    resetConversationsForTests();
  });

  it("keeps the last few, not one for every folder ever visited", () => {
    const first = talk("/a.md", "c-a");
    visit("/b.md");
    // Left just now: still the same model, its turns as they were.
    expect(conversationFor("c-a", "/a.md")).toBe(first);
    for (const n of [1, 2, 3, 4, 5]) talk(`/f${n}.md`, `c-${n}`);
    // Pushed out by the folders left since: read again when come back to.
    expect(conversationFor("c-a", "/a.md")).not.toBe(first);
  });

  it("never lets go of one still drawn", () => {
    const first = talk("/g.md", "c-g");
    const stop = first.subscribe(() => {});
    for (const n of [6, 7, 8, 9, 10]) talk(`/f${n}.md`, `c-${n}`);
    expect(conversationFor("c-g", "/g.md")).toBe(first);
    stop();
  });
});
