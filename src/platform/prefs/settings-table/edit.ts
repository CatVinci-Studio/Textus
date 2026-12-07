import { isMobileApp } from "../../capabilities";
import { isPhoneLayout } from "../../phone-layout";
import { DEFAULT_SHORTCUTS } from "../shortcut-defaults";
import {
  COLOR_SWATCH_MODES,
  DIAGRAM_ENGINES,
  SINGLE_NEWLINE_MODES,
  SINGLE_TILDE_MODES,
} from "../settings-values";
import { choice, derived, named, row, stored, toggle } from "./types";

const text = (group: string) => ({ page: "edit-text", group });

/** Editing › Document: how typing helps, what the document draws, the tools
 *  around it, and the rare Markdown details under Advanced. The view a
 *  window is in and Typewriter Mode are a window's state, not a preference:
 *  they stay in the View menu, the shortcuts and the command palette. Then
 *  the Shortcuts page. */
export const EDIT = [
  toggle("autoCloseBrackets", true, {
    ...text("typing"),
    title: "autoCloseBracketsLabel",
  }),
  toggle("autoCloseMarks", true, {
    ...text("typing"),
    title: "autoCloseMarksLabel",
  }),
  toggle("codeEnterTwiceLeaves", true, {
    ...text("typing"),
    title: "codeEnterTwiceLeavesLabel",
    hint: "codeEnterTwiceLeavesHint",
  }),
  toggle("smoothCaret", false, {
    ...text("typing"),
    title: "smoothCaretLabel",
    when: () => !isMobileApp,
  }),

  toggle("enableMath", true, {
    ...text("display"),
    title: "enableMathLabel",
  }),
  toggle("enableMermaid", true, {
    ...text("display"),
    title: "enableMermaidLabel",
  }),
  toggle("codeLineNumbers", false, {
    ...text("display"),
    title: "codeLineNumbersLabel",
  }),
  choice("embedDisplay", "expand", named("embedDisplay", ["expand", "card"]), {
    ...text("display"),
    title: "embedDisplayLabel",
  }),
  choice("colorSwatches", "off", named("colorSwatches", COLOR_SWATCH_MODES), {
    ...text("display"),
    title: "colorSwatchesLabel",
  }),

  // Where the format bar is, or that it is hidden: two settings, one list.
  derived("formatBar", true, {
    ...text("tools"),
    title: "menuFormatBar",
    common: "edit",
    choices: named("menuFormatBar", ["top", "left", "right", "hidden"]),
    value: (s) => (s.formatBar ? s.formatBarSide : "hidden"),
    change: (side) =>
      side === "hidden"
        ? { formatBar: false }
        : { formatBar: true, formatBarSide: side },
  }),
  stored("formatBarSide", "top", ["top", "left", "right"]),
  toggle("zoomTogether", false, {
    ...text("tools"),
    title: "zoomTogetherLabel",
    help: "zoomTogetherHint",
  }),

  // Rarely changed: Markdown's two ambiguous marks, how the menu pastes,
  // which engine draws diagrams.
  choice("singleTilde", "subscript", named("singleTilde", SINGLE_TILDE_MODES), {
    ...text("advanced"),
    title: "singleTildeLabel",
  }),
  choice(
    "singleNewline",
    "join",
    named("singleNewline", SINGLE_NEWLINE_MODES),
    {
      ...text("advanced"),
      title: "singleNewlineLabel",
    },
  ),
  toggle("plainTextMenu", false, {
    ...text("advanced"),
    title: "plainTextMenuLabel",
  }),
  choice("diagramEngine", "mermaid", named("diagramEngine", DIAGRAM_ENGINES), {
    ...text("advanced"),
    title: "diagramEngineLabel",
    help: "diagramEngineHint",
    when: (s) => s.enableMermaid,
  }),
  stored("typewriterMode", false),
  stored("viewMode", "rich", ["rich", "source", "split"]),
  stored("zenMode", false),

  row({
    page: "shortcuts",
    group: "keys",
    custom: "shortcuts",
    // A phone has no keyboard to bind shortcuts on; a tablet may.
    when: () => !isPhoneLayout(),
  }),
  stored("shortcuts", DEFAULT_SHORTCUTS),
  stored("commandShortcuts", {}),
];
