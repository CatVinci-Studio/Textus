import { expect, it } from "vitest";
import { IN_DOCUMENT, zoomSheet } from "./zoom-lengths";

const Z = (n: string) => `calc(${n} * var(--content-zoom, 1))`;

it("grows a theme's document rules and leaves the root's, fonts, print and what isn't a length", () => {
  const theme = `/* 16px theme */
html { font-size: 16px; }
body, :root[data-x] { line-height: 20px }
#write { max-width: 860px; padding:30px 20px; }
#write h1::before { content: "12px"; margin: 0 0 1rem }
#write a { background: url(data:image/png;base64,AA/12px+BB) 4px 4px }
@font-face { font-family: X; src: url(x.woff2); size-adjust: 100% }
@media (min-width: 800px) { #write p { margin: 16px 0 } }
@media print { #write p { margin: 16px 0 } }
@keyframes k { to { top: 10px } }
.md-fences { border: 1px solid; border-radius: 3px }`;
  expect(zoomSheet(theme)).toBe(`/* 16px theme */
html { font-size: 16px; }
body, :root[data-x] { line-height: 20px }
#write { max-width: ${Z("860px")}; padding:${Z("30px")} ${Z("20px")}; }
#write h1::before { content: "12px"; margin: 0 0 ${Z("1rem")} }
#write a { background: url(data:image/png;base64,AA/12px+BB) ${Z("4px")} ${Z("4px")} }
@font-face { font-family: X; src: url(x.woff2); size-adjust: 100% }
@media (min-width: 800px) { #write p { margin: ${Z("16px")} 0 } }
@media print { #write p { margin: 16px 0 } }
@keyframes k { to { top: 10px } }
.md-fences { border: 1px solid; border-radius: ${Z("3px")} }`);
});

it("grows only the document's rules in CSS that may style the window too", () => {
  expect(
    zoomSheet(
      ".sidebar { width: 300px } #write p { margin: 10px }",
      IN_DOCUMENT,
    ),
  ).toBe(`.sidebar { width: 300px } #write p { margin: ${Z("10px")} }`);
});

it("leaves a sheet with nothing to grow exactly as written", () => {
  const css =
    "#write { color: red; margin: 1em } /* } */ .a::after { content: '}' }";
  expect(zoomSheet(css)).toBe(css);
});
