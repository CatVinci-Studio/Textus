// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { useModalDialog } from "./useModalDialog";
import { bindKeys } from "../../platform/utils/keys/key-router";
import { Sheet } from "./Sheet";
import { back } from "../../shell/mobile/back";

afterEach(cleanup);

function Dialog({
  onClose = () => {},
  sheet,
}: {
  onClose?: () => void;
  /** A sheet opened from it (a colour field's card on a phone). */
  sheet?: () => void;
}) {
  const [shown, setShown] = useState(true);
  const modal = useModalDialog(onClose);
  return (
    <div {...modal} role="dialog" aria-modal="true">
      {shown && <button onClick={() => setShown(false)}>Gone</button>}
      <input aria-label="name" />
      {sheet && (
        <Sheet className="probe" label="card" onClose={sheet}>
          <button>In the sheet</button>
        </Sheet>
      )}
    </div>
  );
}

it("closes a sheet opened inside it on Escape or Back, not itself", () => {
  const onClose = vi.fn();
  const sheet = vi.fn();
  const { getByText, rerender } = render(<Dialog onClose={onClose} />);
  rerender(<Dialog onClose={onClose} sheet={sheet} />);
  getByText("In the sheet").dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  expect(sheet).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  act(() => void back());
  expect(sheet).toHaveBeenCalledTimes(2);
  expect(onClose).not.toHaveBeenCalled();
});

it("closes on an Escape its field left alone", () => {
  const onClose = vi.fn();
  const { getByLabelText } = render(<Dialog onClose={onClose} />);
  getByLabelText("name").dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("takes the focus back when a control is removed under it, as its content changes", async () => {
  const { getByText, getByRole } = render(<Dialog />);
  const button = getByText("Gone");
  button.focus();
  act(() => button.click());
  await act(async () => {});
  expect(document.activeElement).toBe(getByRole("dialog"));
});

it("keeps the window's shortcuts from running behind it", () => {
  const run = vi.fn();
  const unbind = bindKeys([{ test: (k) => k.combo === "mod+w", run }]);
  const { getByLabelText } = render(<Dialog />);
  getByLabelText("name").dispatchEvent(
    new KeyboardEvent("keydown", { key: "w", ctrlKey: true, bubbles: true }),
  );
  expect(run).not.toHaveBeenCalled();
  cleanup();
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { key: "w", ctrlKey: true, bubbles: true }),
  );
  expect(run).toHaveBeenCalledTimes(1);
  unbind();
});

it("marks the root while open, for the window bar and the menu bar", () => {
  render(<Dialog />);
  expect(document.documentElement.hasAttribute("data-modal-open")).toBe(true);
  cleanup();
  expect(document.documentElement.hasAttribute("data-modal-open")).toBe(false);
});
