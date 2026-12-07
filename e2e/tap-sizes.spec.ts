import { expect, type Page, test } from "@playwright/test";
import { emit, openApp, PHONE, TABLET } from "./helpers";

// Everything a finger can tap, at every Interface Size step, on a phone and
// a touch tablet: each takes a 44pt tap and stays on the screen.

/** The controls on screen whose tap is under 44 either way, as
 *  "name width×height": each measured by where a tap still lands on it, so
 *  a hit area grown past the drawn box counts. */
function smallTaps(page: Page, within = "body"): Promise<string[]> {
  return page.evaluate((within) => {
    const controls = document.querySelectorAll<HTMLElement>(
      [
        "button",
        '[role="button"]',
        '[role="tab"]',
        '[role^="menuitem"]',
        '[role="option"]',
        "select",
        'input:not([type="hidden"])',
        "a[href]",
      ]
        .map((control) => `:is(${within}) ${control}`)
        .join(", "),
    );
    const small: string[] = [];
    for (const el of controls) {
      // A phone's folder tools share their targets, leaving the folder's
      // name its room (phone-touch.spec.ts measures them).
      if (
        !el.checkVisibility() ||
        el.closest(".milkdown, .cm-editor, [inert]") ||
        el.matches('[data-window-chrome="mobile"] .tree-toolbar .tree-tool')
      )
        continue;
      const box = el.getBoundingClientRect();
      const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
      if (cx < 0 || cy < 0 || cx >= innerWidth || cy >= innerHeight) continue;
      // Cut by the end of the list it scrolls in: a scroll brings the rest.
      let scroller = el.parentElement;
      while (
        scroller &&
        !/auto|scroll/.test(getComputedStyle(scroller).overflowY)
      )
        scroller = scroller.parentElement;
      const room = scroller?.getBoundingClientRect();
      // A tap's room past the drawn box (a segment's, a menu button's).
      const past = el.matches(".settings-select, .tx-segment") ? 8 : 0;
      if (
        room &&
        (box.bottom > room.bottom - past + 1 || box.top < room.top + past - 1)
      )
        continue;
      // Under something else (a sheet over it): not tappable now.
      const top = document.elementFromPoint(cx, cy);
      if (!top || !el.contains(top)) continue;
      const side = (dx: number, dy: number) => {
        let n = 0;
        while (n < 30) {
          const [x, y] = [cx + dx * (n + 1), cy + dy * (n + 1)];
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return 30;
          const hit = document.elementFromPoint(x, y);
          if (!hit || !el.contains(hit)) break;
          n++;
        }
        return n;
      };
      const width = side(-1, 0) + side(1, 0) + 1;
      const height = side(0, -1) + side(0, 1) + 1;
      // Counted a whole pixel at a time from a centre that may sit on a
      // half: a 44 that starts mid-pixel counts 43.
      if (width < 43 || height < 43) {
        const name =
          el.getAttribute("aria-label") ||
          el.textContent?.trim().slice(0, 24) ||
          el.className;
        small.push(`${name} ${width}×${height}`);
      }
    }
    return small;
  }, within);
}

/** What runs off the screen's side: the page itself, or a bar's control. */
function offScreen(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > innerWidth + 1) out.push(`page ${root.scrollWidth}`);
    for (const el of document.querySelectorAll<HTMLElement>(
      ".window-bar button, .activity-rail button",
    )) {
      if (!el.checkVisibility()) continue;
      // At the edge is fine (a tap lands there); a quarter cut off is not.
      const box = el.getBoundingClientRect();
      const shown = Math.min(box.right, innerWidth) - Math.max(box.left, 0);
      if (shown < box.width * 0.75)
        out.push(
          `${el.getAttribute("aria-label") ?? el.className} ${Math.round(box.left)}…${Math.round(box.right)}`,
        );
    }
    return out;
  });
}

/** What large text has pushed out of its place: a switch under its name
 *  instead of beside it, a menu row's label cut short, a document line too
 *  short to read (under 9 characters of its own size). */
function layoutFaults(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [];
    const shown = (el: Element) => (el as HTMLElement).checkVisibility();
    for (const row of document.querySelectorAll(".settings-toggle-row")) {
      const label = row.firstElementChild;
      const toggle = row.querySelector(".tx-switch");
      if (!label || !toggle || !shown(row)) continue;
      if (
        toggle.getBoundingClientRect().left <
        label.getBoundingClientRect().right - 1
      )
        out.push(`switch under "${label.textContent?.trim().slice(0, 20)}"`);
    }
    const large = /xlarge/.test(document.documentElement.dataset.uiSize ?? "");
    if (large)
      for (const label of document.querySelectorAll<HTMLElement>(
        ".context-menu-label",
      ))
        if (shown(label) && label.scrollWidth > label.clientWidth + 1)
          out.push(`menu row cut: "${label.textContent?.slice(0, 20)}"`);
    const para = [
      ...document.querySelectorAll<HTMLElement>(".milkdown p"),
    ].find(shown);
    if (para) {
      const size = Number.parseFloat(getComputedStyle(para).fontSize);
      const chars = para.getBoundingClientRect().width / size;
      if (chars < 9) out.push(`document line ${chars.toFixed(1)} characters`);
    }
    return out;
  });
}

