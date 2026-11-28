import { writeFileSync, mkdirSync } from "node:fs";
import { devices, test } from "@playwright/test";
import { preview, type PreviewServer } from "vite";
import { SPLIT_GESTURES, openSplitApp } from "./split-gestures";

/**
 * A CPU profile of each split gesture (Chromium): self time by function and
 * the source module it lies in, to say where a gesture's script time goes.
 * `BENCH_GESTURES=a,b`; writes `<gesture>.profile.json` (top functions) and
 * the raw `.cpuprofile` into BENCH_OUT. Not CI.
 */

const DIST = process.env.BENCH_DIST ?? "node_modules/.cache/engine-bench-dist";
const OUT = process.env.BENCH_OUT ?? "test-results/split-profile";
const PORT = Number(process.env.BENCH_PORT ?? 1469);
const ONLY = process.env.BENCH_GESTURES?.split(",");
const SLOW = Number(process.env.BENCH_CPU ?? 1);

test.use({
  ...devices["Desktop Chrome"],
  browserName: "chromium",
  viewport: { width: 1440, height: 900 },
  baseURL: `http://localhost:${PORT}`,
  launchOptions: { args: ["--js-flags=--max-old-space-size=1024"] },
});

let server: PreviewServer | null = null;
test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  server = await preview({
    configFile: false,
    logLevel: "warn",
    build: { outDir: DIST },
    preview: { port: PORT, strictPort: true },
  });
});
test.afterAll(async () => {
  await server?.close();
});

interface ProfileNode {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number };
  hitCount: number;
  children?: number[];
}

for (const gesture of SPLIT_GESTURES) {
  if (ONLY && !ONLY.includes(gesture.name)) continue;
  test(gesture.name, async ({ page }) => {
    test.setTimeout(600_000);
    await openSplitApp(page);
    await gesture.setup(page);
    await gesture.play(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOW });
    await cdp.send("Profiler.enable");
    await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
    await cdp.send("Profiler.start");
    await gesture.play(page);
    const { profile } = (await cdp.send("Profiler.stop")) as {
      profile: {
        nodes: ProfileNode[];
        startTime: number;
        endTime: number;
        samples: number[];
        timeDeltas: number[];
      };
    };
    writeFileSync(`${OUT}/${gesture.name}.cpuprofile`, JSON.stringify(profile));
    // Self time per sample, then summed by function and by module.
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const self = new Map<number, number>();
    profile.samples.forEach((id, i) =>
      self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)),
    );
    const fn: Record<string, number> = {};
    for (const [id, us] of self) {
      const { functionName, url, lineNumber } = byId.get(id)!.callFrame;
      const key = `${functionName || "(anon)"} ${url.replace(/^.*\/assets\//, "")}:${lineNumber + 1}`;
      fn[key] = (fn[key] ?? 0) + us / 1000;
    }
    // Inclusive time per function, for the callers that own the cost.
    const parent = new Map<number, number>();
    for (const n of profile.nodes)
      for (const c of n.children ?? []) parent.set(c, n.id);
    const total: Record<string, number> = {};
    for (const [id, us] of self) {
      const seen = new Set<string>();
      for (
        let at: number | undefined = id;
        at !== undefined;
        at = parent.get(at)
      ) {
        const { functionName, url, lineNumber } = byId.get(at)!.callFrame;
        if (!url) continue;
        const key = `${functionName || "(anon)"} ${url.replace(/^.*\/assets\//, "")}:${lineNumber + 1}`;
        if (seen.has(key)) continue;
        seen.add(key);
        total[key] = (total[key] ?? 0) + us / 1000;
      }
    }
    const top = (m: Record<string, number>, n: number) =>
      Object.entries(m)
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([k, v]) => `${v.toFixed(1)}ms ${k}`);
    const result = { self: top(fn, 40), total: top(total, 60) };
    writeFileSync(
      `${OUT}/${gesture.name}.profile.json`,
      JSON.stringify(result, null, 2),
    );
    console.log(
      `\n${gesture.name}\nSELF\n${result.self.join("\n")}\nTOTAL\n${result.total.join("\n")}`,
    );
  });
}
