// The app's product timings in one table: how long a gesture, a rest or
// a wait lasts, each with why it is that long. A timer that only waits for
// something to happen first is not a timing - it waits for the event
// instead. The editor's own (src/editor) move here with its rebuild.

// Touch and pointer gestures.

/** A finger held still this long is a hold, not a tap: it lifts what it
 *  is on (a row, a tab, a block) or opens its menu, everywhere the same.
 *  Android's own long press; iOS's is a little longer, a drag's lift a
 *  little shorter. A press let go sooner is a tap. */
export const HOLD_MS = 400;
/** How long ⌘ is held alone before the numbers show. */
export const ISLAND_NUMBERS_HOLD_MS = 500;
/** Let go this soon where it was pressed, a press only opened the list. */
export const PRESS_STRAY_MS = 300;
/** How often a row hovered on the way checks whether the pointer moved on. */
export const MENU_AIM_RECHECK_MS = 60;
/** No move for this long: the pointer has stopped on the row it is over. */
export const MENU_AIM_STILL_MS = 120;
/** However it moves, a row hovered this long takes over. */
export const MENU_AIM_MOST_MS = 1200;
/** Opened this soon after another closed, a submenu swaps in at once. */
export const SUBMENU_SWAP_MS = 400;
/** With no word from the native side of the finger (trackpad.rs), how
 *  long after the last wheel event the page lets go. A finger held still
 *  sends nothing, so shorter springs back under a paused pull. */
export const OVERSCROLL_RELEASE_MS = 450;
/** A pause between wheel events this long starts a new swipe. */
export const OVERSCROLL_NEW_SWIPE_MS = 80;
/** How long something dragged rests at a paged scroller's edge before it
 *  turns the page (a plugin's board, textus.drag). */
export const DRAG_PAGE_FLIP_MS = 600;
/** How long something dragged rests on a folded folder before it opens. */
export const FOLDER_OPEN_UNDER_DRAG_MS = 500;
/** How long the pointer stays past the window's edge before the rows
 *  leave it: a push at the edge to scroll that overshoots comes straight
 *  back, and stays the tree's drag. */
export const DRAG_OUT_LEAVE_MS = 300;
/** How long a pause ends what is typed to find a row by its name. */
export const TYPE_AHEAD_MS = 1000;

// Hover, tips and notices.

/** How long the mouse rests on a button before its tooltip shows, so
 *  crossing a toolbar on the way somewhere else shows nothing. */
export const TOOLTIP_OPEN_MS = 400;
/** How long the mouse rests on a block before its ⋮⋮ comes: shorter than
 *  a tooltip, as the grip is the way to the block, not a label for it;
 *  one passing over on its way elsewhere still brings nothing. */
export const BLOCK_TOOLS_DWELL_MS = 100;
/** After one tooltip hides, moving straight to the next button shows its
 *  tooltip at once: the user is reading the toolbar, not passing it. */
export const TOOLTIP_WARM_MS = 500;
/** How long the pointer rests on the button before the card opens, so
 *  passing over it on the way to the switch beside it shows nothing. */
export const INFO_TIP_OPEN_MS = 250;
/** How long the pointer may be off both the button and the card before a
 *  hover-opened card closes: long enough to cross the gap between them. */
export const INFO_TIP_CLOSE_MS = 160;
/** The pointer leaving an underline may be on its way to the card: it
 *  stays this long. */
export const GRAMMAR_HOVER_GRACE_MS = 150;
/** How long a note stays: long enough to read a line, or to act on one. */
export const NOTICE_MS = 4500;
/** A notice with a button stays this long: time to decide and reach it. */
export const ACTION_NOTICE_MS = 12000;
/** What a note has left once the pointer moves off it. */
export const NOTICE_AFTER_HOLD_MS = 1500;
/** How long a message stays to be joined by the next. */
export const ANNOUNCE_JOIN_MS = 1000;
/** The "remembered" line after a learning suggestion is taken goes by
 *  itself after this: one short line, read at a glance. */
export const REMEMBERED_LINE_MS = 4000;
/** How long a beat is kept to be joined: well past any entrance. */
export const BEAT_KEPT_MS = 3000;

// Typing rests: work done once the writer pauses.

