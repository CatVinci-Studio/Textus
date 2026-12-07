import { scaledPx } from "../tokens/chrome-scale";
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { layerRoot } from "../tokens/layers";
import { Bubble, type BubbleSide } from "./Bubble";
import { Presence } from "../motion/usePresence";
import { formatCombo } from "../../platform/utils/shortcuts";
import "./Tooltip.css";
import { useTipTimer } from "./useTipTimer";
import { useKeyScope } from "../../platform/utils/keys/useKeyScope";
import { onInput } from "../../platform/utils/keys/input-modality";
import { TOOLTIP_OPEN_MS } from "../../platform/utils/timing";
import { TOOLTIP_WARM_MS } from "../../platform/utils/timing";

/** The gap between the button and its tooltip's tail. */
const GAP = 8;

let lastHiddenAt = -Infinity;
const markHidden = () => (lastHiddenAt = performance.now());
const warm = () => performance.now() - lastHiddenAt < TOOLTIP_WARM_MS;

interface TriggerProps {
  "aria-label"?: string;
  "aria-hidden"?: boolean | "true" | "false";
  "aria-describedby"?: string;
  onPointerEnter?: (e: PointerEvent<HTMLElement>) => void;
  onPointerLeave?: (e: PointerEvent<HTMLElement>) => void;
  onPointerDown?: (e: PointerEvent<HTMLElement>) => void;
  onFocus?: (e: FocusEvent<HTMLElement>) => void;
  onBlur?: (e: FocusEvent<HTMLElement>) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLElement>) => void;
}

/** The hint over an icon-only button, replacing `title`, which WebKitGTK shows
 *  late or not at all. Never on touch; never takes focus or the pointer. In a
 *  portal on <body>, so no ancestor's transform or clip traps it. */
/** A screen with no pointer that hovers: a phone's. */
const noHover = () => !!window.matchMedia?.("(any-hover: none)").matches;

/** Its text, or a line inside it, cut short ("…" or clamped). */
function isCut(el: Element): boolean {
  return [el, ...el.querySelectorAll("*")].some(
    (e) =>
      e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1,
  );
}

export function Tooltip({
  text,
  description = text,
  side = "below",
  whenCut = false,
  keys,
  children,
}: {
  text: string;
  /** What a screen reader hears instead, when the shown text repeats something
   *  the button already says (its aria-pressed state). Null for nothing. */
  description?: string | null;
  /** Where it prefers to sit; it moves to the other side when there is
   *  no room. "above" for buttons along the bottom (the composer). */
  side?: BubbleSide;
  /** Only while its text is cut short: a name read whole on hover. */
  whenCut?: boolean;
  /** The button's shortcut as stored ("mod+b"), from the user's current key
   *  settings: shown beside the text, in the platform's own symbols. The
   *  text never carries it, so a rebinding changes nothing else. */
  keys?: string;
  children: ReactElement<TriggerProps>;
}) {
  const [open, setOpenState] = useState(false);
  const shown = useRef(false);
  const anchor = useRef<HTMLElement | null>(null);
  const setOpen = useCallback(
    (next: boolean) => {
      const at = anchor.current;
      if (next && whenCut && at && !isCut(at)) return;
      if (shown.current && !next) markHidden();
      shown.current = next;
      setOpenState(next);
    },
    [whenCut],
  );
  const timerRef = useTipTimer();
  const id = useId();
  const descriptionId = `${id}description`;
  const tipId = `${id}tip`;
  const props = children.props;

  const close = useCallback(() => {
    window.clearTimeout(timerRef.current);
    setOpen(false);
  }, [setOpen, timerRef]);

  useTipDismiss(open, close, anchor);

  const hidden =
    props["aria-hidden"] === true || props["aria-hidden"] === "true";
  const describes =
    !hidden && !!description && description !== props["aria-label"];
  const describedBy =
    [props["aria-describedby"], describes && descriptionId]
      .filter(Boolean)
      .join(" ") || undefined;

  const trigger = cloneElement(children, {
    "aria-describedby": describedBy,
    onPointerEnter: (e) => {
      props.onPointerEnter?.(e);
      // iOS WebKit follows a tap with a mouse's enter, which never leaves.
      if (e.pointerType !== "mouse" || noHover()) return;
      anchor.current = e.currentTarget;
      window.clearTimeout(timerRef.current);
      if (warm()) setOpen(true);
      else
        timerRef.current = window.setTimeout(
          () => setOpen(true),
          TOOLTIP_OPEN_MS,
        );
    },
    onPointerLeave: (e) => {
      props.onPointerLeave?.(e);
      close();
    },
    // A press is the answer to the hint; the menu or state it brings
    // must not sit under it. It comes back only on the next visit.
    onPointerDown: (e) => {
      props.onPointerDown?.(e);
      window.clearTimeout(timerRef.current);
      setOpen(false);
    },
    onFocus: (e) => {
      props.onFocus?.(e);
      if (!e.currentTarget.matches(":focus-visible")) return;
      // WebKit counts a focus a tap leaves as visible; a touch screen has
      // no hover to explain anything with.
      if (noHover()) return;
      anchor.current = e.currentTarget;
      window.clearTimeout(timerRef.current);
      setOpen(true);
    },
    onBlur: (e) => {
      props.onBlur?.(e);
      close();
    },
  });

  return (
    <>
      {trigger}
      {describes &&
        createPortal(
          <span id={descriptionId} hidden>
            {description}
          </span>,
          layerRoot("select"),
        )}
      <Presence show={open}>
        {open && (
          <TooltipBubble id={tipId} anchor={anchor} side={side} keys={keys}>
            {text}
          </TooltipBubble>
        )}
      </Presence>
    </>
  );
}

function TooltipBubble({
  id,
  anchor,
  side,
  keys,
  children,
}: {
  id: string;
  anchor: RefObject<HTMLElement | null>;
  side: BubbleSide;
  keys?: string;
  children: string;
}) {
  return (
    <Bubble
      id={id}
      role="tooltip"
      className="tooltip floating-surface"
      anchor={anchor}
      side={side}
      gap={scaledPx(GAP)}
    >
      {children}
      {keys && <kbd className="tx-kbd">{formatCombo(keys)}</kbd>}
    </Bubble>
  );
}

/** Esc hides an open tip wherever the focus is (heard, not taken), but is
 *  only taken for itself when its button has focus: a layer for that
 *  Escape. A scroll that moves the button hides it too. */
function useTipDismiss(
  open: boolean,
  close: () => void,
  anchor: RefObject<HTMLElement | null>,
) {
  useKeyScope(open, {
    close,
    escapeFrom: (target) => !!target && target === anchor.current,
  });
  useEffect(() => {
    if (!open) return;
    const at = anchor.current?.getBoundingClientRect();
    const unheard = onInput(
      (input) =>
        input.kind === "keydown" && input.event.key === "Escape" && close(),
    );
    const onScroll = () => {
      const now = anchor.current?.getBoundingClientRect();
      if (now && at && now.top === at.top && now.left === at.left) return;
      close();
    };
    window.addEventListener("scroll", onScroll, true);
    return () => {
      unheard();
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, close, anchor]);
}
