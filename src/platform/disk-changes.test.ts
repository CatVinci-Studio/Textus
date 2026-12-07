// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as unknown[][]);
vi.mock("./backend", async () =>
  (await import("./backend.test-kit")).backendAnswering((...args) => {
    calls.push(args);
    return Promise.resolve();
  }),
);
const { follow } = await import("./disk-changes");

const settled = () => new Promise((r) => setTimeout(r, 0));
const hidden = (is: boolean) => {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => (is ? "hidden" : "visible"),
  });
  document.dispatchEvent(new Event("visibilitychange"));
};

afterEach(() => {
  calls.length = 0;
});

it("tells the backend which tabs are in front and whether the window is on screen", async () => {
  const tabs = follow({
    dirs: [],
    files: ["/n/a.md", "/n/b.md"],
    shown: ["/n/a.md"],
  });
  const tree = follow({ dirs: ["/n"], files: [] });
  await settled();
  expect(calls.at(-1)).toEqual([
    "disk_follow",
    ["/n"],
    ["/n/a.md", "/n/b.md"],
    [],
    ["/n/a.md"],
    true,
  ]);
  hidden(true);
  await settled();
  expect(calls.at(-1)?.at(-1)).toBe(false);
  hidden(false);
  await settled();
  expect(calls.at(-1)?.at(-1)).toBe(true);
  // Back to the front: the backend looks at what nothing reports, once
  // for the window however many parts follow.
  calls.length = 0;
  window.dispatchEvent(new Event("focus"));
  expect(calls).toEqual([["disk_window_back"]]);
  tabs.stop();
  tree.stop();
});
