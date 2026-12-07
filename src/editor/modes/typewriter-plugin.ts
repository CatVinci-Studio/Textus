import { onInput } from "../../platform/utils/keys/input-modality";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import { $prose } from "@milkdown/kit/utils";
import type { EditorView } from "@milkdown/kit/prose/view";
import { ownerOf } from "../../ui/scroll/scroll-owner";

/**
 * Transaction meta for an edit made by pointing rather than typing (ticking
 * a task's box): it leaves the caret, so recentring would scroll away.
 */
export const TYPEWRITER_HOLD = "typewriterHold";

const typewriterKey = new PluginKey<boolean>("typewriter");

/** Each view's typewriter, while on: it puts the caret's line at the
 *  middle, so the view's own following (editor-scroll.ts) stands aside. */
const centring = new WeakMap<EditorView, () => boolean>();

/** Whether `view`'s caret is kept at the middle by typewriter mode. */
export function centresCaret(view: EditorView): boolean {
  return centring.get(view)?.() ?? false;
}

/**
 * Typewriter scrolling: keeps the cursor's line near the vertical centre of
 * the scroll container. Needs enough content padding for the first and last
 * lines to reach it.
 */
export function createTypewriterPlugin(options: { enabled: () => boolean }) {
  return $prose(
    () =>
      new Plugin<boolean>({
        key: typewriterKey,
        state: {
          init: () => false,
          apply: (tr) => tr.getMeta(TYPEWRITER_HOLD) === true,
        },
        view(editorView) {
          // Centres the caret line's middle, not its top, which sat half a line high.
          const center = (view: typeof editorView) => {
            const owner = ownerOf(view.dom);
            if (!owner || view.dom.offsetParent === null) return;
            // Glides there; the next key retargets from wherever it is.
            owner.goTo(view.coordsAtPos(view.state.selection.head), "center", {
              glide: "--dur-base",
            });
          };
          centring.set(editorView, options.enabled);
          let wasEnabled = options.enabled();
          // A resized window moves the middle; turning the mode on centres
          // straight away instead of waiting for the next keystroke.
          const onResize = () => {
            if (options.enabled() && !editorView.composing) center(editorView);
          };
          window.addEventListener("resize", onResize);
          // A caret placed with the mouse or a finger stays where it was put, as in
          // Typora; the next key centres it. Centring while the button was down
          // scrolled text under the pointer and a drag ran away. Cleared by any key
          // or a press outside the document.
          let pointerPlaced = false;
          const onKey = () => {
            pointerPlaced = false;
          };
          // As the window's input hub hears them (input-modality.ts).
          const unheard = onInput((input) => {
            if (input.kind === "keydown") onKey();
            else if (input.kind === "pointer")
              pointerPlaced =
                input.event.target instanceof Node &&
                editorView.dom.contains(input.event.target);
          });
          // A phone's keyboard may type without a usable keydown.
          editorView.dom.addEventListener("beforeinput", onKey);
          return {
            update(view, prevState) {
              const enabled = options.enabled();
              const justEnabled = enabled && !wasEnabled;
              wasEnabled = enabled;
              if (!enabled) return;
              if (view.composing) return;
              if (typewriterKey.getState(view.state)) return;
              if (!justEnabled && view.state.doc === prevState.doc) {
                if (view.state.selection.eq(prevState.selection)) return;
                if (pointerPlaced) return;
              }
              center(view);
            },
            destroy() {
              centring.delete(editorView);
              window.removeEventListener("resize", onResize);
              unheard();
              editorView.dom.removeEventListener("beforeinput", onKey);
            },
          };
        },
      }),
  );
}
