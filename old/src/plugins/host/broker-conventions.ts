import {
  addConventionReader,
  removeConventionReader,
} from "../contributions/convention-readers";
import { type PluginScope } from "./broker-scope";
import { withParams } from "./api-params";

/** `textus.files.registerConventionReader`: another app's folder
 *  conventions, read by the plugin from the marker file the core finds. */
export function conventionReaderHandlers(p: PluginScope) {
  return {
    "files.registerConventionReader": withParams(
      { id: "string", label: "string?", marker: "string", notes: "boolean?" },
      ({ id, label, marker, notes }) => {
        addConventionReader(`${p.id}#${id}`, label ?? id, {
          plugin: p.id,
          marker,
          notes: notes === true,
          read: (root, text, options) =>
            p.request("$conventionRead", { id, root, text }, options),
        });
      },
    ),
    "files.unregisterConventionReader": withParams(
      { id: "string" },
      ({ id }) => {
        removeConventionReader(`${p.id}#${id}`);
      },
    ),
  };
}
