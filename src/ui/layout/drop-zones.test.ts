// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { dropGeometry, dropTargetAt, type DropGeometry } from "./drop-zones";
import {
  askGiveWay,
  givingWayNow,
  panelsGaveWay,
  sidebarGaveWay,
  layoutFits,
  refusal,
  setFrameLayout,
  setLayoutFits,
  setLayoutPlacer,
  setSidebarRoom,
  shortGivingWay,
} from "../frame/frame-store";

const phone = vi.hoisted(() => ({ on: false }));
vi.mock("../../platform/phone-layout", () => ({
  isPhoneLayout: () => phone.on,
}));

// Two islands side by side, each 400 x 600, the window's outer band left
// aside (x from 100, the outer edges far from the points tested).
const geometry: DropGeometry = {
  panes: [
    { rect: new DOMRect(0, 0, 400, 600), tabId: "a" },
    { rect: new DOMRect(400, 0, 400, 600), tabId: "b" },
  ],
  bars: [],
};
const at = (x: number, y: number, held?: ReturnType<typeof dropTargetAt>) =>
  dropTargetAt(x, y, geometry, "tab", held)?.zone;

describe("dropTargetAt", () => {
  it("an island's outer fifth opens beside it, its top or bottom stacks one, the rest joins it", () => {
    expect(at(400 + 75, 300)).toBe("left");
    expect(at(400 + 85, 300)).toBe("center");
    expect(at(400 + 200, 100)).toBe("center");
    expect(at(400 + 200, 80)).toBe("top");
    expect(at(400 + 200, 520)).toBe("bottom");
  });

  it("stacks under one column above the window's foot, under all of them at it", () => {
    const column = dropTargetAt(400 + 200, 520, geometry);
    expect(column).toMatchObject({ zone: "bottom", tabId: "b" });
    expect(column?.whole).toBeUndefined();
    expect(dropTargetAt(400 + 200, 595, geometry)).toMatchObject({
      zone: "bottom",
      whole: true,
    });
  });

  it("the place aimed at holds a little past its line", () => {
    const left = dropTargetAt(400 + 75, 300, geometry)!;
    expect(at(400 + 95, 300, left)).toBe("left");
    expect(at(400 + 105, 300, left)).toBe("center");
    const middle = dropTargetAt(400 + 200, 300, geometry)!;
    expect(at(400 + 70, 300, middle)).toBe("center");
    expect(at(400 + 60, 300, middle)).toBe("left");
  });

  it("a file splits only near an island's left or right, in a narrow band", () => {
    const file = (
      x: number,
      y: number,
      held?: ReturnType<typeof dropTargetAt>,
    ) => dropTargetAt(x, y, geometry, "file", held)?.zone;
    // 8% of 400 is 32, kept to at least 40 interface px.
    expect(file(400 + 35, 300)).toBe("left");
    expect(file(400 + 45, 300)).toBe("center");
    expect(at(400 + 45, 300)).toBe("left");
    expect(file(800 - 35 - 40, 300)).toBe("center");
    // Never above or below, an island's or the window's.
    expect(file(400 + 200, 20)).toBe("center");
    expect(file(400 + 200, 580)).toBe("center");
    expect(file(400 + 200, 595)).toBe("center");
    expect(at(400 + 200, 595)).toBe("bottom");
    // The split's outer left and right still put it beside all of them.
    expect(dropTargetAt(795, 300, geometry, "file")).toMatchObject({
      zone: "right",
      whole: true,
    });
    // Held a little past its line, as a tab's.
    const left = dropTargetAt(400 + 35, 300, geometry, "file")!;
    expect(file(400 + 48, 300, left)).toBe("left");
    expect(file(400 + 52, 300, left)).toBe("center");
  });

  it("a file's band on a wide island stops at 80 interface px", () => {
    const wide: DropGeometry = {
      panes: [{ rect: new DOMRect(0, 0, 2000, 800), tabId: "w" }],
      bars: [],
    };
    expect(dropTargetAt(75, 400, wide, "file")?.zone).toBe("left");
    expect(dropTargetAt(85, 400, wide, "file")?.zone).toBe("center");
    expect(dropTargetAt(2000 - 75, 400, wide, "file")?.zone).toBe("right");
    expect(dropTargetAt(85, 400, wide)?.zone).toBe("left");
  });

  it("whole islands go to the half they are over", () => {
    expect(dropTargetAt(400 + 150, 300, geometry, "island")?.zone).toBe("left");
    expect(dropTargetAt(400 + 250, 300, geometry, "island")?.zone).toBe(
      "right",
    );
  });

  it("on a phone everything dropped joins the one island, and no split fits", () => {
    phone.on = true;
    try {
      expect(at(400 + 10, 300)).toBe("center");
      expect(at(400 + 200, 595)).toBe("center");
      const split = {
        kind: "split" as const,
        direction: "row" as const,
        children: [
          { kind: "pane" as const, id: "p", tabs: ["a"], front: "a" },
          { kind: "pane" as const, id: "q", tabs: ["b"], front: "b" },
        ],
        sizes: [0.5, 0.5],
      };
      expect(layoutFits(split)).toBe(false);
      expect(layoutFits(split.children[0])).toBe(true);
    } finally {
      phone.on = false;
    }
  });
});

