import { expect, it } from "vitest";
import RULES from "./hidden-rules.json";
import { shutInFolder } from "./hidden-files";

// The cases plugins/access/tests.rs runs through the backend's rules.

it("keeps plugins out of hidden files of the folder, but its own and shared settings", () => {
  for (const open of RULES.inFolderCases.open)
    expect(shutInFolder(open), open).toBe(false);
  for (const shut of RULES.inFolderCases.shut)
    expect(shutInFolder(shut), shut).toBe(true);
});
