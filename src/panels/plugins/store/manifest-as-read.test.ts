import { expect, it } from "vitest";
import { manifestAsRead } from "./manifest-as-read";
import FILE from "./manifest-read-cases.json";

// The backend's reading of each case is in the file (Rust writes it): the
// stand-in gives the same, or e2e runs on manifests Textus never makes.
it("reads a manifest as the backend does", () => {
  FILE.cases.forEach((manifest, i) =>
    expect(
      JSON.parse(JSON.stringify(manifestAsRead(manifest))),
      manifest.id,
    ).toEqual(FILE.read[i]),
  );
});
