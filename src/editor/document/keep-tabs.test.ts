// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { installTestLocalStorage } from "../../shell/dev/test-local-storage";
import { BATCH_WRITE_MS } from "../../platform/utils/timing";
import { makeBlankTab } from "./doc-tabs";
import { keptTabsRestored, readKeptTabs, useKeepTabs } from "./reload-tabs";

beforeEach(() => {
  installTestLocalStorage();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

it("keeps the tabs as reported while typing goes on, and reads them live only as the page goes", async () => {
  keptTabsRestored();
  const tab = { ...makeBlankTab(), content: "reported" };
  const live = vi.fn(() => [{ ...tab, content: "typed since" }]);
  renderHook(() => useKeepTabs([tab], tab.id, true, live));
  live.mockClear();
  vi.advanceTimersByTime(BATCH_WRITE_MS + 10);
  expect(live).not.toHaveBeenCalled();
  expect((await readKeptTabs())?.tabs[0].text?.content).toBe("reported");
  window.dispatchEvent(new Event("pagehide"));
  expect((await readKeptTabs())?.tabs[0].text?.content).toBe("typed since");
});
