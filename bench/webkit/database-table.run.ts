import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { openApp, settled } from "./app";
import { pause, type WebKitHost } from "./host";
import { permissions, pluginsScript, servePlugins } from "./plugins";
import { record } from "./report";

// The Database plugin's table in a note, in the macOS app's own WebKit,
// scrolled sideways and pinched with the trackpad's own events: its bar
// never moves, is never cut and never scrolls the page; what the block
// asks of the window doesn't follow the window; and a pinch tells the
// block no zoom until it lands, which lays it out once. Needs the
// plugins checkout (TEXTUS_PLUGINS_DIR). DB_SHOTS=<dir> also saves
// pictures of each state.
//   npx playwright test -c playwright.bench.config.ts --project=webkit-host database-table

const PLUGIN = "catvinci.database";
const SHOTS = process.env.DB_SHOTS ? resolve(process.env.DB_SHOTS) : null;
const COLUMNS = [
  "start_day",
  "end_day",
  "focus_field",
  "status",
  "owner",
  "priority",
  "estimate",
  "done",
  "place",
  "notes",
  "rate",
];

function folder(rows: number, columns: number, extra: Record<string, string>) {
  const files: Record<string, string> = {};
  for (let i = 0; i < rows; i++) {
    const week = 49 - i;
    const props = [
      `start_day: 2026-${String(1 + (i % 12)).padStart(2, "0")}-01`,
      `end_day: 2026-${String(1 + (i % 12)).padStart(2, "0")}-07`,
      `focus_field: [${["Personal", "Research", "Work"][i % 3]}]`,
      `status: ${["Todo", "Doing", "Done"][i % 3]}`,
      `owner: ${["Ann", "Bo", "Cy"][i % 3]}`,
      `priority: P${1 + (i % 3)}`,
      `estimate: ${i % 8}`,
      `done: ${i % 2 === 0}`,
      `place: Room ${i}`,
      `notes: a note`,
      `rate: ${1 + (i % 5)}`,
    ];
    files[`/work/db/Week${week}.md`] = `---\n${props.join("\n")}\n---\n`;
  }
  const order = ["file.name", ...COLUMNS.slice(0, columns - 1)];
  const base = `filters:\n  and:\n    - file.inFolder("db")\nviews:\n  - type: table\n    name: Table\n    order: [${order.join(", ")}]\n    sort:\n      - property: end_day\n        direction: DESC\n  - type: calendar\n    name: Calendar\n`;
  files["/work/Plan.md"] =
    `# 2026 Calendar\n\nA paragraph before the base, as wide as the text goes.\n\n\`\`\`base\n${base}\`\`\`\n\nText after the block.\n`;
  files["/work/all.base"] = base;
  return { ...files, ...extra };
}

interface Open {
  rows?: number;
  columns: number;
  width?: number;
  height?: number;
  dark?: boolean;
  path?: string;
}

async function openBase(o: Open) {
  servePlugins([PLUGIN]);
  const host = await openApp({
    width: o.width ?? 1200,
    height: o.height ?? 860,
    settings: o.dark ? { theme: "dark" } : {},
    scripts: [
      pluginsScript(
        { [PLUGIN]: permissions(PLUGIN) },
        folder(o.rows ?? 49, o.columns, {}),
      ),
    ],
  });
  await host.evaluate(async (path) => {
    const end = Date.now() + 30_000;
    while (!window.__devListening("menu-open-recent")) {
      if (Date.now() > end) throw new Error("never listened");
      await new Promise((r) => setTimeout(r, 50));
    }
    window.__devEmitTauriEvent("menu-open-recent", path);
  }, o.path ?? "/work/Plan.md");
  const frame = await databaseFrame(host);
  await settled(host);
  await pause(500);
  return { host, frame };
}

/** The base's frame, once its table is drawn. */
async function databaseFrame(host: WebKitHost): Promise<string> {
  const end = Date.now() + 60_000;
  while (Date.now() < end) {
    for (const id of (await host.frames()).reverse()) {
      const drawn = await host
        .evaluateIn(id, () => !!document.querySelector(".tx-table tbody tr"))
        .catch(() => false);
      if (drawn) return id;
    }
    await pause(200);
  }
  throw new Error("the base's table never showed");
}

