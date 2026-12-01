// The app's product timings in one table: how long a gesture, a rest or
// a wait lasts, each with why it is that long. A timer that only waits for
// something to happen first is not a timing - it waits for the event
// instead. The editor's own (src/editor) move here with its rebuild.

// Touch and pointer gestures.

/** A finger held still this long is a long press (a context menu), not a tap. */
export const LONG_PRESS_MS = 450;
/** How long a finger holds still to lift what it is on. */
export const LIFT_HOLD_MS = 300;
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
/** How long a closing window waits at most: a wedged IPC must never keep a
 *  window from closing. */
export const FLUSH_TIMEOUT_MS = 2000;

// AI.

/** A streaming reply is drawn at most this often, however fast it comes. */
export const LIVE_MARKDOWN_FRAME_MS = 100;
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
/** How long an opening menu waits for a provider before leaving it out. */
export const MENU_PROVIDER_WAIT_MS = 500;
/** How long the document has to open in the editor before it exports. */
export const CLI_EDITOR_WAIT_MS = 15_000;

// The app.

/** The longest the sheets wait for the restore before showing what is there. */
export const RESTORE_WAIT_MS = 1000;
/** How long the window stays hidden or unfocused before memory is given back. */
export const MEMORY_IDLE_MS = 10 * 60_000;
/** How often the lit part is looked up again; cheap enough to keep the
 *  tour from watching the whole page for changes. */
export const TOUR_RECHECK_MS = 250;
