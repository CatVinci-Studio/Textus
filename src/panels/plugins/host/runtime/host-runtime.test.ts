// @vitest-environment jsdom
import { ESLint } from "eslint";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TEXT_RUNTIME as text } from "../text-runtime";
import { HOST_RUNTIME as host } from "../host-runtime";
import { standIn } from "../../../../platform/utils/stand-in";

type PathTools = {
  join(...parts: string[]): string;
  dirname(path: string): string;
  basename(path: string, ext?: string): string;
  extname(path: string): string;
  relative(from: string, to: string): string;
  normalize(path: string): string;
};

type Textus = {
  path: PathTools;
  files: { onDidSave: (fn: () => void) => { dispose(): void } };
  views: {
    registerWebview: (
      id: string,
      p: { resolve: (view: unknown) => unknown },
    ) => { dispose(): void };
  };
  editor: {
    registerHover: (p: object) => { dispose(): void };
    registerBlockType: (id: string, t: object) => { dispose(): void };
    registerCompletion: (
      id: string,
      p: { provideCompletions: (context: object) => unknown },
    ) => { dispose(): void };
  };
  net: {
    fetch: (url: string, init?: { signal?: AbortSignal }) => Promise<unknown>;
  };
  ai: {
    stream: (
      r: object,
      onText: (t: string) => void,
      o?: { signal?: AbortSignal },
    ) => Promise<string>;
  };
};

// What the plugin's code sends the app, and how the app answers a call.
let sent: [string, unknown][] = [];
let answer: (method: string, params: unknown) => Promise<unknown>;
let textus: Textus;
// What the app may call in the plugin.
let handlers: Record<
  string,
  (params: object, incoming?: { signal: AbortSignal }) => Promise<unknown>
>;

beforeAll(() => {
  const scope = standIn<Record<string, unknown>>(window);
  scope.createEndpoint = (_port: unknown, h: typeof handlers) => {
    handlers = h;
    return {
      notify: (method: string, params: unknown) => sent.push([method, params]),
      call: (method: string, params: unknown) => answer(method, params),
    };
  };
  scope.localized = (_l: unknown, _lang: string, key: string) => key;
  (0, eval)(`${text}\n${host}`);
  window.dispatchEvent(
    new MessageEvent("message", {
      source: window.parent,
      data: { textus: "init", env: {} },
      ports: [new MessageChannel().port1],
    }),
  );
  textus = scope.textus as Textus;
});

beforeEach(() => {
  sent = [];
  answer = async () => null;
});

it("tells the plugin's log when a permission refuses an event or a provider", async () => {
  answer = async (method) => {
    if (method === "events.subscribe" || method === "editor.registerHover")
      throw new Error("acme.x was not granted files.read");
    return null;
  };
  textus.files.onDidSave(() => {});
  const hover = textus.editor.registerHover({ provideHover: () => null });
  await new Promise((r) => setTimeout(r, 0));
  expect(sent.filter(([m]) => m === "log")).toHaveLength(2);
  expect(sent[0][1]).toEqual({
    level: "error",
    message: "acme.x was not granted files.read",
  });
  // Its last provider gone, the app stops asking it.
  const asked: string[] = [];
  answer = async (method) => {
    asked.push(method);
    return null;
  };
  hover.dispose();
  const block = textus.editor.registerBlockType("box", {
    label: "Box",
    insert: () => {},
  });
  block.dispose();
  // Sent through the window's endpoint as it was handed over, in order.
  await new Promise((r) => setTimeout(r, 0));
  expect(asked).toEqual([
    "editor.unregisterHover",
    "editor.registerBlockType",
    "editor.unregisterBlockType",
  ]);
});

const completionAsk = {
  id: "acme.py",
  text: "pri",
  match: "pri",
  query: "pri",
  after: "",
  inMath: false,
  language: "python",
  path: null,
};

it("hands a completion provider the code block's language", async () => {
  let asked: object | null = null;
  textus.editor.registerCompletion("acme.py", {
    provideCompletions: (context) => {
      asked = context;
      return [];
    },
  });
  await handlers.$provideCompletions(completionAsk, {
    signal: new AbortController().signal,
  });
  expect(asked).toMatchObject({ match: "pri", language: "python" });
});

it("hands a completion provider the call's own signal: called off, it stops", async () => {
  let given: AbortSignal | null = null;
  textus.editor.registerCompletion("acme.py", {
    provideCompletions: ({ signal }: { signal?: AbortSignal }) => {
      given = signal ?? null;
      return new Promise((resolve) => setTimeout(() => resolve([]), 5));
    },
  } as never);
  const call = new AbortController();
  const answered = handlers.$provideCompletions(completionAsk, {
    signal: call.signal,
  });
  call.abort();
  expect((given as AbortSignal | null)?.aborted).toBe(true);
  await expect(answered).resolves.toBeNull();
});

