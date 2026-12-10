// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Presence } from "../../ui/motion/usePresence";
import { TourLayer } from "./TourLayer";
import { standIn } from "../../platform/utils/stand-in";

afterEach(() => {
  cleanup();
  delete (HTMLElement.prototype as { getAnimations?: unknown }).getAnimations;
});

/** The closing stylesheet's fade, as a browser runs it (jsdom computes no
 *  CSS animations). */
function withExit() {
  const exit = standIn<Animation>({
    playState: "running",
    effect: { getComputedTiming: () => ({ endTime: 120 }) },
    finished: new Promise(() => {}),
  });
  Object.defineProperty(HTMLElement.prototype, "getAnimations", {
    configurable: true,
    value(this: HTMLElement) {
      return this.dataset.state === "closing" ? [exit] : [];
    },
  });
}

function Tour({ on }: { on: boolean }) {
  return (
    <Presence show={on}>
      {on && (
        <TourLayer
          target={null}
          open={false}
          phone={false}
          labelledBy="t"
          onEscape={() => {}}
        >
          <p id="t">Step</p>
        </TourLayer>
      )}
    </Presence>
  );
}

it("the tour, ended, fades out as it faded in rather than vanishing", () => {
  withExit();
  const { rerender, container } = render(<Tour on />);
  rerender(<Tour on={false} />);
  const layer = container.querySelector(".tour-layer");
  expect(layer?.getAttribute("data-state")).toBe("closing");
  expect(layer?.hasAttribute("inert")).toBe(true);
});
