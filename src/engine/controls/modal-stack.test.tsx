// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { useModalDialog } from "./useModalDialog";
import { bindKeys } from "../../utils/keys/key-router";

afterEach(cleanup);

function Dialog({ onClose = () => {} }: { onClose?: () => void }) {
  const [shown, setShown] = useState(true);
  const modal = useModalDialog(onClose);
  return (
    <div {...modal} role="dialog" aria-modal="true">
      {shown && <button onClick={() => setShown(false)}>Gone</button>}
      <input aria-label="name" />
    </div>
  );
}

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
