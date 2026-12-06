// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { onAppearance } from "./appearance";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("hears a stylesheet come or go, not a module preloaded or a script", async () => {
  const changed = vi.fn();
  const stop = onAppearance(changed);
  // A lazy module loading at idle: no change of look.
  const preload = Object.assign(document.createElement("link"), {
    rel: "modulepreload",
    href: "/assets/x.js",
  });
  document.head.append(preload, document.createElement("script"));
  await settle();
  expect(changed).not.toHaveBeenCalled();
  // A theme's sheet, and a lazy chunk's stylesheet.
  const style = document.createElement("style");
  style.textContent = "p { color: red }";
  document.head.append(style);
  await settle();
  expect(changed).toHaveBeenCalledTimes(1);
  style.textContent = "p { color: blue }";
  await settle();
  expect(changed).toHaveBeenCalledTimes(2);
  const link = Object.assign(document.createElement("link"), {
    rel: "stylesheet",
    href: "/assets/x.css",
  });
  document.head.append(link);
  await settle();
  expect(changed).toHaveBeenCalledTimes(3);
  stop();
});
