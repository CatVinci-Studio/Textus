// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activateTab,
  resetWindowModelForTests,
  setWindowTabs,
  startWindowTabs,
} from "../ui/layout/store";
import { registerTabEditor } from "../editor/tab-editor";
import { runAppCommand } from "../ui/registry/commands";
import { DEFAULT_SETTINGS } from "../platform/prefs/settings-table";
import {
  answerCliRequest,
  entryId,
  rows,
  type CliRequest,
  type CliWindow,
} from "./cli-requests";

vi.mock("../platform/events", () => ({ emitToWindow: vi.fn() }));
vi.mock("../ui/registry/commands", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runAppCommand: vi.fn(),
}));
vi.mock("../platform/this-window", () => ({
  thisWindow: () => ({ label: "main" }),
}));

const request = (
  command: string,
  args: string[],
  json = false,
): CliRequest => ({
  id: "cli-1",
  command,
  args,
  cwd: "/w",
  json,
});

function fakeWindow() {
  const setSettings = vi.fn();
  const window: CliWindow = {
    openPath: async () => {},
    settings: { ...DEFAULT_SETTINGS, themeId: "paper" },
    setSettings,
  };
  return { window: () => window, setSettings };
}

describe("textus requests in a window", () => {
  it("prints rows as aligned columns, or JSON with --json", () => {
    const list = [
      { id: "a", name: "Alpha" },
      { id: "long-id", name: "B" },
    ];
    expect(rows({ json: false }, list).out).toBe("a        Alpha\nlong-id  B");
    expect(JSON.parse(rows({ json: true }, list).out)).toEqual(list);
  });

  it("names a palette entry by its command or menu item", () => {
    expect(entryId({ label: "x", run: { command: "jane.count" } })).toBe(
      "jane.count",
    );
    expect(
      entryId({ label: "x", run: { menu: { native: "plugin-command:a.b" } } }),
    ).toBe("a.b");
    expect(entryId({ label: "x", run: { menu: { local: "undo" } } })).toBe(
      "undo",
    );
  });

  it("lists the themes with the current one marked, and sets one by name", async () => {
    const { window, setSettings } = fakeWindow();
    const listed = await answerCliRequest(
      request("theme", ["list"], true),
      window,
    );
    expect(JSON.parse(listed.out)).toContainEqual({
      current: "*",
      id: "paper",
      name: "Paper",
    });
    const set = await answerCliRequest(
      request("theme", ["set", "Forest"]),
      window,
    );
    expect(set.exit).toBe(0);
    expect(setSettings).toHaveBeenCalledWith({ themeId: "forest" });
    const missing = await answerCliRequest(
      request("theme", ["set", "x"]),
      window,
    );
    expect(missing.exit).toBe(1);
  });

  it("answers an unknown command or usage with exit code 2", async () => {
    const { window } = fakeWindow();
    expect((await answerCliRequest(request("nope", []), window)).exit).toBe(2);
    expect(
      (await answerCliRequest(request("theme", ["paint"]), window)).exit,
    ).toBe(2);
  });

  describe("export", () => {
    afterEach(() => {
      vi.useRealTimers();
      resetWindowModelForTests();
      document.body.innerHTML = "";
    });

    /** A window that opens /w/a.md in tab "t1", drawn with `editor`. */
    function opening(editor: string) {
      vi.useFakeTimers();
      startWindowTabs([{ id: "t0" }], () => ({ id: "blank" }));
      const { window } = fakeWindow();
      const opens = window();
      opens.openPath = async (path) => {
        setWindowTabs(() => [{ id: "t0" }, { id: "t1", path }]);
        activateTab("t1");
        document.body.innerHTML = `<div class="main-pane"><div data-tab-id="t1">${editor}</div></div>`;
      };
      return window;
    }

    it("exports once the document's editor is built, without polling", async () => {
      const window = opening('<div class="milkdown"></div>');
      const answer = answerCliRequest(
        request("export", ["/w/a.md", "pdf"]),
        window,
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(runAppCommand).not.toHaveBeenCalled();
      registerTabEditor("t1", "focus", () => {});
      expect((await answer).exit).toBe(0);
      expect(runAppCommand).toHaveBeenCalledWith("export-pdf");
    });

    it("fails at once when the document opens as source text", async () => {
      const window = opening('<div class="cm-editor"></div>');
      const answer = answerCliRequest(
        request("export", ["/w/a.md", "html"]),
        window,
      );
      await vi.advanceTimersByTimeAsync(0);
      registerTabEditor("t1", "focus", () => {});
      expect((await answer).exit).toBe(1);
    });
  });
});
