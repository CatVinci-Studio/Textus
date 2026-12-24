// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../platform/i18n/locales/en";
import { useDocEndRef } from "../document-view/doc-end";
import { DocumentCorners } from "./DocumentCorner";

const platform = vi.hoisted(() => ({ phone: false }));
vi.mock("../../ui/controls/usePhoneLayout", () => ({
  usePhoneLayout: () => platform.phone,
}));

vi.mock("../../platform/prefs/SettingsContext", () => ({
  useSettings: () => ({ settings: { shortcuts: {} }, setSettings: () => {} }),
}));

function Page({
  tab: more,
  onViewMode = () => {},
}: {
  tab?: object;
  onViewMode?: (mode: string, tabId: string) => void;
}) {
  const end = useDocEndRef("t1");
  const tab = {
    id: "t1",
    content: "one two three",
    path: null,
    ...more,
  } as never;
  return (
    <>
      <div className="doc-end" ref={end} />
      <DocumentCorners
        fronts={[{ tab, frame: "f" }]}
        onViewMode={onViewMode}
        onConvert={() => {}}
        lang="en"
        t={en}
      />
    </>
  );
}

describe("a document's word count", () => {
  afterEach(() => {
    platform.phone = false;
    cleanup();
  });

  it("sits in the page's corner on the desktop", () => {
    const { container } = render(<Page />);
    expect(container.querySelector(".document-corner .word-count")).not.toBe(
      null,
    );
  });

  it("on a phone, under the last block, never over the text", () => {
    platform.phone = true;
    const { container } = render(<Page />);
    expect(container.querySelector(".document-corner .word-count")).toBe(null);
    expect(
      container.querySelector(".doc-end .word-count")?.textContent,
    ).toContain("3");
  });
});

describe("the editing view, in the page's corner", () => {
  afterEach(() => {
    platform.phone = false;
    cleanup();
  });
  const button = () => screen.queryByRole("button", { name: en.viewModeLabel });

  it("ticks the view the document is in, and chooses another for that document", () => {
    const onViewMode = vi.fn();
    render(<Page tab={{ readOnly: true }} onViewMode={onViewMode} />);
    fireEvent.click(button()!);
    expect(
      screen
        .getAllByRole("menuitemradio")
        .map((row) => row.getAttribute("aria-checked")),
    ).toEqual(["false", "false", "false", "true"]);
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: en.menuToggleSplitView }),
    );
    expect(onViewMode).toHaveBeenCalledExactlyOnceWith("split", "t1");
  });

  it("changes nothing when the view in force is chosen again", () => {
    const onViewMode = vi.fn();
    render(<Page tab={{ sourceMode: true }} onViewMode={onViewMode} />);
    fireEvent.click(button()!);
    fireEvent.click(
      screen.getByRole("menuitemradio", { name: en.menuToggleSourceMode }),
    );
    expect(onViewMode).not.toHaveBeenCalled();
  });

  it("is not there for what has one view, nor on a phone, whose ⋯ has it", () => {
    render(<Page tab={{ path: "/a/code.py", sourceMode: true }} />);
    expect(button()).toBeNull();
    cleanup();
    render(<Page tab={{ helpDoc: "licenses" }} />);
    expect(button()).toBeNull();
    cleanup();
    platform.phone = true;
    render(<Page />);
    expect(button()).toBeNull();
  });
});
