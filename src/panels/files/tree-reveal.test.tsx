// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useRef } from "react";
import { revealInFileTree, useRevealAsked } from "./tree-reveal";

afterEach(cleanup);

const scrolled: string[] = [];
Element.prototype.scrollIntoView = function (this: HTMLElement) {
  scrolled.push(this.dataset.path ?? "");
};

function Tree({ rows }: { rows: string[] }) {
  const tree = useRef<HTMLDivElement>(null);
  useRevealAsked(tree);
  return (
    <div ref={tree}>
      {rows.map((path) => (
        <div key={path} role="treeitem" data-path={path} />
      ))}
    </div>
  );
}

it("a row asked for before the tree is drawn is shown as it mounts", () => {
  scrolled.length = 0;
  revealInFileTree("/w/a.md");
  render(<Tree rows={["/w/a.md"]} />);
  expect(scrolled).toEqual(["/w/a.md"]);
});

it("a row asked for while its folder is still being read is shown once drawn", async () => {
  scrolled.length = 0;
  const { rerender } = render(<Tree rows={["/w/sub"]} />);
  act(() => revealInFileTree("/w/sub/b.md"));
  expect(scrolled).toEqual([]);
  rerender(<Tree rows={["/w/sub", "/w/sub/b.md"]} />);
  await vi.waitFor(() => expect(scrolled).toEqual(["/w/sub/b.md"]));
});
