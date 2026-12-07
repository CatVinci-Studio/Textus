import {
  canExportPdf,
  canExportWithPandoc,
  canUseWindows,
} from "../../capabilities";
import { platformName } from "../../window-chrome";
import BACKEND_DEFAULTS from "../backend-defaults.json";
import { DEFAULT_IMAGE_SUBFOLDER } from "../image-folder";
import { PDF_MARGINS, PDF_PAPERS, PDF_TEXT_SCALES } from "../settings-values";
import type { Settings } from "../settings-types";
import {
  choice,
  custom,
  derived,
  named,
  row,
  stored,
  text,
  toggle,
} from "./types";

const general = (group: string) => ({ page: "general", group });
const images = { page: "edit-img", group: "images" };
const remote = (s: Settings) => s.imageStorageMode === "image-host";
const exporting = (group: string) => ({ page: "edit-export", group });

/** Files › General (what opens and closes, then documents and disk),
 *  Images (how a picture sits and where pasted ones go) and Export (PDF,
 *  then Word and Pandoc, Pandoc's arguments under Advanced). */
export const FILES = [
  // What opens: at launch, after the last document, from the tab row's +.
  derived("restoreSessionOnStartup", BACKEND_DEFAULTS.restoreSessionOnStartup, {
    ...general("open-close"),
    title: "startupOpenLabel",
    common: "files",
    when: () => canUseWindows,
    choices: [
      { value: "session", label: "startupOpenSession" },
      { value: "start", label: "startupOpenStartPage" },
      { value: "blank", label: "startupOpenBlank" },
    ],
    value: (s) =>
      s.restoreSessionOnStartup
        ? "session"
        : s.startPageOnLaunch
          ? "start"
          : "blank",
    change: (picked) => ({
      restoreSessionOnStartup: picked === "session",
      startPageOnLaunch: picked === "start",
    }),
  }),
  stored("startPageOnLaunch", false),
  derived("closeLastToStartPage", false, {
    ...general("open-close"),
    title: "closeLastLabel",
    when: () => canUseWindows,
    choices: [
      { value: "window", label: "closeLastWindow" },
      { value: "start", label: "closeLastStartPage" },
    ],
    value: (s) => (s.closeLastToStartPage ? "start" : "window"),
    change: (picked) => ({ closeLastToStartPage: picked === "start" }),
  }),
  derived("addTabShowsStartPage", false, {
    ...general("open-close"),
    title: "addTabLabel",
    when: () => canUseWindows,
    choices: [
      { value: "blank", label: "startupOpenBlank" },
      { value: "start", label: "startupOpenStartPage" },
    ],
    value: (s) => (s.addTabShowsStartPage ? "start" : "blank"),
    change: (picked) => ({ addTabShowsStartPage: picked === "start" }),
  }),

  // How documents reach the disk - used daily, so above the rarer groups.
  // The two draft switches are here, not under Privacy: they decide what
  // survives a crash or a close.
  toggle("autosave", false, {
    ...general("files"),
    title: "autosaveLabel",
    common: "files",
  }),
  toggle("openInReadingMode", false, {
    ...general("files"),
    title: "openInReadingModeLabel",
  }),
  toggle("enableDraftRecovery", true, {
    ...general("files"),
    title: "privacyDraftRecoveryToggle",
  }),
  // Kept as drafts: only while drafts are kept at all.
  toggle("keepUnsavedOnClose", false, {
    ...general("files"),
    title: "privacyKeepUnsavedToggle",
    help: "privacyKeepUnsavedHelp",
    when: (s) => s.enableDraftRecovery,
  }),
  toggle("autoSuggestFilename", true, {
    ...general("files"),
    title: "autoSuggestFilenameLabel",
  }),
  toggle("showHiddenFiles", false, {
    ...general("files"),
    title: "showHiddenFilesLabel",
    hint: "showHiddenFilesHint",
  }),

  choice("imageAlign", "center", named("imageAlign", ["center", "left"]), {
    ...images,
    title: "imageAlignLabel",
  }),
  // One choice - this computer or an image host - and then only what that
  // choice needs; how a picture is named, wherever it goes.
  choice(
    "imageStorageMode",
    "local",
    [
      { value: "local", label: "imageStorageLocal" },
      { value: "image-host", label: "imageStorageRemote" },
    ],
    { ...images, title: "imageStorageLabel", common: "files" },
  ),
  choice(
    "imageHost",
    "picgo",
    [
      { value: "picgo", text: "PicGo / PicList" },
      { value: "smms", text: "SM.MS" },
      { value: "imgur", text: "Imgur" },
      { value: "custom", label: "imageHostCustom" },
    ],
    { ...images, title: "imageHostLabel", common: "files", when: remote },
  ),
  text("imagePicgoEndpoint", "http://127.0.0.1:36677/upload", {
    ...images,
    title: "imagePicgoEndpointLabel",
    help: "imagePicgoEndpointHint",
    input: { type: "url", placeholder: "http://127.0.0.1:36677/upload" },
    common: "files",
    when: (s) => remote(s) && s.imageHost === "picgo",
  }),
  text("imageUploadEndpoint", "", {
    ...images,
    title: "imageUploadEndpointLabel",
    help: "imageUploadEndpointHint",
    input: { type: "url", placeholder: "https://images.example.com/upload" },
    common: "files",
    when: (s) => remote(s) && s.imageHost === "custom",
  }),
  text("imageUploadUrlField", "url", {
    ...images,
    title: "imageUploadUrlFieldLabel",
    help: "imageUploadUrlFieldHint",
    input: { placeholder: "url" },
    common: "files",
    when: (s) => remote(s) && s.imageHost === "custom",
  }),
  // The host's token is the keychain's, not a setting.
  row({ ...images, custom: "imageHostToken", common: "files", when: remote }),
  custom("imageFolder", DEFAULT_IMAGE_SUBFOLDER, "imageFolder", {
    ...images,
    common: "files",
    when: (s) => !remote(s),
  }),
  choice(
    "imageNamingMode",
    "auto",
    named("imageNaming", ["auto", "original", "ask"]),
    { ...images, title: "imageNamingLabel", common: "files" },
  ),

  // No PDF export on the phone, so no group there either.
  toggle("pdfPageNumbers", false, {
    ...exporting("pdf"),
    title: "pdfPageNumbersLabel",
    when: () => canExportPdf,
  }),
  choice(
    "pdfPaper",
    "a4",
    PDF_PAPERS.map((paper) => ({
      value: paper,
      text: paper[0].toUpperCase() + paper.slice(1),
    })),
    {
      ...exporting("pdf"),
      title: "pdfPaperLabel",
      when: () => canExportPdf,
    },
  ),
  choice("pdfMargin", "normal", named("pdfMargin", PDF_MARGINS), {
    ...exporting("pdf"),
    title: "pdfMarginLabel",
    when: () => canExportPdf,
  }),
  choice(
    "pdfTextScale",
    1,
    PDF_TEXT_SCALES.map((scale) => ({
      value: scale,
      text: `${Math.round(scale * 100)}%`,
    })),
    {
      ...exporting("pdf"),
      title: "pdfTextScaleLabel",
      when: () => canExportPdf,
    },
  ),
  toggle("pdfLightColors", false, {
    ...exporting("pdf"),
    title: "pdfLightColorsLabel",
    when: () => canExportPdf && platformName() === "macos",
  }),

  custom("docxReferenceDoc", "", "exportFile", {
    ...exporting("pandoc"),
    when: () => canExportWithPandoc,
  }),
  toggle("exportToc", false, {
    ...exporting("pandoc"),
    title: "exportTocLabel",
    when: () => canExportWithPandoc,
  }),
  toggle("exportNumberHeadings", false, {
    ...exporting("pandoc"),
    title: "exportNumberHeadingsLabel",
    help: "exportNumberHeadingsHelp",
    when: () => canExportWithPandoc,
  }),
  custom("exportBibliography", "", "exportFile", {
    ...exporting("pandoc"),
    when: () => canExportWithPandoc,
  }),
  custom("exportCsl", "", "exportFile", {
    ...exporting("pandoc"),
    when: (s) => canExportWithPandoc && s.exportBibliography !== "",
  }),
  custom("pandocArgs", {}, "pandocArgs", {
    ...exporting("advanced"),
    when: () => canExportWithPandoc,
  }),
];
