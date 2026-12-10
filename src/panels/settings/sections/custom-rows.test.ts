// @vitest-environment jsdom
import { expect, it } from "vitest";
import { SETTINGS_TABLE } from "../../../platform/prefs/settings-table";
import { CUSTOM_ROWS } from "./custom-rows";

it("draws every row the settings table names, and nothing it doesn't", () => {
  const named = new Set(
    SETTINGS_TABLE.flatMap(({ row }) => (row?.custom ? [row.custom] : [])),
  );
  expect([...named].sort()).toEqual(Object.keys(CUSTOM_ROWS).sort());
});
