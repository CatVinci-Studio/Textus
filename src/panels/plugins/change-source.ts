import { changeSource } from "../../editor/api";

/** A change a plugin makes through its API. Told to plugins as "plugin". */
export const PLUGIN_CHANGE = changeSource("plugin", 1);
