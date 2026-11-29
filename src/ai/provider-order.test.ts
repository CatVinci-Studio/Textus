import { expect, it } from "vitest";
import { orderProviders } from "./provider-order";

const hosted = (id: string) => ({ id, local: false, auth: ["api_key"] });
const local = (id: string) => ({ id, local: true, auth: ["api_key"] });
const custom = (id: string) => ({ id, local: false, auth: ["custom"] });
const catalog = [
  hosted("a"),
  hosted("b"),
  hosted("c"),
  local("ollama"),
  local("magpie"),
  custom("custom"),
  custom("custom:2"),
];
const ids = (list: { id: string }[]) => list.map((e) => e.id);

it("keeps the catalog's order when nothing says what is connected", () => {
  expect(ids(orderProviders(catalog))).toEqual(ids(catalog));
});

it("puts connected hosted providers first, locals after every hosted one, custom endpoints last", () => {
  const on = new Set(["c", "ollama", "custom:2"]);
  expect(ids(orderProviders(catalog, (e) => on.has(e.id)))).toEqual([
    "c",
    "a",
    "b",
    "ollama",
    "magpie",
    "custom",
    "custom:2",
  ]);
});
