import LANGUAGES from "./diagram-languages.json";

/** The fenced-block languages drawn as pictures: data the plugin manifest's
 *  check in Rust reads too (a plugin can't take them). Its own module: read
 *  without the diagram engine. */
export const DIAGRAM_LANGUAGES: readonly string[] = LANGUAGES;
