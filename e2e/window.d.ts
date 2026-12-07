// What specs put on `window` themselves: values one evaluate call leaves for
// the next (a held range, elements to check are still the same ones,
// positions sampled each frame). What the app puts there is typed in
// src/platform/dev/dev-window.d.ts; a probe module types its own probe beside it
// (perf/probes.ts, bench/*.ts). Not optional: a spec reads one only after
// the call that sets it.
interface Window {
  __held: Range;
  /** How often a plugin page's #textus-theme was rewritten. */
  __rewrites: number;
  /** Ends a pinch a spec began. */
  __pinchEnd: () => void;
  __drawn: Element[];
  __boxes: Map<Element, [number, number]>;
  __moved: number[];
  __xs: number[];
  __widths: number[][];
  __islands: Set<number>;
  __covered: string[];
  /** Whether the covered-rows watch still records. */
  __watch: boolean;
  __copies: string[];
  __read: number;
  __typed: Element;
  __done: Promise<number>;
  __hold: boolean;
  __reject: unknown;
  __unhandled: string[];
  __releaseSave: () => void;
  __reviseGo: boolean;
  __nextLine: () => void;
  __startup: Record<string, number>;
  __speedTiming: { on: boolean; frames: number[]; keys: number[] };
  __memLeaks: string[];
  __memDisk: Map<string, string | null>;
  __typingTimed: boolean;
  __probed: boolean;
  __events: unknown[];
  __setAgain: number;
  __slides: string[];
  __sent: Record<string, number>;
  __benchCM: { EditorView: typeof import("@codemirror/view").EditorView };
  __benchViews: WeakRef<{ isDestroyed?: boolean; state: unknown }>[];
}

// Chromium's heap figures (not standard; absent in WebKit).
interface Performance {
  memory?: { usedJSHeapSize: number };
}
