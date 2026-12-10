# What to reuse

Before writing a helper, a component or a style, look here: each need below
has one place in the code, and a second copy is a review comment
(`scripts/check-duplicates.mjs` catches the long ones). If what you need is
missing, add it to that place, not beside your feature.

## Surfaces and controls

Where a surface sits, when it comes and goes and what it may hold is the
surfaces table in [design-language.md](../design/design-language.md) (5.5).
The pieces:

| Need                                                | Use                                                                                                                                                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A button that is only an icon                       | `ui/controls/IconButton.tsx` (named, with the app's Tooltip)                                                                                                                                                       |
| A menu at the pointer, or under a button            | `ui/controls/ContextMenu.tsx`; `ui/controls/useMenuButton.tsx` hangs it from a button (end-aligned, with a heading); a menu of its own: `ui/controls/useMenuOpen.ts`                                               |
| A box that floats over the page                     | the `.floating-surface` class; layers from the `--z-*` tokens (`ui/tokens/design-system.css`)                                                                                                                      |
| Closing it on a press outside or Escape             | `platform/utils/hooks/useCloseOnOutsideClick.ts` (input methods spared; `inside` for a badge or the opener)                                                                                                        |
| Placing it next to what opened it                   | `ui/controls/placement.ts` (`clampLeft`, `clampTop`, `opensBelow`), or `usePlacement` for a point                                                                                                                  |
| A dialog                                            | `ui/controls/app-dialog.tsx` (`showMessage`, `showConfirm`, `showPrompt`); a dialog of your own takes the `.close-prompt` box                                                                                      |
| A list to pick from                                 | `showQuickPick` (`ui/controls/quick-pick.tsx`)                                                                                                                                                                     |
| A note that goes by itself, a progress bar          | `showNotice`, `startProgress` (`ui/controls/notices.tsx`)                                                                                                                                                          |
| A card to act on, bottom right                      | `ui/controls/CornerToast.tsx` in a `CornerStack`                                                                                                                                                                   |
| A phone's sheet                                     | `ui/controls/Sheet.tsx` (`BottomCard` is its body)                                                                                                                                                                 |
| A select, a switch, a settings row                  | `ui/controls/Select.tsx`; `panels/settings/sections/controls.tsx`                                                                                                                                                  |
| A number typed or stepped, with its unit            | `ui/controls/NumberField.tsx`                                                                                                                                                                                      |
| A panel's top row                                   | `ui/controls/PanelHeader.tsx`                                                                                                                                                                                      |
| A "?" that explains                                 | `ui/controls/InfoTip.tsx`                                                                                                                                                                                          |
| A handle that resizes a panel                       | `ui/controls/ResizeHandle.tsx`                                                                                                                                                                                     |
| Dragging to reorder or move                         | `ui/drag/pointer-drag.ts` and `ui/drag/row.ts` (`trackDrag`, `reorderDrag`) - pointer events, never HTML drag and drop                                                                                             |
| Files dropped on the documents                      | `documentDrop` (`ui/controls/document-drop.ts`) is the contract; `shell/file-drop/` runs one drag (`fileDropOnDocuments`), `editor/file-drop/` opens room between blocks and fills it (`takeDropsIn`, `fillRooms`) |
| Items making room for a dragged one                 | `slideAside` (`ui/drag/row.ts`), or `flip` with `MAKE_ROOM` - FLIP on the settle spring; tab rows use the frame clock                                                                                              |
| A file's icon                                       | `ui/controls/file-icons.tsx` (`fileIconFor`)                                                                                                                                                                       |
| A Mac-style rubber band past a scroll end           | `ui/controls/elastic-overscroll.ts`                                                                                                                                                                                |
| Keeping the page where the reader has it, moving it | `ui/scroll/scroll-owner.ts`, the only writer of a document scroller: `change` around a whole-page change, `watchSize` for a box that resizes by itself, `goTo`/`moveTo` to go somewhere, `guard` around a focus    |
| A long press on touch                               | `ui/drag/useLongPress.ts`                                                                                                                                                                                          |
| A list rebuilt each render, as a dependency         | `platform/utils/hooks/useKeyed.ts` (one identity while its key is the same); a value an effect reads but doesn't follow: React's `useEffectEvent`                                                                  |
| Telling a screen reader                             | `announce` (`ui/controls/announce.ts`)                                                                                                                                                                             |

## Loading, platforms and plugins

| Need                                                | Use                                                                                                                                                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Loading code on first use                           | `lazyModule` (`platform/lazy/lazy-module.ts`), `lazyComponent` (`platform/lazy/lazy-component.ts`)                                                                                                                 |
| Whether this platform can do something              | a flag in `platform/capabilities.ts`, never a check of the OS                                                                                                                                                      |
| The phone layout                                    | `usePhoneLayout` (`ui/controls/usePhoneLayout.ts`)                                                                                                                                                                 |
| Calling the backend                                 | the areas in `platform/ipc.ts` ([recipes.md](recipes.md#add-a-backend-command))                                                                                                                                    |
| Telling plugins about something in the window       | `emitPluginEvent` (`panels/plugins/app-bridge.ts`), as `panels/plugins/panels-state.ts` does                                                                                                                       |
| Asking plugins in turn, the first answer wins       | `firstAnswer` (`panels/plugins/contributions/first-answer.ts`), as the paste and drop handlers do                                                                                                                  |
| Listeners, observers and timers taken down together | `Scope` (`platform/utils/scope.ts`); a plugin view's: `scopedView` (`editor/scoped-view.ts`); what is kept for a tab, let go as it closes: `forgetWithTab` (`platform/utils/tab-scope.ts`)                         |
| Letting go of what is out of sight                  | `keepLoaded` / `useKeptLoaded` (`platform/utils/kept-loaded.ts`), `onMemoryIdle` (`platform/utils/memory-idle.ts`)                                                                                                 |
| A cache                                             | `BoundedCache` (`platform/utils/bounded-cache.ts`): sized in bytes, the least recently used go first, listed in the memory table by its name, emptied when the window goes idle; never a Map with a cap of its own |

## Text, links and folders

| Need                                                        | Use                                                                                                                                                |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filtering a list as the user types (pinyin too)             | `platform/utils/list-filter.ts` (`prepareList`, `rankList`)                                                                                        |
| Folding case and accents                                    | `platform/utils/search-fold.ts`; pinyin `platform/utils/pinyin.ts`                                                                                 |
| Paths: `/`-separated, a note file, a URL or a drive path    | `platform/utils/path.ts` (`slashed`, `isNoteFile`, `noteStem`, `hasUrlScheme`, `isDrivePath`, `relativePath`)                                      |
| Reading a `[[link]]`                                        | `platform/utils/note-link.ts` (`parseNoteLink`; `WIKILINK_SOURCE` to find them in text)                                                            |
| Where a link goes, as a click takes it                      | Rust's one resolver (`commands/vault.rs`), asked through `editor/links/link-targets.ts` (batched per tick)                                         |
| Writing a link the way the folder does                      | `editor/links/link-style.ts`, `editor/links/link-write.ts` `linkToTarget`; Markdown links `editor/markdown/link-syntax.ts`                         |
| A picture's or link's target as written                     | `linkDestination` in `editor/markdown/link-syntax.ts`                                                                                              |
| A link to a file put in a document (a picture for an image) | `editor/links/link-to-file.ts` (`linkToFile`, `fileLinkSource`; `linkingDocument` for the tab to link from)                                        |
| A `#heading` or `^block` inside a note                      | `editor/markdown/link-target.ts` `headingIndex`, `editor/markdown/heading-jump.ts`                                                                 |
| Scrolling to a place in the document                        | `revealPosition` (`editor/reveal-position.ts`); a tab not yet shown takes a `setTabJump`                                                           |
| Decorations drawn per block, kept by what each edit touched | `settledInit`, `settledApply`, `settledFlush` (`editor/settled-decorations.ts`): held still under an input method composition, drawn at its commit |
| Rewriting links when a note moves                           | `editor/links/link-rewrite.ts`                                                                                                                     |
| The folder's files for a completion list                    | `folderIndex` (`panels/files/folder-index.ts`): one walk while it is fresh, shared by the `[[` and path completions                                |
| A link's or picture's path completed as it is typed         | `panels/files/path-completion.ts` (`targetItems`)                                                                                                  |
| Front matter                                                | `platform/utils/frontmatter.ts`                                                                                                                    |
| `\|` in a table cell                                        | `editor/tables/cell-pipes.ts`                                                                                                                      |
| How the folder is written, whichever app made it            | `conventions` (Rust `src-tauri/src/conventions/`, `fs.folderConventions`; plugins `files.conventions`)                                             |

## Textus AI

How a request runs is [ai-agent.md](../design/ai-agent.md); how a proposed
edit becomes decided sentences is [ai-proposals.md](../design/ai-proposals.md).
To build on it:

| Need                                       | Use                                                                                                                                                             |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Asking Textus AI from anywhere in the app  | `askAi(text, mode)` (`panels/ai/chat/ask-ai.ts`)                                                                                                                |
| A conversation on a surface                | `panels/ai/chat/ChatBody.tsx` (messages and composer, shared by the panel, Quick Ask and the chat window)                                                       |
| A conversation's state                     | `ConversationModel` (`panels/ai/chat/conversation/`): the window's by `conversationFor`, read with `useConversation`; a surface's own with `useOwnConversation` |
| The document the AI works on               | `attachedDocument` (`panels/ai/chat/conversation/document-port.ts`), attached by the editor in front                                                            |
| A proposed edit shown, decided and applied | `panels/ai/revision/` (its editor plugin and the review bar); never write the document directly                                                                 |
| Notes beside the text                      | `panels/ai/margin/`                                                                                                                                             |
| Blocks as the model sees them (`[#id]`)    | `editor/markdown/doc-blocks.ts`, `editor/markdown/doc-markdown.ts`                                                                                              |
| Streaming text in                          | `ui/motion/stream-reveal.ts`                                                                                                                                    |
| Sources as footnotes                       | `panels/ai/citations.ts`                                                                                                                                        |
| A provider and its models                  | `panels/ai/provider-catalog.ts`, Rust `crates/aicompat` (no Tauri inside)                                                                                       |
| From a plugin                              | `textus.ai.registerTool` (a tool the AI may call), `ai.state()` / `ai.onDidChangeState`                                                                         |
