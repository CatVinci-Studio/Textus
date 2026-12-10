import { describe, expect, it } from "vitest";
import {
  codeEnds,
  codeParts,
  codeSource,
  codeValue,
  splitAroundCode,
} from "./code-source";

describe("a code span's source", () => {
  it.each([
    ["`a`", 1, "a"],
    ["``a`b``", 2, "a`b"],
    ["`` `a` ``", 3, "`a`"],
    ["` a `", 2, "a"],
    ["`  `", 1, "  "],
    ["` a`", 1, " a"],
  ])("%s is one span", (source, ends, value) => {
    expect(codeParts(source)).toEqual({ open: ends, close: ends, value });
  });

  it.each(["", "`", "``", "`a", "a`", "`a``", "`a`b`", "x`a`"])(
    "%s is not one whole span",
    (source) => {
      expect(codeParts(source)).toBeNull();
    },
  );

  it.each(["a", "a`b", "`a`", "`", " a ", "  ", "a ``b` c"])(
    "writes %s so it reads back the same",
    (value) => {
      expect(codeParts(codeSource(value))?.value).toBe(value);
    },
  );

  it("writes plain code with one backtick each side", () => {
    expect(codeSource("npm")).toBe("`npm`");
  });

  it("reads a shell's ends as one backtick each, and a cut part without its backticks", () => {
    expect(codeEnds("``")).toEqual({ open: 1, close: 1 });
    expect(codeValue("```")).toBe("`");
    expect(codeValue("`co")).toBe("co");
    expect(codeValue("de`")).toBe("de");
  });

  it("takes text typed at either end off the span", () => {
    expect(splitAroundCode("x`a`")).toEqual({
      lead: "x",
      code: "`a`",
      trail: "",
    });
    expect(splitAroundCode("`a`yz")).toEqual({
      lead: "",
      code: "`a`",
      trail: "yz",
    });
    expect(splitAroundCode("`a`")).toBeNull();
    expect(splitAroundCode("x`a")).toBeNull();
  });
});
