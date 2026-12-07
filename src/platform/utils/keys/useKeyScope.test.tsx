// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { pushKeyScope, resetKeyRouterForTests } from "./key-router";
import { useKeyScope } from "./useKeyScope";

afterEach(resetKeyRouterForTests);

/** Settings' ⌘F scope: a new handler on every render. */
function Under({ found }: { found: () => void }) {
  useKeyScope(true, {
    key: (press) => {
      if (press.combo !== "mod+f") return false;
      found();
      return true;
    },
  });
  return null;
}

it("keeps a scope in the place it opened in, whatever it redraws", () => {
  const found = vi.fn();
  const { rerender } = render(<Under found={found} />);
  // A dialog opened over it, owning its keys.
  const dialog = vi.fn(() => true);
  pushKeyScope({ key: dialog });
  const later = vi.fn();
  rerender(<Under found={later} />);
  window.dispatchEvent(
    new KeyboardEvent("keydown", { key: "f", ctrlKey: true }),
  );
  expect(dialog).toHaveBeenCalledTimes(1);
  expect(found).not.toHaveBeenCalled();
  expect(later).not.toHaveBeenCalled();
});
