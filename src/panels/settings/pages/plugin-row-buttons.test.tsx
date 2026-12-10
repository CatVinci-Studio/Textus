// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AvailableButton } from "./plugin-row-buttons";
import { resolveStrings } from "../../../platform/i18n/strings";
import type { CatalogItem } from "../../plugins/store/catalog";
import { standIn } from "../../../platform/utils/stand-in";

afterEach(cleanup);
const t = resolveStrings("en");
/** The backend says which Textus a plugin needs (null: this one). */
const item = (needsTextus: string | null) =>
  standIn<CatalogItem>({
    id: "a.future",
    version: "1.0.0",
    official: true,
    manifest: { id: "a.future", name: "Future" },
    needsTextus,
    size: 1,
    screenshots: [],
    hasReadme: false,
  });

it("says which Textus a plugin needs instead of showing no button", () => {
  const onInstall = vi.fn();
  render(
    <AvailableButton
      t={t}
      item={item("99.0.0")}
      installing={null}
      onInstall={onInstall}
    />,
  );
  const button = screen.getByRole("button");
  expect(button.getAttribute("aria-label")).toContain("99.0.0");
  expect(button.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(button);
  expect(onInstall).not.toHaveBeenCalled();
});

it("offers Install for a plugin that runs here", () => {
  const onInstall = vi.fn();
  render(
    <AvailableButton
      t={t}
      item={item(null)}
      installing={null}
      onInstall={onInstall}
    />,
  );
  fireEvent.click(screen.getByRole("button"));
  expect(onInstall).toHaveBeenCalledOnce();
});
