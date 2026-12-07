import {
  clearPluginColors,
  currentColors,
  setPluginColors,
} from "../../../ui/theme/plugin-colors";
import type { Scheme } from "../../../ui/theme/plugin-appearance-state";
import { type PluginScope } from "./broker-scope";
import { withParams } from "./api-params";

const SCHEMES = new Set(["light", "dark", "both"]);

/** A plugin's colours over the theme (theme/plugin-colors.ts): set and
 *  cleared with `appearance`; read by anyone, as plugin pages see them. */
export function appearanceHandlers(p: PluginScope) {
  return {
    "appearance.setColors": withParams(
      { colors: "unknown", scheme: "unknown", frameTexture: "unknown" },
      ({ colors, scheme, frameTexture }) => {
        const which = scheme ?? "both";
        if (typeof which !== "string" || !SCHEMES.has(which))
          throw new Error(`scheme is "light", "dark" or "both".`);
        return setPluginColors(
          p.id,
          colors,
          which as Scheme | "both",
          frameTexture,
        );
      },
    ),
    "appearance.clear": withParams({ id: "string" }, ({ id }) =>
      clearPluginColors(p.id, id),
    ),
    "appearance.colors": () => currentColors(),
  };
}
