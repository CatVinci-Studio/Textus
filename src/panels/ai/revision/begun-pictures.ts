import {
  cleanAlt,
  generatedImageSrc,
  notePictureSize,
} from "./generated-images";

/** The src of a picture line the model writes into new text, as in
 *  `![alt](textus-picture:16:9 what it shows)`. Keep in step with the backend. */
const PICTURE_LINE = "textus-picture:";

/** The picture begun for each picture line, by call, announced before the
 *  line arrives. Only the latest calls are kept. */
const begun = new Map<string, Map<string, string>>();
const BEGUN_CALLS = 32;

/** A picture line of a streaming propose_edit stands for picture `id`. */
export function noteBegunPicture(
  callId: string,
  line: string,
  id: string,
  size: { width: number; height: number },
): void {
  notePictureSize(id, size);
  let lines = begun.get(callId);
  if (!lines) {
    lines = new Map();
    begun.set(callId, lines);
    for (const old of begun.keys()) {
      if (begun.size <= BEGUN_CALLS) break;
      begun.delete(old);
    }
  }
  lines.set(line, id);
}

/** A streaming propose_edit's text so far, each picture line as its
 *  picture; a line not begun or still being written is left out. */
export function withBegunPictures(callId: string, text: string): string {
  if (!text.includes("!")) return text;
  const ids = begun.get(callId);
  const lines = text.split("\n");
  return lines
    .flatMap((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("![") && trimmed.includes(`](${PICTURE_LINE}`)) {
        const id = ids?.get(trimmed);
        if (!id) return [];
        const alt = cleanAlt(trimmed.slice(2, trimmed.indexOf("](")));
        return [`![${alt}](${generatedImageSrc(id)})`];
      }
      // The last line may be a picture line still being written.
      const last = i === lines.length - 1;
      if (last && trimmed.startsWith("!") && !trimmed.endsWith(")")) return [];
      return [line];
    })
    .join("\n");
}
