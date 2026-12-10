// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// An iPhone at phone width: the composer takes its phone form.
vi.mock("../../platform/capabilities", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isIOSApp: true,
  isMobileApp: true,
}));
vi.mock("../../panels/ai/provider-catalog", () => ({
  useActiveProvider: () => ({ supportsVision: true }),
  useWebSearchStatus: () => null,
}));
vi.mock("../../panels/ai/chat/deep-thinking", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useCanThinkDeeper: () => false,
}));
vi.mock("../../platform/ipc", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  ai: {
    listSkills: vi.fn().mockResolvedValue(null),
    loadAgentWorkspace: vi.fn().mockResolvedValue({
      skills: [{ name: "polish", description: "Tighten", prompt: "Polish" }],
    }),
  },
}));
beforeAll(() => {
  // A phone's width.
  Object.defineProperty(window, "innerWidth", {
    value: 390,
    configurable: true,
  });
});
afterEach(cleanup);

const { ChatComposer } = await import("../../panels/ai/chat/ChatComposer");
const { keepingFocus } = await import("../../ui/controls/tap");

const labels = {
  dropSelection: "Remove selection",
  showSelection: "Show in document",
  atCursor: "At the cursor",
  placeholder: "Ask anything",
  suggestionTab: "Tab",
  followUps: "Suggested next messages",
  send: "Send",
  stop: "Stop",
  attachFile: "Attach a file",
  selectedChars: (n: number) => `${n} chars selected`,
  selectedPicture: "Picture selected",
  attachmentTruncated: "(shortened)",
  attachmentNoVision: "No images",
  researchPlaceholder: "What the paper is about",
  modes: {
    write: { label: "Write", hint: "Writes and changes the document" },
    review: { label: "Review", hint: "Reads and leaves notes" },
    create: { label: "Create", hint: "Makes themes, plugins and skills" },
    research: {
      label: "Research",
      hint: "Researches a topic and writes a paper into the document",
    },
  },
  modeLabel: "Mode",
  modelLabel: "Model",
  modeAndModelLabel: "Mode and model",
  webSearch: "Web search",
  deepThinking: "Deep thinking",
  deepThinkingHint:
    "Deep thinking: when it's on, Textus AI thinks longer before it answers",
  toggleOnHint: "{label} (On - click again to turn it off)",
  webSearchNeedsService: "Choose a search service",
};

function renderComposer(
  props: Partial<React.ComponentProps<typeof ChatComposer>> = {},
) {
  const onSend = vi.fn();
  render(
    <ChatComposer
      docPath={null}
      workspaceRoot={null}
      conversation="c1"
      selectedText={null}
      busy={false}
      labels={labels}
      defaultMode="write"
      onSend={onSend}
      onStop={() => {}}
      onEscape={() => {}}
      {...props}
    />,
  );
  return { onSend };
}

describe("the composer on a phone", () => {
  it("picks the mode in the picker on the toolbar's row, and sends with it", () => {
    const { onSend } = renderComposer();
    const picker = screen.getByRole("combobox", { name: "Mode" });
    expect(picker).toHaveTextContent("Write");
    fireEvent.click(picker);
    expect(
      [...document.querySelectorAll(".mode-picker-mode-name")].map(
        (m) => m.textContent,
      ),
    ).toEqual(["Write", "Review"]);
    fireEvent.click(screen.getByRole("option", { name: "Review" }));
    expect(picker).toHaveTextContent("Review");
    fireEvent.change(screen.getByPlaceholderText("Ask anything"), {
      target: { value: "why?" },
    });
    fireEvent.click(screen.getByText("Send"));
    expect(onSend).toHaveBeenCalledWith(
      "why?",
      [],
      true,
      {
        mode: "review",
        webSearch: false,
        thinking: "auto",
      },
      "why?",
    );
  });

  it("sends a suggested next message with a tap, keeping the keyboard up", () => {
    const { onSend } = renderComposer({
      suggestions: ["Shorten this section", "Add a summary"],
    });
    const box = screen.getByPlaceholderText(/Shorten this section/);
    box.focus();
    const chip = screen.getByRole("button", { name: "Add a summary" });
    // The tap's mousedown is held, so the textarea (and keyboard) stay.
    expect(fireEvent.mouseDown(chip)).toBe(false);
    fireEvent.click(chip);
    expect(document.activeElement).toBe(box);
    expect(onSend).toHaveBeenCalledWith(
      "Add a summary",
      [],
      true,
      { mode: "write", webSearch: false, thinking: "auto" },
      "Add a summary",
    );
  });

  it("docked, quotes the selection and falls back to the cursor", () => {
    renderComposer({
      selectedText: "the passage",
      dockActions: <button>Close</button>,
    });
    // The quote replaces the toolbar's character count.
    expect(screen.getByText("the passage")).toBeInTheDocument();
    expect(screen.queryByText(/chars selected/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Remove selection"));
    expect(screen.getByText("At the cursor")).toBeInTheDocument();
  });

  it("picks a / skill with a tap", async () => {
    renderComposer();
    const input = screen.getByPlaceholderText("Ask anything");
    fireEvent.change(input, { target: { value: "/po" } });
    const row = await screen.findByText("/polish");
    const item = row.closest("button")!;
    fireEvent.pointerDown(item, { pointerType: "touch" });
    fireEvent.click(item);
    expect(input).toHaveValue("/polish ");
  });
});

// One way for a finger, a mouse and a pen: the press keeps the focus, the
// click runs it. No touch events: a touch that scrolled gets no click.
describe("keepingFocus", () => {
  it("keeps the focus where it is on the press, and runs on the click", () => {
    const action = vi.fn();
    render(<button {...keepingFocus(action)}>row</button>);
    const button = screen.getByText("row");
    expect(fireEvent.pointerDown(button, { pointerType: "touch" })).toBe(false);
    expect(fireEvent.mouseDown(button)).toBe(false);
    expect(action).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("listens to no touch events", () => {
    const props = keepingFocus(vi.fn());
    expect(
      Object.keys(props).filter((key) => key.startsWith("onTouch")),
    ).toEqual([]);
  });
});
