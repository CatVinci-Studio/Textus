// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ROWS_AT_ONCE, TreeRowsInSight } from "./TreeRowsInSight";
import { DRAW_ALL_ROWS } from "../../ui/controls/useTreeKeys";
import type { DirEntryInfo } from "../../platform/bindings/files";
import { standIn } from "../../platform/utils/stand-in";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const entries = Array.from(
  { length: 500 },
  (_, i) => ({ name: `f${i}.md`, path: `/v/f${i}.md` }) as DirEntryInfo,
);

it("a big folder mounts about two screens of rows, and the open one without those before it", () => {
  const at = (needed: string | null) => (
    <TreeRowsInSight
      dir="/v"
      entries={entries}
      needed={(e) => e.path === needed}
      row={(e) => (
        <div key={e.path} className="row" data-path={e.path} tabIndex={-1} />
      )}
    />
  );
  const { container, rerender } = render(at(null));
  const rows = () => container.querySelectorAll(".row").length;
  const has = (path: string) =>
    !!container.querySelector(`[data-path="${path}"]`);
  expect(rows()).toBe(ROWS_AT_ONCE);
  // A drop on the blank rows lands in this folder.
  const blank = container.querySelector<HTMLElement>(".tree-rows-more")!;
  expect(blank.dataset.dropDir).toBe("/v");
  rerender(at("/v/f349.md"));
  expect(rows()).toBe(ROWS_AT_ONCE + 1);
  expect(has("/v/f349.md")).toBe(true);
  expect(has("/v/f200.md")).toBe(false);
  // The blank before it and after it keep their rows' height.
  const gaps = [...container.querySelectorAll<HTMLElement>(".tree-rows-more")];
  expect(gaps.map((g) => g.style.getPropertyValue("--rows"))).toEqual([
    `${349 - ROWS_AT_ONCE}`,
    `${500 - 350}`,
  ]);
});

it("draws more as the keyboard nears the edge, and a held gap all at once", () => {
  const { container } = render(
    <div>
      <TreeRowsInSight
        dir="/v"
        entries={entries}
        needed={() => false}
        row={(e) => (
          <div key={e.path} className="row" data-path={e.path} tabIndex={-1} />
        )}
      />
    </div>,
  );
  const rows = () => container.querySelectorAll<HTMLElement>(".row");
  act(() => rows()[ROWS_AT_ONCE - 10].focus());
  expect(rows().length).toBe(ROWS_AT_ONCE);
  act(() => rows()[ROWS_AT_ONCE - 3].focus());
  expect(rows().length).toBe(2 * ROWS_AT_ONCE);
  act(() => {
    container
      .querySelector(".tree-rows-more")!
      .dispatchEvent(new Event(DRAW_ALL_ROWS));
  });
  expect(rows().length).toBe(500);
});

it("scrolled far down a folder of 2,000, only the rows in sight are mounted", () => {
  const many = Array.from(
    { length: 2000 },
    (_, i) => ({ name: `f${i}.md`, path: `/v/f${i}.md` }) as DirEntryInfo,
  );
  // Rows 20 px tall; the folder's top 1,000 rows above a 400 px view.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const top = this.classList.contains("tree-rows-top") ? -20_000 : 0;
      const height = this.classList.contains("row") ? 20 : 0;
      return { top, height, bottom: top + height } as DOMRect;
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  const { container } = render(
    <div className="sidebar-body">
      <TreeRowsInSight
        dir="/v"
        entries={many}
        needed={() => false}
        row={(e) => (
          <div key={e.path} className="row tree-row" data-path={e.path} />
        )}
      />
    </div>,
  );
  const paths = [...container.querySelectorAll<HTMLElement>(".row")].map(
    (r) => r.dataset.path,
  );
  expect(paths).toContain("/v/f1000.md");
  expect(paths).toContain("/v/f1019.md");
  expect(paths).not.toContain("/v/f0.md");
  expect(paths.length).toBeLessThanOrEqual(2 * ROWS_AT_ONCE);
});

it("counts an open folder's height, looking the drawn rows over once a frame", () => {
  const folders = Array.from(
    { length: 2000 },
    (_, i) =>
      ({ name: `d${i}`, path: `/v/d${i}`, is_dir: true }) as DirEntryInfo,
  );
  // Rows 20 px tall, the first folder open and 2,000 px tall; the folder's
  // top 20,000 px above a 400 px view: row 901 is at its top.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      const top = this.classList.contains("tree-rows-top") ? -20_000 : 0;
      const height = this.classList.contains("dir-node")
        ? 2000
        : this.classList.contains("row")
          ? 20
          : 0;
      return { top, height, bottom: top + height } as DOMRect;
    },
  );
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  const looks = vi.spyOn(DOMTokenList.prototype, "contains");
  const { container } = render(
    <div className="sidebar-body">
      <TreeRowsInSight
        dir="/v"
        entries={folders}
        needed={(e) => e.path === "/v/d0"}
        row={(e) =>
          e.path === "/v/d0" ? (
            <div key={e.path} className="dir-node" data-drop-dir={e.path}>
              <div className="dir-children" />
            </div>
          ) : (
            <div key={e.path} className="row tree-row" data-path={e.path} />
          )
        }
      />
    </div>,
  );
  const paths = [...container.querySelectorAll<HTMLElement>(".row")].map(
    (r) => r.dataset.path,
  );
  expect(paths).toContain("/v/d901");
  expect(paths).toContain("/v/d920");
  // Each folder entry looked up among the drawn rows took 57,000 looks.
  expect(looks.mock.calls.length).toBeLessThan(5000);
});

it("End reaches a big folder's last row, through the tree's own keys", async () => {
  // jsdom lays nothing out: every row counts as shown.
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue(
    standIn<DOMRectList>([{}]),
  );
  const { useTreeKeys } = await import("../../ui/controls/useTreeKeys");
  function Tree() {
    const { ref, onKeyDown } = useTreeKeys<HTMLDivElement>();
    return (
      <div ref={ref} role="tree" onKeyDown={onKeyDown}>
        <TreeRowsInSight
          dir="/v"
          entries={entries}
          needed={() => false}
          row={(e) => (
            <div key={e.path} role="treeitem" tabIndex={-1} data-path={e.path}>
              {e.name}
            </div>
          )}
        />
      </div>
    );
  }
  const { container } = render(<Tree />);
  const first = container.querySelector<HTMLElement>('[role="treeitem"]')!;
  act(() => first.focus());
  act(() => {
    first.dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true }),
    );
  });
  expect((document.activeElement as HTMLElement).dataset.path).toBe(
    "/v/f499.md",
  );
});
