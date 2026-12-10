// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fadesInOnArrival } from "./picture-arrival";

const picture = (clock: { at: number }) => {
  const img = document.createElement("img");
  const arrival = fadesInOnArrival(img, () => clock.at);
  return { img, arrival };
};

describe("a picture arriving", () => {
  it("fades in when it had to be fetched, and shows at once when at hand", () => {
    const clock = { at: 0 };
    const fetched = picture(clock);
    const cached = picture(clock);
    fetched.arrival.asked();
    cached.arrival.asked();
    clock.at = 10;
    cached.img.dispatchEvent(new Event("load"));
    clock.at = 400;
    fetched.img.dispatchEvent(new Event("load"));
    expect(cached.img.hasAttribute("data-arrived")).toBe(false);
    expect(fetched.img.hasAttribute("data-arrived")).toBe(true);
    // Its fade over, the mark goes: a later edit doesn't replay it.
    fetched.img.dispatchEvent(new Event("animationend"));
    expect(fetched.img.hasAttribute("data-arrived")).toBe(false);
  });

  it("shows the rest at once when many arrive together", () => {
    const clock = { at: 0 };
    const all = Array.from({ length: 9 }, () => picture(clock));
    for (const { arrival } of all) arrival.asked();
    clock.at = 300;
    for (const { img } of all) img.dispatchEvent(new Event("load"));
    const fading = all.filter(({ img }) => img.hasAttribute("data-arrived"));
    expect(fading).toHaveLength(6);
    for (const { img } of fading) img.dispatchEvent(new Event("animationend"));
  });
});
