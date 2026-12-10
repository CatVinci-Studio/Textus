import { motionAllowed } from "../motion/motion";
import { carriedBy, columnStarts, type Carried, type Start } from "./carry";
import type { FramePart } from "./clock";
import { sameRect } from "./rect";
import { put } from "./style-put";

type Seen = Map<string, Map<HTMLElement, Start>>;

/** A view carried along on its box, whose columns may be held: a tab's
 *  page, and an island's row of tabs over its sheet. */
function carries(part: FramePart): boolean {
  return !!part.follow && !part.own && !part.still;
}

/**
 * The clock's views' columns held where they were seen as their views
 * change (carry.ts): read before the change, read after, and the gap
 * carried by each carrier's `translate`, easing out on its box's run.
 */
export class ColumnHold {
  /** Each view's columns held off their end places. */
  private carries = new Map<string, Carried[]>();
  /** Where each view's columns were drawn before the commits now being
   *  laid out (see): a mode switched in them (Zen's room at the top) has
   *  already moved the columns by the time the clock hears of it. */
  private before: Seen | null = null;

  constructor(
    private elements: Map<string, HTMLElement>,
    /** How much of box `follow`'s run is left, 1 to 0; 0 when still. */
    private left: (follow: string) => number,
  ) {}

  /** Reads where every carried view's columns are drawn now, before a
   *  commit changes the page. Kept to the end of the next frame, and the
   *  first reading of a view wins: Zen moves the page in one commit and
   *  the islands in the next (once the rail's room is measured), and the
   *  page is held from before both. */
  see(groups: Iterable<{ parts: Map<string, FramePart> }>): void {
    const fresh = !this.before;
    const seen: Seen = this.before ?? new Map();
    for (const group of groups)
      for (const [key, part] of group.parts) {
        const el = this.elements.get(key);
        if (!el || seen.has(key) || !carries(part)) continue;
        const starts = columnStarts(el);
        if (starts.size) seen.set(key, starts);
      }
    this.before = seen;
    if (fresh)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (this.before === seen) this.before = null;
        }),
      );
  }

  /** Where the columns of each view about to change are seen now: the
   *  start of the carry, a carry under way included. */
  seen(
    parts: Map<string, FramePart>,
    was: Map<string, FramePart> | undefined,
  ): Seen {
    const before = this.before;
    const changing: [string, HTMLElement][] = [];
    const seen: Seen = new Map();
    for (const [key, part] of parts) {
      const had = was?.get(key);
      const el = this.elements.get(key);
      if (!carries(part) || !had || !el || sameRect(had.rect, part.rect))
        continue;
      const drawn = before?.get(key);
      if (drawn) {
        before!.delete(key);
        seen.set(key, drawn);
        continue;
      }
      if (had.rect.w === part.rect.w) continue;
      // At the size it was drawn: a render that drew the islands anew
      // (one opening beside it) has already given it its end size, not
      // yet laid out.
      put(el.style, "width", `${had.rect.w}px`);
      put(el.style, "height", `${had.rect.h}px`);
      changing.push([key, el]);
    }
    // All written, then all read: one layout for them all.
    for (const [key, el] of changing) {
      const starts = columnStarts(el);
      if (starts.size) seen.set(key, starts);
    }
    // No old carry left on them under the end layout.
    for (const key of seen.keys()) this.letGo(key);
    return seen;
  }

  /** The end layout written: each column held where it was seen, the
   *  gap eased out on its view's run. */
  holdAll(parts: Map<string, FramePart>, seen: Seen): void {
    // All read before any is held: one layout for them all.
    const held: [string, string][] = [];
    for (const [key, before] of seen) {
      const el = this.elements.get(key);
      const follow = parts.get(key)?.follow;
      if (!el || !follow) continue;
      const carried = carriedBy(before, columnStarts(el));
      if (!carried.length) continue;
      this.carries.set(key, carried);
      held.push([key, follow]);
    }
    for (const [key, follow] of held) this.carry(key, follow);
  }

  /** `change` made to view `key`'s contents mid-run (a row's inset as the
   *  window bar's controls fall behind the sidebar) with its columns held
   *  where they were seen, the gap eased out on what is left of its box's
   *  run. At once when its box is still. */
  hold(key: string, follow: string | undefined, change: () => void): void {
    const el = this.elements.get(key);
    const left = follow ? this.left(follow) : 0;
    if (!el || !follow || !left || !motionAllowed()) {
      change();
      return;
    }
    const before = columnStarts(el);
    change();
    const gaps = carriedBy(before, columnStarts(el));
    if (!gaps.length) return;
    // Added to what it already holds, scaled up to the run's start: carry
    // writes `by` times what is left.
    const held = new Map(
      (this.carries.get(key) ?? []).map((c) => [c.el, c.by] as const),
    );
    for (const gap of gaps) {
      const was = held.get(gap.el) ?? { x: 0, y: 0 };
      held.set(gap.el, {
        x: was.x + gap.by.x / left,
        y: was.y + gap.by.y / left,
      });
    }
    this.carries.set(
      key,
      [...held].map(([carrier, by]) => ({ el: carrier, by })),
    );
    this.carry(key, follow);
  }

  /** View `key`'s columns as far off their end places as its box still
   *  has to go; none once it is there. */
  carry(key: string, follow: string): void {
    const carried = this.carries.get(key);
    if (!carried) return;
    const left = this.left(follow);
    for (const { el, by } of carried)
      put(
        el.style,
        "translate",
        left ? `${by.x * left}px ${by.y * left}px` : "",
      );
    if (!left) this.carries.delete(key);
  }

  /** View `key`'s columns back at their own places. */
  letGo(key: string): void {
    for (const { el } of this.carries.get(key) ?? [])
      put(el.style, "translate", "");
    this.carries.delete(key);
  }
}
