import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { readParams, withParams, type ParamsOf } from "./api-params";

describe("withParams", () => {
  it("refuses a required text that isn't one, in the words str() used", () => {
    const run = vi.fn();
    const handler = withParams({ path: "string" }, run);
    expect(() => handler({})).toThrow("path must be text.");
    expect(() => handler({ path: 3 })).toThrow("path must be text.");
    expect(run).not.toHaveBeenCalled();
  });

  it("names a field by its `what`, and says a field's own `invalid`", () => {
    const named = withParams(
      { id: { is: "string", what: "webview" } },
      () => 0,
    );
    expect(() => named({ id: 1 })).toThrow("webview must be text.");
    const listed = withParams(
      { paths: { is: "string[]", invalid: "paths must be a list of files." } },
      ({ paths }) => paths,
    );
    expect(() => listed({ paths: "a.md" })).toThrow(
      "paths must be a list of files.",
    );
    expect(() => listed({ paths: ["a.md", 2] })).toThrow(
      "paths[1] must be text.",
    );
    expect(listed({ paths: ["a.md"] })).toEqual(["a.md"]);
  });

  it("makes an optional value of another type undefined, never an error", () => {
    const handler = withParams(
      { label: "string?", line: "number?", on: "boolean?", body: "bytes?" },
      (p) => p,
    );
    expect(handler({ label: 1, line: "2", on: "yes", body: "x" })).toEqual({
      label: undefined,
      line: undefined,
      on: undefined,
      body: undefined,
    });
    expect(handler({ label: "a", line: 2, on: false })).toEqual({
      label: "a",
      line: 2,
      on: false,
      body: undefined,
    });
  });

  it("passes an unknown value on as it came, and what the endpoint gives", () => {
    const value = { any: ["thing"] };
    const signal = new AbortController().signal;
    const run = vi.fn((p: { value: unknown }) => p.value);
    expect(withParams({ value: "unknown" }, run)({ value }, { signal })).toBe(
      value,
    );
    expect(run).toHaveBeenCalledWith({ value }, { signal });
  });

  it("throws on no params at all, as destructuring them did", () => {
    const handler = withParams({ path: "string?" }, (p) => p);
    expect(() => handler(undefined as never)).toThrow(TypeError);
  });

  it("checks a nested object, its errors named from its parent", () => {
    const LOCATION = {
      object: { path: "string", line: "number?" },
      invalid: "A location is { path, ... }.",
    } as const;
    const handler = withParams({ location: LOCATION }, (p) => p.location);
    expect(() => handler({ location: "a.md" })).toThrow(
      "A location is { path, ... }.",
    );
    expect(() => handler({ location: {} })).toThrow(
      "location.path must be text.",
    );
    expect(handler({ location: { path: "a.md", line: "x" } })).toEqual({
      path: "a.md",
      line: undefined,
    });
    // Without `invalid` the object is optional.
    const optional = withParams(
      { options: { object: { alias: "string?" } } },
      (p) => p.options,
    );
    expect(optional({ options: ["x"] })).toBeUndefined();
    expect(optional({ options: { alias: "A" } })).toEqual({ alias: "A" });
  });

  it("gives the handler typed params", () => {
    const schema = {
      id: "string",
      label: "string?",
      data: "string|bytes",
      paths: "string[]",
      place: { object: { path: "string" }, invalid: "no place" },
      options: { object: { line: "number?" } },
    } as const;
    expectTypeOf<ParamsOf<typeof schema>>().toEqualTypeOf<{
      id: string;
      label: string | undefined;
      data: string | Uint8Array;
      paths: string[];
      place: { path: string };
      options: { line: number | undefined } | undefined;
    }>();
    // What a handler sees, inferred from the schema it is written with.
    const handler = withParams(schema, (p) => {
      expectTypeOf(p).toEqualTypeOf<ParamsOf<typeof schema>>();
      return p.place.path;
    });
    expectTypeOf(handler).returns.toEqualTypeOf<string>();
    expectTypeOf(readParams<typeof schema>).returns.toEqualTypeOf<
      ParamsOf<typeof schema>
    >();
  });
});
