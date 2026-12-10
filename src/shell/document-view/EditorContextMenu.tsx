import type { EditorRunner } from "../../editor/useEditorRunner";
import type { EditorClipboard } from "../../editor/clipboard/useEditorClipboard";
import {
  buildContextMenuItems,
  buildPhoneMoreItems,
  selectedText,
  type ContextMenuOptions,
} from "../../editor/editor-menu";
import { useLateContextItems } from "../../ui/registry/useLateContextItems";
import { ContextMenu } from "../../ui/controls/ContextMenu";
import { Presence } from "../../ui/motion/usePresence";
import type { Settings } from "../../platform/prefs/SettingsContext";
import { aiFeatures } from "../../platform/prefs/ai-features";
import type { Strings } from "../../platform/i18n/strings";
import type { ImageLocation } from "../../editor/images/missing-image";
import { useImageService } from "../../panels/ai/image-models";
import { selectImage } from "../../editor/editor-menu-images";
import type { MenuLink } from "../../editor/editor-menu-links";
import type { DrawnBlockActions } from "../../editor/drawn-block-actions";
import { blockMenuItems, type BlockMenu } from "../../editor/blocks/block-menu";
import {
  aiPresetItems,
  type AiPreset,
} from "../../panels/ai/chat/quick-ask/ai-presets";
import { useAiButtons } from "../../panels/ai/chat/quick-ask/useAiButtons";

/** Where the editor's menu is open, and on what. */
export type EditorMenuState = {
  x: number;
  y: number;
  imagePos: number | null;
  /** Where the right-clicked picture's file is. */
  imageLocation?: ImageLocation | null;
  /** The plugin's drawing right-clicked, if any. */
  drawnBlock?: DrawnBlockActions | null;
  /** The link right-clicked, if any. */
  link?: MenuLink | null;
  /** An embed's picture right-clicked. */
  picture?: HTMLImageElement | null;
  /** Opened by the phone's format bar's "More", hung from it. */
  phone?: HTMLElement;
  /** Opened from the keyboard, at the caret. */
  keyboard?: boolean;
  /** Opened by a block handle: that block's menu. */
  block?: BlockMenu;
} | null;

/** The editor's right-click menu (and the phone's "More" sheet), with the
 *  AI items its Settings switch on. */
export function EditorContextMenu({
  menu,
  run,
  t,
  settings,
  inTour,
  openAgentConversation,
  runAiPreset,
  illustrateParagraph,
  triggerCompletion,
  triggerGrammarCheck,
  clipboard,
  openTableDialog,
  own,
  onClose,
}: {
  menu: EditorMenuState;
  run: EditorRunner;
  t: Strings;
  settings: Settings;
  /** This is the tour's practice tab. */
  inTour: boolean;
  openAgentConversation: () => void;
  /** Sends a one-click action on the selection from Quick Ask. */
  runAiPreset: (preset: AiPreset) => void;
  /** Asks Textus AI for a picture for the paragraph. */
  illustrateParagraph: (at: { x: number; y: number }) => void;
  triggerCompletion: () => void;
  triggerGrammarCheck: () => void;
  clipboard: EditorClipboard;
  openTableDialog: () => void;
  /** The writer's own items: a note on the selection, and accepting or
   *  rejecting all their tracked changes. */
  own: Pick<ContextMenuOptions, "addNote" | "ownChanges">;
  onClose: () => void;
}) {
  const ai = aiFeatures(settings);
  const chat = aiFeatures(settings, inTour).chat;
  const imageService = useImageService(settings);
  const aiButtons = useAiButtons(null, null);
  const lateItems = useLateContextItems(
    "editor/context",
    menu && !menu.block && !menu.phone
      ? { path: null, selectedText: selectedText(run) }
      : null,
  );
  return (
    <Presence show={!!menu}>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          keyboard={menu.keyboard}
          anchor={menu.phone}
          items={
            menu.block
              ? blockMenuItems(run, t, menu.block, {
                  copy: () => clipboard.copyOrCut(false),
                  openTableDialog,
                })
              : (menu.phone ? buildPhoneMoreItems : buildContextMenuItems)(
                  run,
                  {
                    t,
                    lateItems,
                    imagePos: menu.imagePos,
                    imageLocation: menu.imageLocation,
                    drawnBlock: menu.drawnBlock,
                    link: menu.link,
                    picture: menu.picture,
                    // A picture is changed by asking for a new one in its place,
                    // while there is an image service.
                    pictureAddedItems:
                      ai.chat &&
                      imageService &&
                      menu.imagePos !== null &&
                      !menu.phone
                        ? [
                            {
                              label: t.changePictureWithAi,
                              onSelect: () => {
                                selectImage(run, menu.imagePos!);
                                openAgentConversation();
                              },
                            },
                          ]
                        : [],
                    // Each AI item only while its feature is on, and none while
                    // Textus AI is off. The tour's practice tab always offers Ask
                    // AI so its lessons work.
                    addedLabel: t.menuTextusAi,
                    addedItems: [
                      ...(chat && !menu.phone
                        ? [{ label: t.askAi, onSelect: openAgentConversation }]
                        : []),
                      // One click on a selection: the common asks, each
                      // sent from Quick Ask as if typed there.
                      ...(chat && !menu.phone && selectedText(run)
                        ? [
                            ...aiPresetItems(
                              aiButtons,
                              t,
                              settings.language,
                              settings.aiTranslateTo,
                              runAiPreset,
                            ),
                            "separator" as const,
                          ]
                        : []),
                      // A picture costs money: offered only while there is an
                      // image service.
                      ...(ai.chat && imageService
                        ? [
                            {
                              label: t.illustrateParagraph,
                              onSelect: () => illustrateParagraph(menu),
                            },
                          ]
                        : []),
                      ...(ai.completion
                        ? [
                            {
                              label: t.triggerCompletion,
                              onSelect: triggerCompletion,
                            },
                          ]
                        : []),
                      ...(ai.grammar
                        ? [
                            {
                              label: t.triggerGrammarCheck,
                              onSelect: triggerGrammarCheck,
                            },
                          ]
                        : []),
                    ],
                    ...clipboard,
                    ...(!settings.plainTextMenu && {
                      copyAsPlainText: undefined,
                      copyAsHtml: undefined,
                      pasteAsPlainText: undefined,
                    }),
                    openTableDialog,
                    ...own,
                  },
                )
          }
          onClose={onClose}
        />
      )}
    </Presence>
  );
}
