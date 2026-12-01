// What "==highlight==" and "^superscript^" share when saved: both wrap their
// text in a delimiter, and neither may open inside a link's or reference's
// own syntax, where its mark is plain text.
import type {
  ConstructName,
  Handle,
  ConstructNameMap,
} from "mdast-util-to-markdown";
import type { Parents } from "mdast";

/** Constructs where a span's delimiter needs no escape: it opens nothing. */
export const CONSTRUCTS_WITHOUT_SPANS: ConstructName[] = [
  "autolink",
  "destinationLiteral",
  "destinationRaw",
  "reference",
  "titleQuote",
  "titleApostrophe",
];

type HandleWithPeek = Handle & { peek?: Handle };

/** Writes a span node as `delimiter` + its text + `delimiter`, inside
 *  `construct` so its own unsafe rules apply to the text. */
export function wrappedSpan(
  construct: keyof ConstructNameMap,
  delimiter: string,
): HandleWithPeek {
  const first = delimiter[0];
  const handle: HandleWithPeek = function (node, _parent, state, info) {
    const tracker = state.createTracker(info);
    const exit = state.enter(construct);
    let value = tracker.move(delimiter);
    value += state.containerPhrasing(node as Parents, {
      ...tracker.current(),
      before: value,
      after: first,
    });
    value += tracker.move(delimiter);
    exit();
    return value;
  };
  handle.peek = () => first;
  return handle;
}