/** In the frame: the bar's items shown, each one's box in the frame's
 *  viewport (its own px), and whether the page scrolls sideways. */
function barState() {
  const bar = document.getElementById("bar")!;
  const root = document.documentElement;
  const items = Array.from(
    bar.querySelectorAll<HTMLElement>(
      "#views > *, #view-pick, #count, #filter, #sort, #add, #add .label",
    ),
  )
    .filter((n) => n.getClientRects().length > 0)
    .map((n) => {
      const r = n.getBoundingClientRect();
      return {
        key: n.id || n.className || n.textContent || "",
        left: Math.round(r.left),
        right: Math.round(r.right),
        top: Math.round(r.top),
      };
    });
  return {
    items,
    viewport: root.clientWidth,
    pageScrollWidth: root.scrollWidth,
    zoom: root.style.zoom || "1",
  };
}

/** In the window: where the block is and what it asked for. */
function blockState() {
  const block = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .plugin-code-block',
  )!;
  const frame = block.querySelector("iframe")!.getBoundingClientRect();
  return {
    want: block.style.getPropertyValue("--frame-want"),
    width: Math.round(block.getBoundingClientRect().width),
    frame: {
      left: frame.left,
      top: frame.top,
      width: frame.width,
      height: frame.height,
    },
  };
}

async function shot(host: WebKitHost, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await pause(150);
  await host.snapshot(join(SHOTS, `${name}.png`));
}

/** Native sideways trackpad scroll over the table's rows, `dx` a step,
 *  until it moves no more; the bar read after each step. */
async function scrollAcross(host: WebKitHost, frame: string, dx: number) {
  const box = (await host.evaluate(blockState)).frame;
  const at = { x: box.left + box.width / 2, y: box.top + box.height * 0.6 };
  const states = [await host.evaluateIn(frame, barState)];
  await host.wheel({ ...at, dx: 0, dy: 0, phase: "began" });
  for (let i = 0; i < 60; i++) {
    await host.wheel({ ...at, dx, dy: 0, phase: "changed" });
    await pause(16);
    states.push(await host.evaluateIn(frame, barState));
  }
  await host.wheel({ ...at, dx: 0, dy: 0, phase: "ended" });
  await pause(200);
  states.push(await host.evaluateIn(frame, barState));
  return states;
}

test("a wide table scrolled sideways leaves its bar where it is, whole, and the page unscrolled", async () => {
  const { host, frame } = await openBase({ columns: 11, width: 1000 });
  try {
    await shot(host, "wide-start");
    const states = await scrollAcross(host, frame, 40);
    await shot(host, "wide-scrolled");
    const first = states[0]!;
    const moved = states.filter(
      (s) => JSON.stringify(s.items) !== JSON.stringify(first.items),
    );
    const cut = states.flatMap((s) =>
      s.items.filter((i) => i.left < 0 || i.right > s.viewport + 1),
    );
    const pageScrolls = states.filter(
      (s) => s.pageScrollWidth > s.viewport + 1,
    );
    record("database table sideways", {
      steps: states.length,
      moved: moved.length,
      cut: cut.length,
      pageScrolls: pageScrolls.length,
      first,
      last: states[states.length - 1],
    });
    expect(moved, "the bar moved").toEqual([]);
    expect(cut, "a bar item was cut by the frame").toEqual([]);
    expect(pageScrolls.length, "the page itself scrolled sideways").toBe(0);
  } finally {
    await host.close();
  }
});

