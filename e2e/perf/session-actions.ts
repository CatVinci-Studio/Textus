// What a writer does, as page functions that need no driver's keyboard or
// mouse: the menu's events through the dev shim, fields filled as a person
// types, buttons clicked, text inserted where the caret is. The memory and
// speed benchmarks run them through Playwright (`page.evaluate`) and the
// WebKit runner (`host.evaluate`) alike. Each resolves once the app shows
// the result, or rejects after `ms`.

type DevWindow = {
  __devFiles?: Record<string, string>;
  __devEmitTauriEvent: (name: string, payload?: unknown) => void;
};

/** Opens `markdown` at `path` by a drop; resolves once its first line
 *  shows in the tab in front. */
export async function openDoc(args: {
  path: string;
  markdown: string;
  ms?: number;
}) {
  const w = window as unknown as DevWindow;
  w.__devFiles = { ...w.__devFiles, [args.path]: args.markdown };
  w.__devEmitTauriEvent("tauri://drag-drop", {
    paths: [args.path],
    position: { x: 0, y: 0 },
  });
  const first = args.markdown.split("\n")[0].replace(/^#+ /, "").slice(0, 40);
  const end = performance.now() + (args.ms ?? 120_000);
  for (;;) {
    const text = document.querySelector(
      '[data-active-tab="true"] .ProseMirror',
    )?.textContent;
    if (text?.includes(first)) return;
    if (performance.now() > end) throw new Error(`${args.path} never showed`);
    await new Promise((r) => requestAnimationFrame(r));
  }
}

/** Sends a menu item's event, as the native menu does. */
export function menu(name: string) {
  (window as unknown as DevWindow).__devEmitTauriEvent(name);
}

/** Closes the tab in front; resolves once it is gone. The window's last
 *  tab stays (a scenario opens a first document to keep), so it rejects. */
export async function closeTab() {
  const front = () =>
    document.querySelector<HTMLElement>('[data-active-tab="true"]')?.dataset
      .tabId;
  const was = front();
  (window as unknown as DevWindow).__devEmitTauriEvent("menu-close-tab");
  const end = performance.now() + 30_000;
  while (document.querySelector(`[data-tab-id="${was}"]`)) {
    if (performance.now() > end) throw new Error("the tab stayed open");
    await new Promise((r) => requestAnimationFrame(r));
  }
}

/** Replace All of `query` with `replacement` from the find bar, then
 *  `after` as the Edit menu runs them; each step waits for the
 *  highlights to show it done. */
export async function replaceAll(args: {
  query: string;
  replacement: string;
  after?: ("undo" | "redo")[];
}) {
  const w = window as unknown as DevWindow;
  const highlights = () =>
    document.querySelectorAll('[data-active-tab="true"] .find-match').length;
  const until = async (check: () => boolean, what: string) => {
    const end = performance.now() + 600_000;
    while (!check()) {
      if (performance.now() > end) throw new Error(`waited for ${what}`);
      await new Promise((r) => requestAnimationFrame(r));
    }
  };
  w.__devEmitTauriEvent("menu-replace");
  await until(() => !!document.querySelector(".find-replace-bar"), "the bar");
  const fields = () =>
    Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        ".find-replace-bar input[type=text], .find-replace-bar input:not([type]), .find-replace-bar textarea",
      ),
    );
  // As typing does: the field's own setter, then its input event.
  const fill = (
    field: HTMLInputElement | HTMLTextAreaElement,
    text: string,
  ) => {
    const proto = Object.getPrototypeOf(field) as object;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  await until(() => fields().length >= 2, "the replace field");
  fill(fields()[0], "");
  fill(fields()[0], args.query);
  fill(fields()[1], args.replacement);
  await until(() => highlights() > 0, `matches of ${args.query}`);
  const button = Array.from(
    document.querySelectorAll<HTMLElement>(
      ".find-replace-bar .find-replace-text",
    ),
  ).find((el) => el.textContent?.trim() === "Replace All");
  if (!button) throw new Error("no Replace All button");
  button.click();
  await until(() => highlights() === 0, "Replace All");
  for (const step of args.after ?? []) {
    // What Edit › Undo and Redo send once they find the document has the
    // keys (engine/controls/edit-in-focus.ts): a window off screen never
    // has the focus they look for first.
    window.dispatchEvent(
      new CustomEvent("textus:edit-action", { detail: step }),
    );
    await until(
      () => (step === "undo" ? highlights() > 0 : highlights() === 0),
      step,
    );
  }
}

/** Types `text` a character at a time where the caret is put: in the
 *  middle of the document in front, after a paragraph's first word. */
export async function typeInMiddle(text: string) {
  const pm = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .ProseMirror',
  )!;
  const paragraphs = pm.querySelectorAll(":scope > p");
  const p = paragraphs[Math.floor(paragraphs.length / 2)];
  const node = p?.firstChild;
  if (!node) return;
  pm.focus({ preventScroll: true });
  const at = document.createRange();
  at.setStart(node, Math.min(1, node.textContent?.length ?? 0));
  at.collapse(true);
  getSelection()!.removeAllRanges();
  getSelection()!.addRange(at);
  for (const ch of text) {
    document.execCommand("insertText", false, ch);
    await new Promise((r) => requestAnimationFrame(r));
  }
}

/** Scrolls the document in front from top to bottom in `steps` frames. */
export async function scrollThrough(steps: number) {
  const scroller = document.querySelector<HTMLElement>(
    '[data-active-tab="true"] .editor-scroll',
  )!;
  for (let i = 0; i <= steps; i++) {
    scroller.scrollTop =
      ((scroller.scrollHeight - scroller.clientHeight) * i) / steps;
    await new Promise((r) => requestAnimationFrame(r));
  }
}
