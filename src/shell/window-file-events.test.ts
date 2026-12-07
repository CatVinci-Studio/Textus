// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

const heard = vi.hoisted(() => ({
  send: null as null | ((e: { payload: string[] }) => Promise<void>),
}));
vi.mock("../platform/events", () => ({
  listenToThisWindow: (
    _: string,
    handler: (e: { payload: string[] }) => Promise<void>,
  ) => {
    heard.send = handler;
    return Promise.resolve(() => {});
  },
  unlistenAll: () => () => {},
}));
const openDocument = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("../platform/utils/open-document", () => ({ openDocument }));

it("opens a document handed over during the launch's restore once that is done", async () => {
  const { useOpenPathsPush } = await import("./window-file-events");
  const { keptTabsRestored } = await import("../editor/document/reload-tabs");
  renderHook(() => useOpenPathsPush(async () => {}));
  const opening = heard.send!({ payload: ["/docs/new.md"] });
  await Promise.resolve();
  expect(openDocument).not.toHaveBeenCalled();
  keptTabsRestored();
  await opening;
  expect(openDocument).toHaveBeenCalledWith("/docs/new.md", {
    restoreCaret: true,
  });
});
