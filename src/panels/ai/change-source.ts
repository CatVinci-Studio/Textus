import { changeSource } from "../../editor/api";

/** Textus AI's changes to a document: an accepted proposal, a completion,
 *  a grammar fix. Told to plugins as "ai". */
export const AI_CHANGE = changeSource("ai", 2);
