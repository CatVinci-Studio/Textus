import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { createInterface } from "node:readline";
import { resolve } from "node:path";

// The Node side of the real-WebKit runner: starts the WKWebView host
// (host/main.swift, built on first use), opens the built frontend in it
// and drives it. Its WebKit is the system's, the one the macOS app runs
// in, unlike Playwright's own build (which, for one, reports no
// ResizeObserver entry for a box grown by an ancestor's CSS zoom).

const ROOT = resolve(import.meta.dirname, "../..");

/** Where a frontend built for the runner lands: production, with the dev
 *  Tauri shim (scripts/bench-engine-build.mjs). */
const DIST =
  process.env.BENCH_DIST ??
  resolve(ROOT, "node_modules/.cache/engine-bench-dist");

interface Usage {
  pid: number;
  /** Bytes, as Activity Monitor's Memory column. */
  footprint: number;
  resident: number;
  threads: number;
}

export interface WheelStep {
  x: number;
  y: number;
  dx?: number;
  dy?: number;
  phase?: "began" | "changed" | "ended" | "cancelled" | "mayBegin" | "none";
  momentum?: "begin" | "continue" | "end" | "none";
  ctrl?: boolean;
  meta?: boolean;
}

export interface OpenOptions {
  dist?: string;
  width?: number;
  height?: number;
  /** Run in the page before its own scripts, in this order. */
  scripts?: string[];
  /** A titled window on screen, to watch; off screen otherwise. */
  visible?: boolean;
}

type Pending = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
};

export class WebKitHost {
  private next = 1;
  private pending = new Map<number, Pending>();

  private child: ChildProcess;

  private constructor(child: ChildProcess) {
    this.child = child;
    const lines = createInterface({ input: child.stdout! });
    lines.on("line", (line) => {
      let reply: { id: number; ok: boolean; value?: unknown; error?: string };
      try {
        reply = JSON.parse(line);
      } catch {
        return;
      }
      const waiting = this.pending.get(reply.id);
      if (!waiting) return;
      this.pending.delete(reply.id);
      if (reply.ok) waiting.resolve(reply.value);
      else waiting.reject(new Error(reply.error));
    });
    child.on("exit", (code) => {
      for (const waiting of this.pending.values())
        waiting.reject(new Error(`the WebKit host exited (${code})`));
      this.pending.clear();
    });
  }

  /** Builds the host if its source changed, starts it and opens the app. */
  static async open(options: OpenOptions = {}): Promise<WebKitHost> {
    if (process.platform !== "darwin")
      throw new Error("The real-WebKit runner needs macOS.");
    const bin = execFileSync(
      "sh",
      [resolve(ROOT, "bench/webkit/build-host.sh")],
      {
        encoding: "utf8",
      },
    ).trim();
    const child = spawn(resolve(ROOT, bin), [], {
      stdio: ["pipe", "pipe", process.env.WEBKIT_QUIET ? "ignore" : "inherit"],
    });
    const host = new WebKitHost(child);
    await host.send("open", { ...options, dist: options.dist ?? DIST }, 60_000);
    return host;
  }

  send(cmd: string, args: object = {}, timeout = 120_000): Promise<unknown> {
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${cmd}: no answer in ${timeout} ms`));
      }, timeout);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      this.child.stdin!.write(`${JSON.stringify({ id, cmd, ...args })}\n`);
    });
  }

  /** Runs `fn(arg)` in the page and returns what it resolves to (JSON). */
  evaluate<A, R>(fn: (arg: A) => R | Promise<R>, arg?: A, timeout?: number) {
    const body = `return (${fn.toString()})(${JSON.stringify(arg ?? null)});`;
    return this.send("eval", { body }, timeout) as Promise<Awaited<R>>;
  }

  /** The page's frames (not the page itself), by id, oldest first. */
  frames() {
    return this.send("frames") as Promise<string[]>;
  }

  /** `evaluate` in frame `frame`'s DOM (an id from `frames`), in a world
   *  of the runner's own: the frame's DOM, not its scripts' globals. */
  evaluateIn<A, R>(
    frame: string,
    fn: (arg: A) => R | Promise<R>,
    arg?: A,
    timeout?: number,
  ) {
    const body = `return (${fn.toString()})(${JSON.stringify(arg ?? null)});`;
    return this.send("eval", { body, frame }, timeout) as Promise<Awaited<R>>;
  }

  /** The view as drawn now, as a PNG at `path`. */
  snapshot(path: string) {
    return this.send("snapshot", { path });
  }

  /** One trackpad scroll event at a point in the page. */
  wheel(step: WheelStep) {
    return this.send("wheel", step);
  }

  /** One step of a trackpad pinch at a point in the page: the page sees
   *  gesturestart / gesturechange / gestureend, as from a real trackpad. */
  pinch(step: {
    x: number;
    y: number;
    magnification: number;
    phase: "began" | "changed" | "ended" | "cancelled";
  }) {
    return this.send("pinch", step);
  }

  /** One key pressed and let go: a character, or Enter, Backspace,
   *  Escape or Tab, to whatever the page focused. */
  key(text: string) {
    return this.send("key", { text });
  }

  resize(width: number, height: number) {
    return this.send("resize", { width, height });
  }

  memory() {
    return this.send("memory") as Promise<{ webContent: Usage; host: Usage }>;
  }

  async close() {
    try {
      await this.send("quit", {}, 5000);
    } catch {
      this.child.kill();
    }
  }
}

/** Waits `ms` in Node, between events a real hand spaces out. */
// Tempo: a hand's, the run's input.
export const pause = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));