test("the page never scrolls sideways at any width or zoom", async () => {
  const { host, frame } = await openBase({ columns: 6, width: 1200 });
  try {
    const seen: object[] = [];
    for (const width of [1200, 900, 700, 520]) {
      await host.resize(width, 860);
      for (const step of [
        "menu-zoom-reset",
        "menu-zoom-in",
        "menu-zoom-in",
        "menu-zoom-out",
        "menu-zoom-out",
        "menu-zoom-out",
      ]) {
        await host.evaluate((s) => window.__devEmitTauriEvent(s), step);
        await settled(host);
        await pause(300);
        const s = await host.evaluateIn(frame, barState);
        seen.push({ width, step, ...s });
        expect(
          s.pageScrollWidth,
          JSON.stringify({ width, step, ...s }),
        ).toBeLessThanOrEqual(s.viewport + 1);
      }
    }
    record("database table page width", { seen: seen.length });
  } finally {
    await host.close();
  }
});

/** In the window: counts, from now, each change of what the block asked
 *  for and each change of its frame's size. */
function countBlock() {
  const block = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .plugin-code-block',
  )!;
  const iframe = block.querySelector("iframe")!;
  const counts = { wants: [] as string[], sizes: [] as string[] };
  let want = block.style.getPropertyValue("--frame-want");
  let size = "";
  new MutationObserver(() => {
    const now = block.style.getPropertyValue("--frame-want");
    if (now !== want) counts.wants.push((want = now));
  }).observe(block, { attributes: true, attributeFilter: ["style"] });
  new ResizeObserver(() => {
    const r = iframe.getBoundingClientRect();
    const now = `${Math.round(r.width)}x${Math.round(r.height)}`;
    if (now !== size) counts.sizes.push((size = now));
  }).observe(iframe);
  (window as unknown as { __blockCounts: typeof counts }).__blockCounts =
    counts;
}

/** In the frame: each frame's bar from now, as a string, kept while it
 *  changes. */
function watchBar() {
  const w = window as unknown as { __bars: string[]; __barTick: number };
  cancelAnimationFrame(w.__barTick);
  w.__bars = [];
  const read = () => {
    const bar = document.getElementById("bar")!;
    const shown = Array.from(
      bar.querySelectorAll<HTMLElement>(
        "#views, #view-pick, #count, #filter, #sort, #add .label",
      ),
    )
      .filter((n) => n.getClientRects().length > 0)
      .map((n) => n.id || n.className)
      .join(",");
    const root = document.documentElement;
    const line = `${shown}|${root.clientWidth}|${root.style.zoom || "1"}`;
    const last = w.__bars[w.__bars.length - 1];
    if (!last || !last.startsWith(line + "@"))
      w.__bars.push(`${line}@${Math.round(performance.now())}`);
    w.__barTick = requestAnimationFrame(read);
  };
  read();
}

/** The runs of the same bar items `bars` (watchBar's) went through. */
function itemRuns(bars: string[]): string[] {
  const items = bars.map((b) => b.split("|")[0]!);
  return items.filter((x, i) => i === 0 || x !== items[i - 1]);
}

/** How many of them. */
function itemSets(bars: string[]): number {
  return itemRuns(bars).length;
}

/** What a block asked for after a zoom: nothing new, or its table's
 *  width again as the engine lays it out at the new zoom - a pixel or two
 *  either way, as it snaps the columns to the screen's pixels. */
function steady(wants: string[]): boolean {
  return (
    wants.length <= 1 &&
    wants.every((w) => Math.abs(parseFloat(w) - WIDTH) <= 2)
  );
}
let WIDTH = 0;

async function pinchAt(
  host: WebKitHost,
  at: { x: number; y: number },
  to: number,
  steps: number,
  each: (i: number) => Promise<void>,
) {
  const step = Math.pow(to, 1 / steps);
  await host.pinch({ ...at, magnification: 0, phase: "began" });
  let scale = 1;
  for (let i = 0; i < steps; i++) {
    const next = scale * step;
    await host.pinch({ ...at, magnification: next - scale, phase: "changed" });
    scale = next;
    await pause(16);
    await each(i);
  }
  await host.pinch({ ...at, magnification: 0, phase: "ended" });
}

const counted = (host: WebKitHost) =>
  host.evaluate(
    () =>
      (
        window as unknown as {
          __blockCounts: { wants: string[]; sizes: string[] };
        }
      ).__blockCounts,
  );
const bars = (host: WebKitHost, frame: string) =>
  host.evaluateIn(
    frame,
    () => (window as unknown as { __bars: string[] }).__bars,
  );

