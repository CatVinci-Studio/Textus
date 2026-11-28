import { expect, it } from "vitest";
import { dueForCheck, WATCH_MS, WATCH_NETWORK_MS } from "./outside-check";

it("a document on a share is read every ten seconds while shown, a local one at each round", () => {
  const tabs = [
    { id: "local", path: "/Users/me/notes/a.md" },
    { id: "share", path: "/Volumes/nas/notes/b.md" },
  ];
  const far = (path: string) => path.startsWith("/Volumes/nas");
  const checked = new Map<string, number>();
  const rounds: string[][] = [];
  for (let now = 0; now < 30_000; now += WATCH_MS) {
    const due = dueForCheck(tabs, checked, now, far);
    rounds.push([...due]);
    for (const tab of tabs) if (due.has(tab.id)) checked.set(tab.path, now);
  }
  const count = (id: string) => rounds.filter((r) => r.includes(id)).length;
  expect(count("local")).toBe(30_000 / WATCH_MS);
  expect(count("share")).toBe(Math.ceil(30_000 / WATCH_NETWORK_MS));
});