/** How long typing rests before a list that searches is asked. */
export const QUICK_PICK_REST_MS = 150;
/** How long typing rests before the conversations are searched. */
export const CHAT_SEARCH_REST_MS = 200;
/** How long typing pauses before the documents are read for the text. */
export const FOLDER_SEARCH_REST_MS = 250;
// A pause, not a breath between words: shorter, a request goes out at nearly
// every word, for suggestions typed past before they come.
export const GHOST_TEXT_REST_MS = 800;
/** A paragraph is checked once typing rests this long: after the sentence, not during it. */
export const GRAMMAR_REST_MS = 1500;
/** How long a writing aid rests after a request fails. */
export const AID_FAILED_REST_MS = 30_000;
/** How long the document (or its scrolling) rests before plugins are
 *  asked again. */
export const PLUGIN_ASK_REST_MS = 400;
/** How long scrolling rests before plugins hear what is in sight. */
export const PLUGIN_VISIBLE_REST_MS = 200;
/** How long a selection must stay before plugins hear of it. */
export const PLUGIN_SELECTION_REST_MS = 150;
/** How long typing pauses before a drawn block is told its new source. */
export const PLUGIN_CODE_REST_MS = 300;

// Saving and writing down.

/** A page is at rest once it hasn't scrolled for this long: what is drawn
 *  far away is let go then (ScrollOwner.atRest), not while the reader
 *  scrolls past it. */
export const SCROLL_REST_MS = 200;
/** A document's scroll place is remembered once scrolling rests this long,
 *  not at every frame of a fling. */
export const SCROLL_PLACE_REST_MS = 300;
/** A document's zoom is kept (the new tabs' default, the window's session)
 *  once it has rested this long: a run of wheel or menu steps is saved
 *  once, at the end. A pinch is kept as it lands. */
export const ZOOM_REST_MS = 400;
/** How long typing rests before the document's change is told to the tab,
 *  as Milkdown's listener has it. */
export const TELL_REST_MS = 200;
/** Telling writes the changed block's Markdown and reads it back: tens of
 *  ms on a block of 50,000 characters, a stall on a slow machine. Typing
 *  rests this many times what it last took, up to the most; a reader who
 *  can't wait flushes (tab-editor.ts). */
export const TELL_REST_PER_COST = 8;
/** Characters of the block typed in told in a ms, on a fast machine: what
 *  the first telling is taken to cost, before one was timed. */
export const TELL_SIZE_PER_MS = 500;
export const TELL_REST_MOST_MS = 2000;
/** How long typing has to rest before a document is written back. */
export const AUTOSAVE_IDLE_MS = 2000;
/** How long an untitled draft rests, its first line alone, before it gets a
 *  file anyway: the line may be a title still being typed. */
export const UNTITLED_IDLE_MS = 30000;
/** A draft (unsaved changes kept for a crash) is written once editing rests this long... */
export const DRAFT_REST_MS = 3000;
/** ...and at least this often while it never rests. */
export const DRAFT_MAX_WAIT_MS = 30000;
/** State reported in bursts (each tab's caret, the open tabs) is written
 *  down together, this long after the burst. */
export const BATCH_WRITE_MS = 1000;
/** How long the proposals settle before they are written down: a review
 *  bar run through them writes once at the end, not at every step. */
export const PROPOSALS_WRITE_MS = 400;
/** A document's own notes are written this long after the last change:
 *  a run of edits to them is written once. */
export const NOTES_WRITE_MS = 400;
/** How long a closing window waits at most: a wedged IPC must never keep a
 *  window from closing. */
export const FLUSH_TIMEOUT_MS = 2000;

// AI.

/** A streaming reply is drawn at most this often, however fast it comes. */
export const LIVE_MARKDOWN_FRAME_MS = 100;
/** An elapsed time shown in seconds ("Thinking 12 s") is redrawn this
 *  often. */
export const ELAPSED_TICK_MS = 1000;
/** How long the document rests before the AI's library is matched
 *  against it again. */
export const LIBRARY_USE_REST_MS = 300;
/** How long typing rests before an untitled draft is named, in the
 *  background, so Save As and autosave never wait on the AI. */
export const TITLE_IDLE_MS = 4000;
/** How long a paragraph is held for its end before the sentences it has
 *  finished land as a batch (and between one batch and the next). */