it("hands hover, outline and marks providers the call's signal: called off, they stop", async () => {
  const given: (AbortSignal | undefined)[] = [];
  const keep = (context?: { signal?: AbortSignal }) => {
    given.push(context?.signal);
    return null;
  };
  // cast: these three take providers this test's Textus type leaves out.
  const editor = textus.editor as unknown as Record<
    string,
    (p: object) => { dispose(): void }
  >;
  const hover = editor.registerHover({
    provideHover: (_t: unknown, c?: { signal?: AbortSignal }) => keep(c),
  });
  const outline = editor.registerOutline({
    provideOutline: (_b: unknown, c?: { signal?: AbortSignal }) => keep(c),
  });
  const marks = editor.registerDecorations({
    decorate: (_b: unknown, _d: unknown, c?: { signal?: AbortSignal }) =>
      keep(c),
  });
  const call = new AbortController();
  await handlers.$provideHover({ target: {} }, { signal: call.signal });
  await handlers.$provideOutline({ blocks: [] }, { signal: call.signal });
  await handlers.$decorate({ blocks: [] }, { signal: call.signal });
  call.abort();
  expect(given).toHaveLength(3);
  expect(given.every((s) => s?.aborted)).toBe(true);
  hover.dispose();
  outline.dispose();
  marks.dispose();
});

it("stops a fetch whose signal aborts, in the app too", async () => {
  let asked: { cancelId?: string } = {};
  answer = (_method, params) => {
    asked = params as { cancelId?: string };
    // The app's answer once the request is cancelled there.
    return new Promise((_, reject) =>
      setTimeout(() => reject(new Error("cancelled")), 10),
    );
  };
  const stop = new AbortController();
  const fetched = textus.net.fetch("https://example.com/", {
    signal: stop.signal,
  });
  stop.abort();
  await expect(fetched).rejects.toMatchObject({ name: "AbortError" });
  expect(asked.cancelId).toBeTruthy();
  expect(sent).toEqual([["net.cancel", { cancelId: asked.cancelId }]]);
  // Aborted before it starts: never sent.
  await expect(
    textus.net.fetch("https://example.com/", { signal: stop.signal }),
  ).rejects.toMatchObject({ name: "AbortError" });
  // A question to the AI model stops the same way.
  sent = [];
  const answering = new AbortController();
  const streamed = textus.ai.stream({ prompt: "hi" }, () => {}, {
    signal: answering.signal,
  });
  answering.abort();
  await expect(streamed).rejects.toMatchObject({ name: "AbortError" });
  expect(sent).toEqual([["net.cancel", { cancelId: asked.cancelId }]]);
});

it('works paths out in the frame, with "/" on every system', () => {
  const p = textus.path;
  expect(p.join("notes", "daily/", "../2026-11-16.md")).toBe(
    "notes/2026-11-16.md",
  );
  expect(p.join("/Users/me", "vault", "a.md")).toBe("/Users/me/vault/a.md");
  expect(p.normalize("C:\\notes\\.\\a.md")).toBe("C:/notes/a.md");
  expect(p.dirname("notes/daily/a.md")).toBe("notes/daily");
  expect(p.dirname("/a.md")).toBe("/");
  expect(p.dirname("a.md")).toBe(".");
  expect(p.basename("notes/a.md")).toBe("a.md");
  expect(p.basename("notes/a.md", ".md")).toBe("a");
  expect(p.extname("notes/a.tar.gz")).toBe(".gz");
  expect(p.extname("notes/.textus")).toBe("");
  expect(p.relative("notes/daily", "notes/ideas/a.md")).toBe("../ideas/a.md");
  expect(p.relative("notes", "notes")).toBe(".");
  // A provider's address keeps its "scheme://host/" as its root.
  expect(p.join("ssh://box/home", "../notes", "a.md")).toBe(
    "ssh://box/notes/a.md",
  );
  expect(p.normalize("ssh://box/../a.md")).toBe("ssh://box/a.md");
  expect(p.dirname("ssh://box/a.md")).toBe("ssh://box/");
  expect(p.dirname("ssh://box/notes/a.md")).toBe("ssh://box/notes");
  expect(p.dirname("C:/a.md")).toBe("C:/");
  expect(sent).toEqual([]);
});

const LINT_TIMEOUT = 30_000;

it(
  "is one clean script once its parts are joined",
  async () => {
    // The parts use what the others define, so they are linted as one.
    const [result] = await new ESLint().lintText(host, {
      filePath: "src/panels/plugins/host/runtime/host.js",
    });
    expect(result.messages.map((m) => `${m.line}: ${m.message}`)).toEqual([]);
  },
  // Starts ESLint and its TypeScript parser cold: seconds on a busy runner.
  LINT_TIMEOUT,
);

describe("a view asked before its plugin registered it", () => {
  const ask = (view: string, until: number) =>
    handlers.$resolveWebview(
      { view, webview: "w1", state: null, registeredBy: until },
      { signal: new AbortController().signal },
    );

  it("is filled once the plugin registers it, not refused", async () => {
    const asked = ask("acme.late", Date.now() + 1000);
    const filled: unknown[] = [];
    textus.views.registerWebview("acme.late", {
      resolve: (view) => filled.push(view),
    });
    await asked;
    expect(filled).toHaveLength(1);
  });

  it("is refused once its time to be registered passes", async () => {
    await expect(ask("acme.never", Date.now() + 5)).rejects.toThrow(
      "No webview provider for acme.never",
    );
  });
});
