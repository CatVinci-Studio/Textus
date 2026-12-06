import { standInResolveAmong } from "./link-stand-in";

/** The backend's link commands as the browser stands in for them, for a
 *  unit test's `vi.mock("…/platform/ipc")`. `calls` counts the round
 *  trips. */
export function standInLinks() {
  const calls = { count: 0 };
  return {
    calls,
    resolveLinksAmong: async (
      root: string,
      files: readonly string[],
      asked: { note: string; wiki: boolean; from: string }[],
    ) => {
      calls.count++;
      return standInResolveAmong(root, files, asked);
    },
  };
}
