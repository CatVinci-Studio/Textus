// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { RENDERS_BYTES, ownKind, renders } from "./render-cache";
import { Scope } from "../platform/utils/scope";
import { installMemoryTable } from "../platform/utils/memory-table";
// Every renderer's drawings, kept as they load.
import "./math/math-preview-plugin";
import "./html/raw-html-sanitize";
import "./embeds/embeds-plugin";
import "./drawn-diagrams";

describe("the renderers' one cache", () => {
  it("is one budget: a big diagram pushes out the formulas drawn longest ago", () => {
    const math = renders<string>("math-test");
    const diagrams = renders<{ svg: string }>("diagram-test");
    math.set("x^2", "<span>x²</span>");
    math.set("y^2", "<span>y²</span>");
    math.get("x^2");
    diagrams.set("graph", { svg: "x".repeat(RENDERS_BYTES / 2 - 64) });
    expect(math.has("y^2")).toBe(false);
    expect(math.get("x^2")).toBe("<span>x²</span>");
    expect(diagrams.get("graph")).toBeDefined();
  });

  it("keeps each kind's keys its own", () => {
    const a = renders<string>("a-test");
    const b = renders<string>("b-test");
    a.set("k", "a");
    expect(b.get("k")).toBeUndefined();
    b.set("k", "b");
    a.clear();
    expect(a.get("k")).toBeUndefined();
    expect(b.get("k")).toBe("b");
  });

  it("lets an editor's own drawings go with it", () => {
    const owner = new Scope("editor");
    const mine = renders<string>(ownKind("proposed"), owner);
    mine.set("graph", "<svg/>");
    owner.dispose();
    expect(mine.get("graph")).toBeUndefined();
  });

  it("is one line in the memory table", () => {
    installMemoryTable();
    const table = window.__textusMemory!();
    const names = Object.keys(table).filter((name) =>
      /^(math|html|embeds|diagrams|renderers)/.test(name),
    );
    expect(names).toEqual(["renderers: drawn"]);
  });
});
