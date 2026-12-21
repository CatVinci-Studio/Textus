import { canUseWindows } from "../../capabilities";
import { LANGS, LANG_NAMES } from "../../i18n/langs";
import { isPhoneLayout } from "../../phone-layout";
import { appDrawsWindowFrame } from "../../window-chrome";
import {
  CORNERS,
  DOC_LETTER_SPACINGS,
  DOC_LINE_SPACINGS,
  DOC_TEXT_SIZES,
  SIDEBAR_TEXT_SIZES,
  SIDEBAR_TOPS,
  THEME_MODES,
} from "../settings-values";
import { choice, custom, named, row, stored, toggle } from "./types";

const basics = (group: string) => ({ page: "look-basic", group });

/** Appearance: the language, the theme and sizes; the document's text; the
 *  window's layout. Then the Themes page, and what the look keeps. */
export const LOOK = [
  choice(
    "language",
    "en",
    // Each named in itself: a user who can't read the current one still
    // finds theirs.
    LANGS.map((lang) => ({ value: lang, text: LANG_NAMES[lang] })),
    { ...basics("theme-size"), title: "languageLabel", common: "look" },
  ),
  stored("languageChosen", false),
  // Light or dark, and the editor's theme: one component, two rows.
  custom("theme", "system", "theme", {
    ...basics("theme-size"),
    title: "appearanceModeLabel",
    choices: named("appearance", THEME_MODES),
    common: "look",
  }),
  stored("themeId", "default"),
  stored("userThemes", []),
  // The store has a page of its own; the picker above only chooses.
  row({
    ...basics("theme-size"),
    title: "themesBrowseLink",
    link: "look-themes",
  }),
  custom("uiTextScale", 1, "interfaceSize", {
    ...basics("theme-size"),
    common: "look",
  }),
  stored("uiSizeFollowsSystem", true),
  choice("sidebarText", "smaller", named("sidebarText", SIDEBAR_TEXT_SIZES), {
    ...basics("theme-size"),
    title: "sidebarTextLabel",
    // A phone's lists are at the interface's size already.
    when: () => !isPhoneLayout(),
  }),
  custom("fileIconTheme", "", "fileIconTheme", basics("theme-size")),

  // Size, line spacing, font and letter spacing: one fold.
  custom("docTextSize", "auto", "docText", {
    ...basics("text"),
    title: "docTextSizeLabel",
    choices: DOC_TEXT_SIZES.map((size) =>
      size === "auto"
        ? { value: size, label: "docTextSizeAuto" as const }
        : { value: size, text: `${size} px` },
    ),
  }),
  stored("docLineSpacing", "auto", DOC_LINE_SPACINGS),
  stored("docFont", ""),
  stored("docLetterSpacing", "auto", DOC_LETTER_SPACINGS),
  stored("docLetterSpacingBy", 1),
  choice(
    "contentWidth",
    "auto",
    named("contentWidth", ["auto", "standard", "full"]),
    { ...basics("text"), title: "contentWidthLabel", common: "look" },
  ),
  toggle("firstLineIndent", false, {
    ...basics("text"),
    title: "firstLineIndentLabel",
  }),

  choice("layout", "islands", named("layout", ["islands", "classic"]), {
    ...basics("window"),
    title: "layoutLabel",
  }),
  choice("corners", "round", named("corners", CORNERS), {
    ...basics("window"),
    title: "cornersLabel",
  }),
  toggle("glass", true, { ...basics("window"), title: "glassLabel" }),
  toggle("activityRail", true, {
    ...basics("window"),
    title: "activityRailLabel",
  }),
  choice("sidebarTop", "tabs", named("sidebarTop", SIDEBAR_TOPS), {
    ...basics("window"),
    title: "sidebarTopLabel",
    when: (settings) => settings.activityRail && !isPhoneLayout(),
  }),
  toggle("titleRowShown", false, {
    ...basics("window"),
    title: "titleRowLabel",
    when: () => canUseWindows,
  }),
  toggle("menuBarShown", false, {
    ...basics("window"),
    title: "menuBarLabel",
    when: () => appDrawsWindowFrame,
  }),
  toggle("plainFrame", false, {
    ...basics("window"),
    title: "plainFrameLabel",
  }),
  // The look of earlier versions: several settings behind one switch.
  row({
    ...basics("window"),
    custom: "classicLook",
    when: () => canUseWindows,
  }),
  stored("lookBeforeClassic", null),
  stored("activityRailHidden", []),
  stored("activityRailPinned", []),
  stored("activityRailOrder", []),
  stored("customCss", ""),
  stored("zoom", 1),

  row({ page: "look-themes", group: "store", custom: "themeStore" }),
];
