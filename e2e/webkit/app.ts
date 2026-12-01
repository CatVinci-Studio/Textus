import { pause, WebKitHost, type OpenOptions } from "./host";

// The app in the real-WebKit runner: opened as the e2e flows open it
// (onboarding done, the dev shim answering the backend), a document opened
// by a drop, and waits on the page's own state rather than on time.

/** Settings stored before the app starts, as e2e/helpers.ts `openApp`. */
function settingsScript(settings: Record<string, unknown> = {}) {
  const all = {
    language: "en",
    languageChosen: true,
    onboardingShown: true,
    ...settings,
  };
  return `if (window.top === window) localStorage.setItem("catvinci-settings", ${JSON.stringify(JSON.stringify(all))});`;
}

/** Starts the host with the app, and waits for its first editor. */
export async function openApp(
  options: OpenOptions & { settings?: Record<string, unknown> } = {},
) {
  const host = await WebKitHost.open({
    ...options,
    scripts: [settingsScript(options.settings), ...(options.scripts ?? [])],
  });
  await waitFor(
    host,
    () => !!document.querySelector('[data-active-tab="true"] .ProseMirror'),
    "the first editor",
  );
  return host;
}

/** Polls `check` in the page until it is true. */
async function waitFor(
  host: WebKitHost,
  check: () => boolean,
  what: string,
  timeout = 60_000,
) {
  const end = Date.now() + timeout;
  while (!(await host.evaluate(check))) {
    if (Date.now() > end) throw new Error(`waited for ${what}`);
    await pause(100);
  }
}

/** Opens `markdown` at `path` by a drop, as e2e/perf/bench-page.ts, and
 *  waits until its first line shows and the page has come to rest. */
export async function openDocument(
  host: WebKitHost,
  path: string,
  markdown: string,
) {
  await host.evaluate(
    ({ path, markdown }) => {
      const w = window as unknown as Record<string, unknown> & {
        __devEmitTauriEvent: (name: string, payload: unknown) => void;
      };
      w.__devFiles = { ...(w.__devFiles as object), [path]: markdown };
      w.__devEmitTauriEvent("tauri://drag-drop", {
        paths: [path],
        position: { x: 0, y: 0 },
      });
    },
    { path, markdown },
  );
  const first = markdown.split("\n")[0].replace(/^#+ /, "");
  const end = Date.now() + 120_000;
  while (
    !(await host.evaluate(
      (text) =>
        document
          .querySelector('[data-active-tab="true"] .ProseMirror')
          ?.textContent?.includes(text) ?? false,
      first,
    ))
  ) {
    if (Date.now() > end) throw new Error(`${path} never showed`);
    await pause(100);
  }
  await settled(host);
}

/** Resolves once nothing has scrolled or animated for four frames (at
 *  most `ms`), as e2e/helpers.ts `settled`. */
export function settled(host: WebKitHost, ms = 3000) {
  return host.evaluate(
    (ms) =>
      new Promise<void>((resolve) => {
        const positions = () =>
          Array.from(document.querySelectorAll(".editor-scroll"))
            .map((el) => el.scrollTop)
            .join(",");
        const end = performance.now() + ms;
        let last = positions();
        let still = 0;
        const tick = () => {
          const now = positions();
          const moving = document
            .getAnimations()
            .some((a) => a.playState === "running");
          still = now === last && !moving ? still + 1 : 0;
          last = now;
          if (still >= 4 || performance.now() > end) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );
}
