import type { Page } from "@playwright/test";

// The general check on where things are drawn, for any flow: every control
// on screen is inside the window, and no two lie on top of each other.
// A flow says what the user did and got; where a control then stands is
// asked here, once, for all of them.

/** What doesn't fit under `within` now: "past the window: …" for a control
 *  drawn over an edge of the window, "overlap: … / …" for two controls one
 *  on the other. Controls in the document itself, cut by a box they scroll
 *  in, or under something laid over them (a sheet, a menu) are left out. */
export function misfits(page: Page, within = "body"): Promise<string[]> {
  return page.evaluate((within) => {
    const CONTROLS = [
      "button",
      "select",
      'input:not([type="hidden"])',
      "textarea",
      '[role="switch"]',
      '[role="tab"]',
      '[role^="menuitem"]',
      '[role="option"]',
      "a[href]",
    ];
    // The part of `el` that is drawn: its box cut by every box around it
    // that clips, or null when nothing of it shows.
    const drawn = (el: Element) => {
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.opacity === "0") return null;
      const r = el.getBoundingClientRect();
      let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
      for (let up = el.parentElement; up; up = up.parentElement) {
        const s = getComputedStyle(up);
        if (s.opacity === "0") return null;
        if (s.overflow === "visible" && s.clipPath === "none") continue;
        const box = up.getBoundingClientRect();
        left = Math.max(left, box.left);
        top = Math.max(top, box.top);
        right = Math.min(right, box.right);
        bottom = Math.min(bottom, box.bottom);
      }
      return right - left > 4 && bottom - top > 4
        ? { left, top, right, bottom }
        : null;
    };
    // What a control is laid in: a menu, a dialog, a sheet, or the window.
    const layer = (el: Element) =>
      el.closest(
        '[role="menu"], [role="dialog"], [role="listbox"], [role="tooltip"], .context-menu, .app-dialog, .sheet, [class*="-popover"]',
      ) ?? document.body;
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "").split(" ")[0]} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 20)}"`;
    const parts: { el: Element; r: NonNullable<ReturnType<typeof drawn>> }[] =
      [];
    for (const el of document.querySelectorAll(
      CONTROLS.map((control) => `:is(${within}) ${control}`).join(", "),
    )) {
      if (el.closest(".milkdown, .cm-editor, [inert], [aria-hidden=true]"))
        continue;
      const r = drawn(el);
      if (!r) continue;
      // Under something laid over it from another layer (a sheet, a menu,
      // a dialog): not there to be used now.
      const top = document.elementFromPoint(
        Math.min(Math.max((r.left + r.right) / 2, 0), innerWidth - 1),
        Math.min(Math.max((r.top + r.bottom) / 2, 0), innerHeight - 1),
      );
      if (!top) continue;
      const own = el.contains(top) || top.contains(el);
      if (!own && layer(top) !== layer(el)) continue;
      parts.push({ el, r });
    }
    const out: string[] = [];
    for (const { el, r } of parts)
      if (
        r.left < -1 ||
        r.top < -1 ||
        r.right > innerWidth + 1 ||
        r.bottom > innerHeight + 1
      )
        out.push(`past the window: ${name(el)}`);
    parts.forEach((a, i) => {
      for (const b of parts.slice(i + 1)) {
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (x > 4 && y > 4) out.push(`overlap: ${name(a.el)} / ${name(b.el)}`);
      }
    });
    return [...new Set(out)];
  }, within);
}
