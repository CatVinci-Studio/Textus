import { pct, r1 } from "./probes";
import type { KeySample } from "./typing-probe";

/** One case's raw run, as the runner collects it. */
export interface CaseRun {
  name: string;
  keys: number;
  samples: KeySample[];
  /** Date.now() each key was sent at, in order (key cases only). */
  sentAt: number[];
  commits: number;
  mutations: number;
  longTasks: number[];
  eventTiming: number[];
  byPlugin: Record<string, { ms: number; calls: number }>;
  /** Chromium's counters over the case. */
  cdp: Record<string, number> | null;
}

const share = (a: number[], over: number) =>
  a.length ? r1((100 * a.filter((x) => x > over).length) / a.length) : 0;

export interface CaseSummary {
  name: string;
  n: number;
  p50: number;
  p95: number;
  max: number;
  over16: number;
  over33: number;
  over100: number;
  /** Sender's clock to the frame (includes the driver's own hop). */
  e2eP50: number | null;
  e2eP95: number | null;
  queueP95: number;
  taskP50: number;
  taskP95: number;
  frameP50: number;
  frameP95: number;
  dispatchP50: number;
  dispatchP95: number;
  pluginsP95: number;
  commitsPerKey: number;
  mutationsPerKey: number;
  longTasks: number;
  longestTask: number;
  eventTimingOver16: number;
  eventTimingMax: number;
  layoutsPerKey: number | null;
  styleMsPerKey: number | null;
  layoutMsPerKey: number | null;
  scriptMsPerKey: number | null;
  topPlugins: Record<string, number>;
}

export function summarise(run: CaseRun): CaseSummary {
  const lat = run.samples.map((s) => s.latency);
  const n = Math.max(1, run.samples.length);
  const e2e =
    run.sentAt.length === run.samples.length && run.sentAt.length
      ? run.samples.map((s, i) => s.doneAt - run.sentAt[i])
      : null;
  const per = (k: string, scale = 1) =>
    run.cdp ? r1(((run.cdp[k] ?? 0) * scale) / n) : null;
  return {
    name: run.name,
    n: run.samples.length,
    p50: r1(pct(lat, 0.5)),
    p95: r1(pct(lat, 0.95)),
    max: r1(Math.max(0, ...lat)),
    over16: share(lat, 16.7),
    over33: share(lat, 33),
    over100: share(lat, 100),
    e2eP50: e2e ? r1(pct(e2e, 0.5)) : null,
    e2eP95: e2e ? r1(pct(e2e, 0.95)) : null,
    queueP95: r1(
      pct(
        run.samples.map((s) => s.queue),
        0.95,
      ),
    ),
    taskP50: r1(
      pct(
        run.samples.map((s) => s.task),
        0.5,
      ),
    ),
    taskP95: r1(
      pct(
        run.samples.map((s) => s.task),
        0.95,
      ),
    ),
    frameP50: r1(
      pct(
        run.samples.map((s) => s.frame),
        0.5,
      ),
    ),
    frameP95: r1(
      pct(
        run.samples.map((s) => s.frame),
        0.95,
      ),
    ),
    dispatchP50: r1(
      pct(
        run.samples.map((s) => s.dispatch),
        0.5,
      ),
    ),
    dispatchP95: r1(
      pct(
        run.samples.map((s) => s.dispatch),
        0.95,
      ),
    ),
    pluginsP95: r1(
      pct(
        run.samples.map((s) => s.plugins),
        0.95,
      ),
    ),
    commitsPerKey: r1(run.commits / n),
    mutationsPerKey: r1(run.mutations / n),
    longTasks: run.longTasks.length,
    longestTask: Math.round(Math.max(0, ...run.longTasks)),
    eventTimingOver16: run.eventTiming.length,
    eventTimingMax: Math.round(Math.max(0, ...run.eventTiming)),
    layoutsPerKey: per("LayoutCount"),
    styleMsPerKey: per("RecalcStyleDuration", 1000),
    layoutMsPerKey: per("LayoutDuration", 1000),
    scriptMsPerKey: per("ScriptDuration", 1000),
    topPlugins: Object.fromEntries(
      Object.entries(run.byPlugin)
        .sort(([, a], [, b]) => b.ms - a.ms)
        .slice(0, 6)
        .map(([k, s]) => [k, Math.round((s.ms / n) * 100) / 100]),
    ),
  };
}

/** A console table: the latency columns the report quotes. */
export function table(rows: CaseSummary[]): string {
  const cols: [string, (r: CaseSummary) => string | number | null][] = [
    ["case", (r) => r.name],
    ["n", (r) => r.n],
    ["p50", (r) => r.p50],
    ["p95", (r) => r.p95],
    ["max", (r) => r.max],
    [">16.7%", (r) => r.over16],
    [">33%", (r) => r.over33],
    [">100%", (r) => r.over100],
    ["e2e95", (r) => r.e2eP95],
    ["task95", (r) => r.taskP95],
    ["frame95", (r) => r.frameP95],
    ["disp95", (r) => r.dispatchP95],
    ["commit/k", (r) => r.commitsPerKey],
    ["mut/k", (r) => r.mutationsPerKey],
    ["lay/k", (r) => r.layoutsPerKey],
    ["styMs/k", (r) => r.styleMsPerKey],
    ["layMs/k", (r) => r.layoutMsPerKey],
    ["long", (r) => r.longTasks],
  ];
  const lines = [cols.map(([h]) => h).join("\t")];
  for (const r of rows)
    lines.push(cols.map(([, f]) => String(f(r) ?? "-")).join("\t"));
  return lines.join("\n");
}