// Over the block's top left and its middle, and over the text above it;
// in and out. A pinch begun over the page used to lose its end once the
// page slid out from under the fingers, and stayed drawn as a picture.
const PINCHES: [where: string, dx: number, dy: number, to: number][] = [
  ["block-top", 60, 40, 1.6],
  ["block-middle", 0.5, 0.5, 0.6],
  ["block-right", 0.9, 0.3, 0.6],
  ["text", 60, -40, 1.6],
];

for (const [where, dx, dy, to] of PINCHES)
  test(`a pinch over the ${where} (to ${to}) tells the block no zoom until it lands, then lays it out once`, async () => {
    const { host, frame } = await openBase({ columns: 4, width: 1200 });
    try {
      await shot(host, `pinch-${where}-before`);
      const box = (await host.evaluate(blockState)).frame;
      const at = {
        x: box.left + (dx < 1 ? box.width * dx : dx),
        y: box.top + (dy < 1 && dy > 0 ? box.height * dy : dy),
      };
      WIDTH = parseFloat((await host.evaluate(blockState)).want);
      await host.evaluate(countBlock);
      await host.evaluateIn(frame, watchBar);
      await pinchAt(host, at, to, 30, async (i) => {
        if (i === 15) await shot(host, `pinch-${where}-mid`);
      });
      const during = {
        block: await counted(host),
        bars: await bars(host, frame),
      };
      await pause(800);
      await settled(host);
      const live = () =>
        host.evaluate(() => !!document.querySelector("[data-live-pinch]"));
      // Fingers that slid off the page as it shrank: the engine drops the
      // pinch's end, and the Mac's own word of the fingers lifting lands
      // it (trackpad.rs; the runner's events never pass AppKit's monitor,
      // so the word is given here).
      const lost = await live();
      if (lost) {
        await host.evaluate(() =>
          window.__devEmitTauriEvent("trackpad-pinch", false),
        );
        await pause(800);
        await settled(host);
      }
      await shot(host, `pinch-${where}-landed`);
      const landed = !(await live());
      const after = {
        block: await counted(host),
        bars: await bars(host, frame),
      };
      record("database table pinch", {
        where,
        to,
        lost,
        landed,
        during,
        after,
      });
      expect(landed, "the pinch never landed").toBe(true);
      // Mid-pinch the block is drawn scaled, its page not told the zoom:
      // only its width follows the page's room, and what it asks stays.
      const zooms = new Set(
        during.bars.map((b) => b.split("|")[2]!.split("@")[0]),
      );
      expect([...zooms], "the page was told a zoom mid-pinch").toHaveLength(1);
      expect(during.block.wants, "asked another width mid-pinch").toEqual([]);
      // Landed: what it asks for is its table's, at any zoom.
      expect(steady(after.block.wants), after.block.wants.join(", ")).toBe(
        true,
      );
      // The bar gives way a step at a time as the block narrows with the
      // pinch, and never comes back to a step it left. The landing may
      // move it one more: the block's border is a whole pixel laid out
      // and not while it is drawn grown, so the page lands a pixel or
      // two wider than its last frame.
      const runs = itemRuns(after.bars);
      const pinched = runs.slice(0, -1);
      expect(new Set(pinched).size, runs.join(" > ")).toBe(pinched.length);
    } finally {
      await host.close();
    }
  });

/** In the window: where the block's frame and the paragraph after it
 *  are drawn, each frame from now. */
function watchPlaces() {
  const w = window as unknown as { __places: number[][] };
  w.__places = [];
  const tab = document.querySelector('[data-active-tab="true"]')!;
  const block = tab.querySelector(".plugin-code-block")!;
  const tick = () => {
    const frame = block.querySelector("iframe")!.getBoundingClientRect();
    const after = block.nextElementSibling!.getBoundingClientRect();
    w.__places.push([frame.top, after.top, frame.width, frame.height]);
    requestAnimationFrame(tick);
  };
  tick();
}

/** The most the block's top, what is below it and its width (`places`,
 *  watchPlaces') moved from one frame to the next, over frames `from` to
 *  `to`. Not its frame's height: mid-pinch that is its picture's, cut. */