export const REVEAL_HOLD_MS = 6000;
/** A pause this long after a sentence's stop: the sentence is over, though
 *  nothing follows it yet. */
export const REVEAL_IDLE_MS = 1000;
/** A picture found missing is taken as missing this long, then looked for
 *  again: it may have been written since. */
export const PICTURE_MISSING_MS = 5000;
/** How long an agent has to stop once asked before its process is ended. */
export const AGENT_STOP_GRACE_MS = 5000;
/** How long "Pause for an hour" keeps Textus AI off. */
export const TEXTUS_AI_PAUSE_MS = 60 * 60 * 1000;
/** At most one suggestion a day. */
export const LEARNING_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** How long a send waits for fresh context before using the last pushed copy.
 *  A slightly older document beats blocking on an unresponsive window. */
export const CHAT_CONTEXT_WAIT_MS = 400;

// Plugins and the backend.

/** How long an export waits for a drawing just made to have its page. */
export const EXPORT_DRAWING_WAIT_MS = 5000;
/** How long a Cut, Copy or Paste picked in the window's menu lets the page
 *  reach the clipboard (ms). */
export const CLIPBOARD_PICK_MS = 2000;
/** Three pokes on a floating view within this are a pet. */
export const FLOATING_PET_MS = 1200;
/** A load that hasn't finished by then failed (no network, a refused
 *  certificate): WebKit says nothing, the page stays blank. */
export const WEB_PAGE_LOAD_MS = 15_000;
/** How long after a key it was handed a plugin's actions are taken. */
export const PLUGIN_ACT_WITHIN_MS = 3000;
/** How long a completion source (the app's own, over the disk, or a
 *  plugin's) has to answer: later, it is called off and its group shows
 *  nothing, while the rest of the panel stands. */
export const COMPLETION_ANSWER_MS = 3000;
/** How long an opening menu waits for a provider before leaving it out. */
export const MENU_PROVIDER_WAIT_MS = 500;
/** How long the document has to open in the editor before it exports. */
export const CLI_EDITOR_WAIT_MS = 15_000;

// The app.

/** A window being resized is written down once it rests this long, and
 *  at its first change. */
export const WINDOW_RESIZE_REST_MS = 100;
/** WebKit lets every input source in again as an element takes the focus,
 *  some time after the focus event: a plugin's Roman-only input is set
 *  again this long after (engine-quirks.md, I9). */
export const INPUT_SOURCE_AFTER_FOCUS_MS = 50;

/** The longest work left for an idle moment waits for one, in an engine
 *  that says when it is idle: a window kept busy still gets it done. */
export const IDLE_WAIT_MS = 3000;
/** The longest the sheets wait for the restore before showing what is there. */
export const RESTORE_WAIT_MS = 1000;
/** How long the window stays hidden or unfocused before memory is given back. */
export const MEMORY_IDLE_MS = 10 * 60_000;
/** How often the lit part is looked up again; cheap enough to keep the
 *  tour from watching the whole page for changes. */
export const TOUR_RECHECK_MS = 250;

/** How soon before Enter a Shift press still counts as the same stroke:
 *  macOS Pinyin toggles 中/英 with a Shift tap that can overlap the Enter. */
export const SHIFT_WITH_ENTER_MS = 100;

// The playground (src/shell/playground/).

/** The playground's AI reply comes in a few characters this often, as a model's
 *  stream does, so it reads as written rather than pasted. */
export const PLAYGROUND_REVEAL_STEP_MS = 16;
/** The playground's example answers come after this long, as a model's would:
 *  the waiting state is part of what a visitor sees. */
export const PLAYGROUND_EXAMPLE_DELAY_MS = 900;

// Pictures in the editor (src/editor/images/).

/** A picture loaded this soon after it was asked for was already at hand
 *  (the engine's cache answers within a frame or two): it shows at once,
 *  with no fade. */
export const PICTURE_AT_HAND_MS = 50;

// A phone's sheet pulled down (src/ui/controls/sheet-drag.ts).

/** The finger's speed as it lets go of a sheet is read over about this
 *  long: three or four touch events, so one late event does not decide
 *  it, and short enough that a pull that slowed to a stop is not a throw. */
export const RELEASE_SPEED_OVER_MS = 60;
