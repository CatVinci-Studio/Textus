// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { standIn } from "../../platform/utils/stand-in";

vi.mock("../../platform/prefs/SettingsContext", () => ({
  useSettings: () => ({
    t: {
      cancel: "Cancel",
      docMore: "More",
      outlineTab: "Outline",
      outlineEmpty: "No headings yet",
      menuFindReplace: "Find…",
      viewModeLabel: "Editing view",
      viewModeRich: "Rich text",
      menuToggleSourceMode: "Source Mode",
      menuToggleSplitView: "Source and Preview",
      menuToggleReadOnly: "Reading Mode",
      menuShare: "Share…",
    },
  }),
}));
vi.mock("../../ui/registry/commands", () => ({ runAppCommand: vi.fn() }));
vi.mock("../../platform/utils/events", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sendAppEvent: vi.fn(),
}));
vi.mock("../../editor/tab-jump", () => ({ setTabJump: vi.fn() }));
vi.mock("../../editor/nav-history", () => ({ noteJump: vi.fn() }));

beforeAll(() => {
  // A phone's width.
  Object.defineProperty(window, "innerWidth", {
    value: 390,
    configurable: true,
  });
});
afterEach(cleanup);

const { DocumentMenu } = await import("./DocumentMenu");
const { runAppCommand } = await import("../../ui/registry/commands");
const { setTabJump } = await import("../../editor/tab-jump");

function open() {
  render(
    <DocumentMenu
      title="notes.md"
      content={"# One\n\n## Two\n"}
      tabId="tab-1"
      viewMode="default"
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "More" }));
}

describe("a document's menu on a phone", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("opens its actions under the document's name", () => {
    open();
    expect(screen.getByRole("menu", { name: "notes.md" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Outline" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Find…" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Source Mode" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Editing view" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Share…" })).toBeTruthy();
  });

  it("opens the outline, and a row goes to its heading", () => {
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Outline" }));
    expect(screen.getByRole("menu", { name: "Outline" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "One" })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Two" }));
    expect(setTabJump).toHaveBeenCalledWith(
      "tab-1",
      { kind: "outline", index: 1 },
      true,
    );
  });

  it("runs the same commands the menus do", () => {
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Find…" }));
    expect(runAppCommand).toHaveBeenCalledWith("find-replace");
    cleanup();

    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Source Mode" }));
    expect(runAppCommand).toHaveBeenCalledWith("toggle-source-mode");
    cleanup();

    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Editing view" }));
    expect(
      screen.getByRole("menuitemradio", { name: "Rich text" }),
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: "Reading Mode" }),
    );
    expect(runAppCommand).toHaveBeenCalledWith("toggle-read-only");
    cleanup();

    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "Share…" }));
    expect(runAppCommand).toHaveBeenCalledWith("share");
  });

  it("is the desktop's menu, and Android's Back closes it", async () => {
    const { back } = await import("./back");
    open();
    const menu = screen.getByRole("menu", { name: "notes.md" });
    expect(menu).toHaveClass("context-menu");
    expect(document.querySelector(".sheet-scrim")).toBeNull();
    menu.getClientRects = () => standIn<DOMRectList>([{}]);
    act(() => {
      expect(back()).toBe(true);
    });
    expect(screen.getByRole("button", { name: "More" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  });
});