function moved(places: number[][], from: number, to: number): number[] {
  const most = [0, 0, 0];
  for (let i = Math.max(1, from); i < Math.min(to, places.length); i++)
    for (let c = 0; c < 3; c++)
      most[c] = Math.max(
        most[c]!,
        Math.abs(places[i]![c]! - places[i - 1]![c]!),
      );
  return most;
}

// A pinch drew a block as a picture of it, grown: one whose page stops
// at the block's height limit, or at the page's right edge, landed in a
// smaller box than its picture, and all below it jumped back. And the
// point held under the fingers was read off the picture's box, scaled
// twice: the block slid from under them as it grew, and back as it
// landed. A heading's margin came out the text's as the pinch began and
// its own again as it landed, moving the page both times.
for (const [where, dy] of [
  ["block", 0.3],
  ["text above", -0.1],
] as const)
  test(`a pinch over the ${where} moves nothing as it begins or lands`, async () => {
    const { host } = await openBase({ columns: 6, rows: 30, width: 1200 });
    try {
      const box = (await host.evaluate(blockState)).frame;
      const at = {
        x: box.left + box.width * 0.4,
        y: box.top + box.height * dy,
      };
      await host.evaluate(watchPlaces);
      await pause(100);
      const places = () =>
        host.evaluate(
          () => (window as unknown as { __places: number[][] }).__places,
        );
      const before = (await places()).length;
      await host.pinch({ ...at, magnification: 0, phase: "began" });
      await pause(200);
      const begun = (await places()).length;
      const step = Math.pow(1.6, 1 / 30);
      for (let scale = 1, i = 0; i < 30; i++, scale *= step) {
        await host.pinch({
          ...at,
          magnification: scale * step - scale,
          phase: "changed",
        });
        await pause(16);
      }
      // Its last step drawn before the fingers lift.
      await pause(200);
      const ended = (await places()).length;
      await host.pinch({ ...at, magnification: 0, phase: "ended" });
      await pause(800);
      await settled(host);
      const all = await places();
      const start = moved(all, before, begun);
      const landing = moved(all, ended - 1, all.length);
      const last = all[all.length - 1]!;
      record("database table pinch places", { where, start, landing, last });
      // The page ran to the block's limit: or nothing here was tested.
      expect(last[3], "the block isn't at its height limit").toBe(
        Math.round(860 * 0.7),
      );
      expect(Math.max(...start), `as it began: ${start}`).toBeLessThan(1);
      // The bar may wrap anew in the landed frame: a line of it, no more.
      expect(landing[0], "the block moved as it landed").toBeLessThan(2);
      expect(landing[1], "what is below moved as it landed").toBeLessThan(4);
      // As wide as the page's room all along, its table laid out in it.
      expect(landing[2], "the block's width as it landed").toBeLessThan(2);
    } finally {
      await host.close();
    }
  });

test("a zoom step on a block at its height limit never draws it another height", async () => {
  const { host } = await openBase({ columns: 6, rows: 30, width: 1200 });
  try {
    // Far enough in that its rows run past the limit at every step.
    for (let i = 0; i < 3; i++) {
      await host.evaluate(() => window.__devEmitTauriEvent("menu-zoom-in"));
      await pause(700);
    }
    await settled(host);
    await host.evaluate(watchPlaces);
    for (const step of ["menu-zoom-in", "menu-zoom-in", "menu-zoom-out"]) {
      await host.evaluate((s) => window.__devEmitTauriEvent(s), step);
      await pause(600);
    }
    const all = await host.evaluate(
      () => (window as unknown as { __places: number[][] }).__places,
    );
    const heights = [...new Set(all.map((p) => Math.round(p[3]!)))];
    record("database table capped zoom steps", { heights });
    expect(heights, heights.join(", ")).toEqual([Math.round(860 * 0.7)]);
    // Out again, to where its rows no longer fill the limit: the page
    // says how tall it is with no limit, so each step draws the block
    // one height, the one it keeps - none for a frame between.
    const from = all.length;
    const steps = 5;
    for (let i = 0; i < steps; i++) {
      await host.evaluate(() => window.__devEmitTauriEvent("menu-zoom-out"));
      await pause(600);
    }
    const out = (
      await host.evaluate(
        () => (window as unknown as { __places: number[][] }).__places,
      )
    )
      .slice(from)
      .map((p) => Math.round(p[3]!));
    const seen = out.filter((h, i) => i === 0 || h !== out[i - 1]);
    record("database table zoom out of the limit", { seen });
    expect(seen[seen.length - 1], "never left the limit").toBeLessThan(
      Math.round(860 * 0.7),
    );
    expect(seen.length, seen.join(", ")).toBeLessThanOrEqual(steps + 1);
  } finally {
    await host.close();
  }
});

