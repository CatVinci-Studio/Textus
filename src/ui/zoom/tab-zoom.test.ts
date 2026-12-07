// @vitest-environment jsdom
import { closeTabScope } from "../../platform/utils/tab-scope";
import { expect, it } from "vitest";
import {
  clearTabZooms,
  keepWindowZoomIn,
  onZoom,
  restoreZooms,
  setTabZoom,
  setWindowZoom,
  zoomOf,
  zoomsByPath,
} from "./tab-zoom";

it("gives a tab the window's zoom until it has its own, and keeps it as the default moves", () => {
  let told = 0;
  const stop = onZoom(() => told++);
  setWindowZoom(1.2);
  expect(zoomOf("a")).toBe(1.2);
  setTabZoom("b", 1.5);
  expect(zoomOf("b")).toBe(1.5);
  // A new default: the open tabs keep what they had.
  keepWindowZoomIn(["a", "b"]);
  setWindowZoom(0.9);
  expect([zoomOf("a"), zoomOf("b"), zoomOf("new")]).toEqual([1.2, 1.5, 0.9]);
  // Together: every tab back to the window's.
  clearTabZooms();
  expect(zoomOf("a")).toBe(0.9);
  expect(told).toBeGreaterThan(3);
  stop();
  setWindowZoom(1);
});

it("zooming is no change of look: what measures the look isn't asked again", async () => {
  const { onAppearance } = await import("../tokens/appearance");
  let told = 0;
  const stop = onAppearance(() => told++);
  setWindowZoom(1.25);
  setWindowZoom(1.5);
  await Promise.resolve();
  expect(told).toBe(0);
  document.documentElement.dataset.theme = "dark";
  await Promise.resolve();
  expect(told).toBe(1);
  stop();
});

it("keeps each tab's own zoom by its file, and takes back only sound ones", () => {
  setWindowZoom(1);
  setTabZoom("a", 1.4);
  setTabZoom("draft", 2);
  const kept = zoomsByPath((id) => (id === "a" ? "/n/a.md" : null));
  expect(kept).toEqual({ "/n/a.md": 1.4 });
  closeTabScope("a");
  closeTabScope("draft");
  // Read from disk: a zoom out of range, or none, is left out.
  restoreZooms(
    { "/n/a.md": 1.4, "/n/b.md": 40, "/n/c.md": "2" },
    new Map([
      ["/n/a.md", "x"],
      ["/n/b.md", "y"],
      ["/n/c.md", "z"],
    ]),
  );
  expect([zoomOf("x"), zoomOf("y"), zoomOf("z")]).toEqual([1.4, 1, 1]);
  clearTabZooms();
});