const DEVICES = [
  { name: "a phone", device: PHONE },
  { name: "a touch tablet", device: TABLET },
];
const STEPS = [
  ["Small", 0.85],
  ["Medium", 1],
  ["Large", 1.25],
  ["Extra Large", 1.5],
  ["Largest", 1.75],
] as const;

for (const { name, device } of DEVICES)
  test.describe(`on ${name}`, () => {
    test.use(device);

    for (const [step, scale] of STEPS)
      test(`at ${step}, everything takes a 44pt tap and stays on screen`, async ({
        page,
      }) => {
        await page.addInitScript(() => {
          Object.assign(window, {
            __devFs: {
              "/proj/a.md": "# A\n\nText.\n",
              "/proj/n/b.md": "# B\n",
            },
            __devPickFolder: "/proj",
            __devInvokeResults: {
              "plugin:textus-files|pick_folder": { url: "file:///proj" },
              "plugin:textus-files|begin_access": { path: "/proj" },
            },
          });
        });
        await openApp(page, {
          settings: {
            language: "en",
            uiTextScale: scale,
            uiSizeFollowsSystem: false,
          },
        });
        // The phone's layout: a phone's, and an upright tablet's at the
        // two steps past Large (phone-layout.ts).
        const phone =
          (await page.locator("html").getAttribute("data-window-chrome")) ===
          "mobile";
        await emit(page, "menu-open-folder");
        const tree = page.locator(".tree-row").first();
        await expect(tree).toBeAttached();
        if (phone && !(await tree.isVisible()))
          await page.locator(".window-bar-sidebar-toggle").tap();
        await expect(tree).toBeVisible();
        const where = `${name} at ${step}`;
        // A phone's sidebar pushes the page aside, its bar half off the
        // screen: the sidebar and the rail are what is in reach.
        await expect.soft
          .poll(
            () => smallTaps(page, phone ? ".sidebar, .activity-rail" : "body"),
            { message: `${where}: sidebar` },
          )
          .toEqual([]);
        if (!phone)
          await expect.soft
            .poll(() => offScreen(page), { message: `${where}: sidebar` })
            .toEqual([]);
        await page.getByRole("treeitem", { name: "a.md" }).tap();
        await expect(page.locator(".milkdown").first()).toBeVisible();
        await expect.soft
          .poll(() => smallTaps(page), { message: `${where}: document` })
          .toEqual([]);
        await expect.soft
          .poll(() => offScreen(page), { message: `${where}: document` })
          .toEqual([]);

        await expect.soft
          .poll(() => layoutFaults(page), { message: `${where}: document` })
          .toEqual([]);
        await page.getByRole("button", { name: "Menu", exact: true }).tap();
        await expect(page.getByRole("menuitem").first()).toBeVisible();
        await expect.soft
          .poll(() => smallTaps(page, ".context-menu"), {
            message: `${where}: menu`,
          })
          .toEqual([]);
        await expect.soft
          .poll(() => layoutFaults(page), { message: `${where}: menu` })
          .toEqual([]);
        await page.getByRole("menuitem", { name: /Settings/ }).tap();
        await expect(page.getByLabel("Search settings")).toBeVisible();
        // A tablet shows a page beside the list: General, switches and menus.
        if (!phone) {
          await page.evaluate(() =>
            window.dispatchEvent(
              new CustomEvent("textus:open-settings-page", {
                detail: { page: "general" },
              }),
            ),
          );
          await expect(
            page.getByRole("tab", { name: /General/ }),
          ).toBeVisible();
        }
        await expect.soft
          .poll(() => smallTaps(page), { message: `${where}: Settings` })
          .toEqual([]);
        await expect.soft
          .poll(() => offScreen(page), { message: `${where}: Settings` })
          .toEqual([]);
        // General's switches, long names among them.
        if (phone) await page.getByRole("button", { name: "General" }).tap();
        else
          await page
            .getByRole("tab", { name: /General/ })
            .first()
            .tap();
        await expect.soft
          .poll(() => layoutFaults(page), { message: `${where}: General` })
          .toEqual([]);
        // Common: the light-or-dark segments and the image folder's field.
        if (phone) {
          await page.locator(".settings-bar-back").tap();
          await page.getByRole("button", { name: "Common" }).tap();
        } else
          await page.evaluate(() =>
            window.dispatchEvent(
              new CustomEvent("textus:open-settings-page", {
                detail: { page: "common" },
              }),
            ),
          );
        await expect(page.getByRole("radio", { name: "Dark" })).toBeVisible();
        await expect.soft
          .poll(() => smallTaps(page), { message: `${where}: Common` })
          .toEqual([]);
      });
  });

test.describe("on a phone in Chinese", () => {
  test.use(PHONE);

  // Chinese names don't break between words (keep-all): a long one pushed
  // its switch under it.
  test("a switch stays beside a long name", async ({ page }) => {
    await openApp(page, { settings: { language: "zh" } });
    await page.getByRole("button", { name: "菜单", exact: true }).tap();
    await page.getByRole("menuitem", { name: /设置/ }).tap();
    await page.getByRole("button", { name: "通用" }).tap();
    await expect(page.locator(".settings-toggle-row").first()).toBeVisible();
    await expect.poll(() => layoutFaults(page)).toEqual([]);
  });
});