// WebKit stops telling the page of a pinch once the block it began over
// has slid from under the fingers: the Mac's own steps and end (trackpad.rs,
// given here as the app gives them) carry it on and land it.
test("a pinch goes on and lands by the Mac's own steps when WebKit's stop", async () => {
  const { host } = await openBase({ columns: 4, width: 1200 });
  try {
    const box = (await host.evaluate(blockState)).frame;
    const at = { x: box.left + 60, y: box.top - 40 };
    const zoom = () =>
      host.evaluate(() =>
        parseFloat(
          getComputedStyle(
            document.querySelector('[data-active-tab="true"]')!,
          ).getPropertyValue("--content-zoom") || "1",
        ),
      );
    await host.evaluate(() =>
      window.__devEmitTauriEvent("trackpad-pinch", true),
    );
    await host.pinch({ ...at, magnification: 0, phase: "began" });
    await host.pinch({ ...at, magnification: 0.02, phase: "changed" });
    await pause(50);
    for (let i = 0; i < 10; i++) {
      await host.evaluate(() =>
        window.__devEmitTauriEvent("trackpad-magnify", 0.03),
      );
      await pause(16);
    }
    await pause(100);
    const pinched = await zoom();
    await host.evaluate(() =>
      window.__devEmitTauriEvent("trackpad-pinch", false),
    );
    await pause(600);
    await settled(host);
    const live = await host.evaluate(
      () => !!document.querySelector("[data-live-pinch]"),
    );
    record("database table pinch by the Mac", {
      pinched,
      landed: await zoom(),
    });
    expect(pinched).toBeCloseTo(Math.pow(1.03, 10), 2);
    expect(live, "never landed").toBe(false);
  } finally {
    await host.close();
  }
});

test("a zoom step lays the block out once", async () => {
  const { host, frame } = await openBase({ columns: 4, width: 1200 });
  try {
    WIDTH = parseFloat((await host.evaluate(blockState)).want);
    for (const step of [
      "menu-zoom-in",
      "menu-zoom-in",
      "menu-zoom-out",
      "menu-zoom-out",
      "menu-zoom-out",
    ]) {
      await host.evaluate(countBlock);
      await host.evaluateIn(frame, watchBar);
      await host.evaluate((s) => window.__devEmitTauriEvent(s), step);
      await pause(500);
      await settled(host);
      const after = {
        block: await counted(host),
        bars: await bars(host, frame),
      };
      record("database table zoom step", { step, after });
      expect(steady(after.block.wants), after.block.wants.join(", ")).toBe(
        true,
      );
      expect(itemSets(after.bars), after.bars.join("\n")).toBeLessThanOrEqual(
        2,
      );
    }
    await shot(host, "zoom-steps");
  } finally {
    await host.close();
  }
});

test("what the block asks for doesn't follow the window's width", async () => {
  const { host } = await openBase({ columns: 4, width: 1200 });
  try {
    const wants: string[] = [];
    for (const width of [1200, 1000, 760, 640, 1100, 1200]) {
      await host.resize(width, 860);
      await settled(host);
      await pause(300);
      wants.push((await host.evaluate(blockState)).want);
    }
    record("database table width asked", { wants });
    expect(new Set(wants).size, wants.join(", ")).toBe(1);
  } finally {
    await host.close();
  }
});
