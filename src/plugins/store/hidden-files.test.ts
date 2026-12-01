import { expect, it } from "vitest";
import RULES from "./hidden-rules.json";
import { isHiddenFilePath, shutInFolder } from "./hidden-files";

// The cases plugins/access/tests.rs runs through the backend's rules.

it("lets a plugin ask for a hidden file by name, never one that holds keys or tokens", () => {
  for (const ok of RULES.hiddenFileCases.asked)
    expect(isHiddenFilePath(ok), ok).toBe(true);
  for (const secret of RULES.hiddenFileCases.refused)
    expect(isHiddenFilePath(secret), secret).toBe(false);
});

it("keeps plugins out of hidden files of the folder, but its own and shared settings", () => {
  for (const open of RULES.inFolderCases.open)
    expect(shutInFolder(open), open).toBe(false);
  for (const shut of RULES.inFolderCases.shut)
    expect(shutInFolder(shut), shut).toBe(true);
});
