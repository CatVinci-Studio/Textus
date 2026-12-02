import { describe, expect, it } from "vitest";
import { HOST_CSP, hostDocument } from "./host-document";

const directives = () =>
  new Map(
    HOST_CSP.split(";").map((part) => {
      const [name, ...values] = part.trim().split(/\s+/);
      return [name, values] as const;
    }),
  );

describe("the plugin host's page", () => {
  it("is held to its policy", () => {
    expect(hostDocument("")).toContain(`content="${HOST_CSP}"`);
  });

  // #880: an export format draws its card through an SVG data: image on a
  // canvas, with the card's styles inline.
  it("lets an export format draw: data: and blob: pictures, inline styles", () => {
    const csp = directives();
    expect(csp.get("img-src")).toEqual(["data:", "blob:"]);
    expect(csp.get("style-src")).toEqual(["'unsafe-inline'"]);
  });

  it("reaches no network and runs no other script", () => {
    const csp = directives();
    expect(csp.get("default-src")).toEqual(["'none'"]);
    expect(csp.get("script-src")).toEqual(["'unsafe-inline'"]);
    expect(csp.has("connect-src")).toBe(false);
  });
});
