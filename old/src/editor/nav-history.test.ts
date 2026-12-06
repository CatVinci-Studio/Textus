import { describe, expect, it } from "vitest";
import { NavHistory } from "./nav-history";

const alive = () => true;
/** `top` px down a page of 1000 px blocks. */
const at = (tabId: string, top: number) => ({
  tabId,
  place: { block: Math.floor(top / 1000), into: top % 1000 },
});

describe("Back and Forward", () => {
  it("returns along the places jumps left, and forward again", () => {
    const history = new NavHistory();
    history.leave(at("a", 0));
    history.leave(at("a", 900));
    const here = at("b", 0);
    expect(history.step(-1, here, alive)).toEqual(at("a", 900));
    expect(history.step(-1, at("a", 900), alive)).toEqual(at("a", 0));
    expect(history.step(-1, at("a", 0), alive)).toBeNull();
    expect(history.step(1, at("a", 0), alive)).toEqual(at("a", 900));
    expect(history.step(1, at("a", 900), alive)).toEqual(here);
  });

  it("skips closed tabs, keeps nearby places as one, and a new jump drops Forward", () => {
    const history = new NavHistory();
    history.leave(at("gone", 0));
    history.leave(at("a", 100));
    history.leave(at("a", 120));
    const open = (id: string) => id !== "gone";
    expect(history.step(-1, at("b", 0), open)).toEqual(at("a", 100));
    history.leave(at("a", 100));
    expect(history.step(1, at("c", 0), open)).toBeNull();
    history.step(-1, at("c", 0), open);
    expect(history.step(-1, at("a", 100), open)).toBeNull();
  });
});
