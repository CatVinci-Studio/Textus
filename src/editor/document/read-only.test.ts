// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { keepReadOnly, opensReadOnly } from "./read-only";
import { resetUiStateForTests } from "../../platform/storage/ui-state";
import { installTestLocalStorage } from "../../platform/dev/test-local-storage";

describe("a document opened from disk", () => {
  beforeEach(() => {
    installTestLocalStorage();
    localStorage.clear();
    resetUiStateForTests();
  });

  it("opens editable unless left read-only, with the setting off", () => {
    expect(opensReadOnly("/a.md", "# A", false)).toBe(false);
    keepReadOnly("/a.md", true);
    expect(opensReadOnly("/a.md", "# A", false)).toBe(true);
  });

  it("opens in reading mode with the setting on (#885)", () => {
    expect(opensReadOnly("/a.md", "# A", true)).toBe(true);
  });

  it("stays editable once reading mode is turned off for it", () => {
    keepReadOnly("/a.md", true);
    keepReadOnly("/a.md", false);
    expect(opensReadOnly("/a.md", "# A", true)).toBe(false);
    expect(opensReadOnly("/b.md", "# B", true)).toBe(true);
    // Turned on again, it is read-only again.
    keepReadOnly("/a.md", true);
    expect(opensReadOnly("/a.md", "# A", true)).toBe(true);
  });

  it("with no text yet opens to be written", () => {
    expect(opensReadOnly("/new.md", "", true)).toBe(false);
  });
});
