/**
 * The typing benchmark's probe, in the page (installed before the app):
 * for every key, from its event's time stamp to the frame that shows it.
 * Each key is split into the wait before its handler ran, the key's own
 * task (ProseMirror, the plugins, anything synchronous), and the frame
 * after it (animation-frame callbacks, style, layout, paint), approximated
 * as a message posted from an animation frame: it runs once that frame's
 * rendering is done, about a compositor frame before it is on screen.
 * Also counts React commits and the editor's DOM mutations.
 */

export interface KeySample {
  /** event.timeStamp to the frame's end. */
  latency: number;
  /** event.timeStamp to the handler (time the key queued). */
  queue: number;
  /** The key's task, handler to its end. */
  task: number;
  /** Animation frame callback to the end of that frame's rendering. */
  frame: number;
  /** Date.now() at the frame's end: matched against the sender's clock. */
  doneAt: number;
  /** ProseMirror dispatch time in the key's task, and plugins' share. */
  dispatch: number;
  plugins: number;
  type: string;
}

interface TypingProbe {
  samples: KeySample[];
  commits: number;
  mutations: number;
  longTasks: { start: number; duration: number }[];
  /** Chromium's Event Timing: keydown/beforeinput to next paint, ms. */
  eventTiming: number[];
  byPlugin: Record<string, { ms: number; calls: number }>;
  pending: Promise<void>;
  on: boolean;
  /** "keydown", or "beforeinput" for input with no key (an IME commit, a paste). */
  on_: string;
  instrument: () => void;
  reset: () => void;
}

declare global {
  interface Window {
    __typing: TypingProbe;
    __REACT_DEVTOOLS_GLOBAL_HOOK__?: unknown;
  }
}

