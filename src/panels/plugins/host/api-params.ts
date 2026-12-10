import { isRecord } from "../../../platform/utils/is-record";
import type { Params } from "./broker-scope";
import type { Incoming } from "./rpc";

/**
 * What each plugin API call takes, declared beside its handler and checked
 * once as the call arrives, so the handler gets typed values. The checks are
 * the ones the API has always made: published plugins rely on what passes,
 * so nothing here may refuse more than a handler did by hand.
 *
 * A required kind that doesn't hold throws `<what> must be text.` (or the
 * field's own `invalid`); an optional one that doesn't becomes undefined.
 */
type Kind =
  | "string"
  | "string?"
  | "number?"
  | "boolean?"
  | "bytes"
  | "bytes?"
  | "string|bytes"
  | "string[]"
  | "unknown";

interface KindTypes {
  string: string;
  "string?": string | undefined;
  "number?": number | undefined;
  "boolean?": boolean | undefined;
  bytes: Uint8Array;
  "bytes?": Uint8Array | undefined;
  "string|bytes": string | Uint8Array;
  "string[]": string[];
  unknown: unknown;
}

/** A field whose error names something other than its key (`webview` for
 *  `id`), or says more than the kind's own words. */
interface Named {
  is: Kind;
  what?: string;
  invalid?: string;
}

/** A field that is an object of its own: optional (undefined when it isn't
 *  one), or required when `invalid` says what is wrong without it. Its
 *  fields' errors name it: `location.path`. */
interface Nested {
  object: Schema;
  invalid?: string;
}

type Field = Kind | Named | Nested;
export type Schema = { readonly [key: string]: Field };

type FieldType<F> = F extends Kind
  ? KindTypes[F]
  : F extends { is: infer K extends Kind }
    ? KindTypes[K]
    : F extends { object: infer S extends Schema; invalid: string }
      ? ParamsOf<S>
      : F extends { object: infer S extends Schema }
        ? ParamsOf<S> | undefined
        : never;

/** The values a schema's handler is given. */
export type ParamsOf<S extends Schema> = {
  -readonly [K in keyof S]: FieldType<S[K]>;
};

const text = (what: string, invalid?: string) =>
  new Error(invalid ?? `${what} must be text.`);

function readKind(
  kind: Kind,
  value: unknown,
  what: string,
  invalid?: string,
): unknown {
  switch (kind) {
    case "string":
      if (typeof value !== "string") throw text(what, invalid);
      return value;
    case "string?":
      return typeof value === "string" ? value : undefined;
    case "number?":
      return typeof value === "number" ? value : undefined;
    case "boolean?":
      return typeof value === "boolean" ? value : undefined;
    case "bytes":
      if (!(value instanceof Uint8Array))
        throw new Error(invalid ?? `${what} is bytes.`);
      return value;
    case "bytes?":
      return value instanceof Uint8Array ? value : undefined;
    case "string|bytes":
      if (value instanceof Uint8Array) return value;
      if (typeof value !== "string") throw text(what, invalid);
      return value;
    case "string[]":
      if (!Array.isArray(value))
        throw new Error(invalid ?? `${what} must be a list.`);
      return value.map((item, i) => readKind("string", item, `${what}[${i}]`));
    case "unknown":
      return value;
  }
}

function readField(field: Field, value: unknown, what: string): unknown {
  if (typeof field === "string") return readKind(field, value, what);
  if ("is" in field)
    return readKind(field.is, value, field.what ?? what, field.invalid);
  if (!isRecord(value)) {
    if (field.invalid !== undefined) throw new Error(field.invalid);
    return undefined;
  }
  return readParams(field.object, value, what);
}

/** `params` checked against `schema`, its fields in the order declared.
 *  Like the destructuring it replaces, it throws on no params at all. */
export function readParams<S extends Schema>(
  schema: S,
  params: unknown,
  parent?: string,
): ParamsOf<S> {
  const given = params as Params;
  const read: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(schema))
    read[key] = readField(field, given[key], parent ? `${parent}.${key}` : key);
  return read as ParamsOf<S>;
}

/** A handler whose params are checked against `schema` before `run` is
 *  called with them, and with what the endpoint gives besides. */
export function withParams<const S extends Schema, R>(
  schema: S,
  run: (params: ParamsOf<S>, incoming?: Incoming) => R,
): (params: Params, incoming?: Incoming) => R {
  return (params, incoming) => run(readParams(schema, params), incoming);
}
