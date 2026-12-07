import { CHECK_ICON_HTML, CROSS_ICON_HTML } from "../../../ui/controls/icons";

export interface ChangePickLabels {
  take: string;
  keep: string;
}

/** The ✓ / ✕ beside a change in the text, the AI's or the writer's own. */
export function changePick(pick: {
  callId: string;
  index: number;
  /** "open", or how it was decided. */
  state: "open" | "taken" | "kept";
  labels: () => ChangePickLabels | undefined;
  decide: (take: boolean) => void;
  /** Classes of its own after the shared ones. */
  more?: string;
  style?: string;
}): HTMLElement {
  const box = document.createElement("span");
  box.className = `pending-pick pending-pick-${pick.state}${pick.more ?? ""}`;
  box.contentEditable = "false";
  box.dataset.call = pick.callId;
  box.dataset.index = String(pick.index);
  if (pick.style) box.setAttribute("style", pick.style);
  const button = (take: boolean) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = take ? "pending-pick-take" : "pending-pick-keep";
    b.innerHTML = take ? CHECK_ICON_HTML : CROSS_ICON_HTML;
    const label = pick.labels()?.[take ? "take" : "keep"] ?? "";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.setAttribute(
      "aria-pressed",
      String(pick.state === (take ? "taken" : "kept")),
    );
    // The caret stays where it was: a click here decides, it doesn't move
    // into the text.
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      pick.decide(take);
    });
    return b;
  };
  box.append(button(true), button(false));
  return box;
}