export function installTypingProbe(withReactHook: boolean) {
  const w = window;
  const probe = {
    samples: [] as KeySample[],
    commits: 0,
    mutations: 0,
    longTasks: [] as { start: number; duration: number }[],
    eventTiming: [] as number[],
    byPlugin: {} as Record<string, { ms: number; calls: number }>,
    pending: Promise.resolve(),
    on: false,
    on_: "keydown",
    // cast: instrument and reset are added below, before anything reads them.
  } as unknown as TypingProbe;
  w.__typing = probe;
  // The React DevTools hook's commit callback, nothing else.
  if (withReactHook && !w.__REACT_DEVTOOLS_GLOBAL_HOOK__)
    w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      renderers: new Map(),
      inject: () => 1,
      onCommitFiberRoot: () => {
        if (probe.on) probe.commits++;
      },
      onCommitFiberUnmount: () => {},
      onPostCommitFiberRoot: () => {},
      checkDCE: () => {},
    };
  try {
    new PerformanceObserver((list) => {
      if (!probe.on) return;
      for (const e of list.getEntries())
        probe.longTasks.push({ start: e.startTime, duration: e.duration });
    }).observe({ type: "longtask", buffered: false });
  } catch {
    // Not Chromium.
  }
  try {
    new PerformanceObserver((list) => {
      if (!probe.on) return;
      for (const e of list.getEntries())
        if (e.name === "keydown" || e.name === "beforeinput")
          probe.eventTiming.push(e.duration);
    }).observe({
      type: "event",
      durationThreshold: 16,
    } as PerformanceObserverInit);
  } catch {
    // No Event Timing (WebKit).
  }
  let dispatchMs = 0;
  let pluginMs = 0;
  const measure = (event: Event) => {
    if (!probe.on) return;
    const start = performance.now();
    const stamp = event.timeStamp;
    dispatchMs = 0;
    pluginMs = 0;
    let taskEnd = start;
    const after = new MessageChannel();
    after.port1.onmessage = () => {
      taskEnd = performance.now();
    };
    after.port2.postMessage(null);
    const d0 = { d: 0, p: 0 };
    queueMicrotask(() => {
      d0.d = dispatchMs;
      d0.p = pluginMs;
    });
    probe.pending = new Promise((resolve) =>
      requestAnimationFrame(() => {
        const rafAt = performance.now();
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          const end = performance.now();
          probe.samples.push({
            latency: end - stamp,
            queue: Math.max(0, start - stamp),
            task: Math.max(0, taskEnd - start),
            frame: end - rafAt,
            doneAt: Date.now(),
            dispatch: Math.max(d0.d, dispatchMs),
            plugins: Math.max(d0.p, pluginMs),
            type: event.type,
          });
          resolve();
        };
        channel.port2.postMessage(null);
      }),
    );
  };
  window.addEventListener(
    "keydown",
    (e) => {
      const modifier = ["Shift", "Meta", "Control", "Alt"].includes(e.key);
      if (probe.on_ === "keydown" && !modifier) measure(e);
    },
    true,
  );
  window.addEventListener(
    "beforeinput",
    (e) => {
      if (probe.on_ === "beforeinput") measure(e);
    },
    true,
  );
  let observed: Element | null = null;
  const mutations = new MutationObserver((records) => {
    if (probe.on) probe.mutations += records.length;
  });
  probe.reset = () => {
    probe.samples.length = 0;
    probe.longTasks.length = 0;
    probe.eventTiming.length = 0;
    probe.commits = 0;
    probe.mutations = 0;
    for (const k of Object.keys(probe.byPlugin)) delete probe.byPlugin[k];
    const editor = document.querySelector(
      '[data-active-tab="true"] .ProseMirror, [data-active-tab="true"] .cm-content',
    );
    if (editor !== observed) {
      mutations.disconnect();
      if (editor)
        mutations.observe(editor, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
      observed = editor;
    }
  };
  /** Times every plugin's state apply, decorations, appendTransaction and
   *  view update in the active ProseMirror view, and each dispatch. */
  probe.instrument = () => {
    type View = {
      state: {
        plugins: {
          key: string;
          spec: Record<string, unknown>;
          props: Record<string, unknown>;
        }[];
        config: {
          fields: { name: string; apply: (...a: unknown[]) => unknown }[];
        };
      };
      directPlugins: { key: string; spec: Record<string, unknown> }[];
      pluginViews: { update?: (...a: unknown[]) => unknown }[];
      dispatch: (tr: unknown) => void;
      __typingTimed?: boolean;
      updateState: (s: unknown) => void;
    };
    const view = w.__pmView as View | undefined;
    if (!view || view.__typingTimed) return;
    view.__typingTimed = true;
    const add = (name: string, ms: number, own = true) => {
      const s = (probe.byPlugin[name] ??= { ms: 0, calls: 0 });
      s.ms += ms;
      s.calls++;
      if (own) pluginMs += ms;
    };
    const timed = <F extends (...a: unknown[]) => unknown>(
      name: string,
      fn: F,
    ) =>
      function (this: unknown, ...args: unknown[]) {
        const t = performance.now();
        try {
          return fn.apply(this, args);
        } finally {
          if (probe.on) add(name, performance.now() - t);
        }
      };
    for (const field of view.state.config.fields)
      field.apply = timed(`${field.name} apply`, field.apply);
    for (const plugin of view.state.plugins) {
      const deco = plugin.props.decorations as
        ((...a: unknown[]) => unknown) | undefined;
      if (deco) plugin.props.decorations = timed(`${plugin.key} deco`, deco);
      const append = plugin.spec.appendTransaction as
        ((...a: unknown[]) => unknown) | undefined;
      if (append)
        plugin.spec.appendTransaction = timed(`${plugin.key} append`, append);
    }
    const withViews = [...view.directPlugins, ...view.state.plugins].filter(
      (p) => p.spec.view,
    );
    view.pluginViews.forEach((pv, i) => {
      if (pv.update)
        pv.update = timed(`${withViews[i]?.key ?? i} view`, pv.update);
    });
    const update = view.updateState;
    view.updateState = function (s) {
      const t = performance.now();
      update.call(this, s);
      if (probe.on)
        add("(view.updateState, all)", performance.now() - t, false);
    };
    const dispatch = view.dispatch;
    view.dispatch = function (tr) {
      const t = performance.now();
      dispatch.call(this, tr);
      if (probe.on) dispatchMs += performance.now() - t;
    };
  };
}