describe("a split into too little room", () => {
  const split = {
    kind: "split" as const,
    direction: "row" as const,
    children: [
      { kind: "pane" as const, id: "p", tabs: ["a"], front: "a" },
      { kind: "pane" as const, id: "q", tabs: ["b"], front: "b" },
    ],
    sizes: [0.5, 0.5],
  };

  it("is made when folding the panels and putting the sidebar aside makes room", () => {
    try {
      // 300 short: the AI's island gives 200, the sidebar 100.
      setLayoutFits(() => ({ short: 300, panels: 200 }));
      setSidebarRoom(100);
      expect(layoutFits(split)).toBe(false);
      expect(shortGivingWay(split, new Set())).toBe(0);
      // Without the sidebar, 100 short: said, not made.
      setSidebarRoom(0);
      expect(shortGivingWay(split, new Set())).toBe(100);
      // Said as too narrow, or too short when height is what it lacks.
      expect(refusal(split, new Set()).noRoom).toBe("narrow");
      setLayoutFits(() => ({ short: 300, panels: 200, low: true }));
      expect(refusal(split, new Set()).noRoom).toBe("low");
      setLayoutFits(() => ({ short: 300, panels: 200 }));
      // The panels go first, then the sidebar.
      askGiveWay(new Set());
      expect(givingWayNow()).toBe("panels");
      panelsGaveWay(false);
      expect(givingWayNow()).toBe("sidebar");
      sidebarGaveWay();
      expect(givingWayNow()).toBe(null);
    } finally {
      setLayoutFits(() => ({ short: 0, panels: 0 }));
      setSidebarRoom(0);
    }
  });
});

describe("dropGeometry", () => {
  const sheet = (x: number) => ({ x, y: 40, w: 300, h: 500 });
  const island = (paneId: string, x: number) => ({
    key: paneId,
    paneId,
    row: null,
    sheet: sheet(x),
    whole: sheet(x),
  });
  const root = {
    kind: "split" as const,
    id: "s",
    direction: "row" as const,
    sizes: [1, 1],
    children: [
      { kind: "pane" as const, id: "p1", tabs: ["a"], front: "a" },
      { kind: "pane" as const, id: "p2", tabs: ["b"], front: "b" },
    ],
  };

  it("for a layout, its islands as the area places them now, not the ones a preview draws", () => {
    // Drawn: a preview of three islands, from before the sidebar closed.
    setFrameLayout({
      islands: [island("p1", 300), island("new", 600), island("p2", 900)],
      origin: { x: 300, y: 0 },
      need: 0,
    });
    // The area now: the layout's two islands, moved left.
    setLayoutPlacer(() => [island("p1", 0), island("p2", 300)]);
    const placed = dropGeometry(root as never);
    expect(placed.panes.map((p) => [p.rect.x, p.tabId])).toEqual([
      [0, "a"],
      [300, "b"],
    ]);
    // Without a layout, what is drawn.
    expect(dropGeometry().panes.map((p) => p.rect.x)).toEqual([300, 600, 900]);
  });
});
