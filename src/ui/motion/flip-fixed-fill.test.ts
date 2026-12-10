// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { standIn } from "../../platform/utils/stand-in";

/** Each slide started, and the hand that ends it. */
const runs: { frames: Keyframe[]; end: () => void }[] = [];
vi.mock("./motion", () => ({
  motionAllowed: () => true,
  length: () => 4,
  animate: (_el: Element, frames: Keyframe[]) => {
    let end = () => {};
    const finished = new Promise<void>((resolve) => (end = resolve));
    runs.push({ frames, end });
    return standIn<Animation>({ finished });
  },
}));
const { measure, play } = await import("./flip");

afterEach(() => {
  vi.restoreAllMocks();
  runs.length = 0;
  document.body.innerHTML = "";
});

/** A folder's row painted with the frame's gradient, fixed, at 100 px down
 *  until moved. */
function row() {
  const el = document.createElement("div");
  el.style.backgroundAttachment = "fixed";
  document.body.append(el);
  let at = 100;
  vi.spyOn(el, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(10, at, 200, 20),
  );
  return { el, moveTo: (top: number) => (at = top) };
}

it("slides a fixed background with the window's corner, marked while it slides", async () => {
  const { el, moveTo } = row();
  const before = measure([el]);
  moveTo(60);
  play(before);
  // Drawn where it was at first, 100 px down: the window's corner is
  // 100 px up from it; at its place, 60.
  expect(runs[0].frames[0]).toMatchObject({
    backgroundPosition: "-10px -100px",
  });
  expect(runs[0].frames[1]).toMatchObject({
    backgroundPosition: "-10px -60px",
  });
  expect(el.hasAttribute("data-gliding")).toBe(true);
  // Cut short by another slide: the first's end leaves the second's mark.
  const again = measure([el]);
  moveTo(20);
  play(again);
  runs[0].end();
  await Promise.resolve();
  expect(el.hasAttribute("data-gliding")).toBe(true);
  runs[1]?.end();
  await Promise.resolve();
});

it("leaves an element with no fixed background unmarked", () => {
  const { el, moveTo } = row();
  el.style.backgroundAttachment = "";
  const before = measure([el]);
  moveTo(60);
  play(before);
  expect(runs[0].frames[0]).not.toHaveProperty("backgroundPosition");
  expect(el.hasAttribute("data-gliding")).toBe(false);
});
