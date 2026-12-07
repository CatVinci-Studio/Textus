import { createSubscribers } from "../platform/utils/store";

// Zoom is the document's font size and column width, nothing else: every
// box is laid out at the size it is drawn, so a box read from the page
// needs no scaling. What draws beside the text (the caret, a block's
// handle) hears a change here and places itself again.

const changes = createSubscribers();
const pinches = createSubscribers();

/** The document's text was laid out at a new size. */
export const docSizeChanged = changes.publish;
export const onDocSize = changes.subscribe;

/** A pinch starts: what floats over the text (a hover card, a list) goes. */
export const pinchBegins = pinches.publish;
export const onPinchBegins = pinches.subscribe;
