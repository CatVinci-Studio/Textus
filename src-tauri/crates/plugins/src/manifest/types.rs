//! What a plugin's manifest holds once read (`read.rs` reads and checks it),
//! as the window gets it: the TypeScript types are generated from these
//! (`src/platform/bindings/plugins.ts`; `src/panels/plugins/store/manifest-types.ts`
//! names them for the window).

use serde::Serialize;
use serde_json::{Map, Value};
use std::collections::BTreeMap;

pub use super::kinds::*;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub publisher: String,
    /// Who made it, as a name to show ("CatVinci Studio"); the publisher id
    /// where there is none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author: Option<String>,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub license: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub repository: Option<String>,
    /// The Textus versions it works with: "^1.2.0", ">=1.2.0".
    pub engine: String,
    /// Where it runs. Unset, everywhere, unless it works in the background
    /// (background code, or requiring runInBackground): the desktop's only.
    pub platforms: Vec<PluginPlatform>,
    /// Its code, run in the plugin host; none for a plugin that only
    /// declares (a command running another, an agent).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub main: Option<Vec<String>>,
    /// Code its scheduled jobs run, apart from `main` and without the editor
    /// or UI; it runs only with the background permission granted.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub background: Option<String>,
    pub activation_events: Vec<String>,
    /// As the manifest names them: "files.read", "network:api.zotero.org".
    pub permissions: Vec<String>,
    pub requires: Vec<Requirement>,
    /// Does nothing without Textus AI (its tools only): where there is none
    /// (iOS), the store doesn't list it.
    pub needs_textus_ai: bool,
    /// Where the store lists it; none (or one this Textus doesn't know):
    /// under Other.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    pub contributes: Contributes,
    /// `%key%` strings, by language.
    pub l10n: BTreeMap<String, BTreeMap<String, String>>,
}

/// A Textus setting a plugin needs on to do all it does.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Requirement {
    pub setting: RequiredSetting,
    /// Why, in the plugin's words: "%needsBackground%".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct Contributes {
    pub commands: Vec<CommandContribution>,
    pub keybindings: Vec<KeybindingContribution>,
    pub menus: BTreeMap<MenuId, Vec<MenuContribution>>,
    pub sidebar_tabs: Vec<SidebarTabContribution>,
    pub views: Vec<ViewContribution>,
    pub custom_editors: Vec<CustomEditorContribution>,
    pub document_types: Vec<DocumentTypeContribution>,
    pub folder_documents: Vec<FolderDocumentContribution>,
    pub text_files: Vec<TextFileContribution>,
    pub file_icon_themes: Vec<FileIconThemeContribution>,
    pub settings: Vec<SettingContribution>,
    /// A page of its own in Settings, a webview.
    pub settings_page: Option<SettingsPage>,
    pub ai_tools: Vec<AiToolContribution>,
    pub completions: Vec<CompletionContribution>,
    pub embeds: Vec<EmbedContribution>,
    pub hovers: Vec<HoverKind>,
    pub links: Vec<LinkContribution>,
    pub status_items: Vec<StatusItemContribution>,
    pub code_blocks: Vec<CodeBlockContribution>,
    pub code_languages: Vec<CodeLanguageContribution>,
    pub floating_views: Vec<FloatingViewContribution>,
    pub agents: Vec<AgentContribution>,
    /// Suggested, once, for a document with these.
    pub suggest_for: Vec<SuggestKind>,
    /// The `/` menu lists Textus's own blocks while this plugin is on.
    pub block_menu: bool,
    pub snippets: Vec<SnippetContribution>,
    pub walkthroughs: Vec<WalkthroughContribution>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct CommandContribution {
    pub command: String,
    pub title: String,
    /// Runs one of Textus's commands with these arguments, at once and with
    /// no code of the plugin's: what a / item or a key must do before the
    /// next key comes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runs: Option<TextusRun>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct TextusRun {
    pub command: String,
    pub args: Vec<Value>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct KeybindingContribution {
    pub command: String,
    /// As Settings writes combos: "mod+shift+k".
    pub key: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct MenuContribution {
    pub command: String,
    /// "editorHasSelection", "fileExtension == .pdf".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub when: Option<String>,
    /// For "view/title": an icon (one of the app's, or an SVG of the
    /// plugin's) in place of the title.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

/// A view is drawn by Textus from the plugin's items ("list"), or is a page
/// of the plugin's own ("webview").
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct SidebarTabContribution {
    pub id: String,
    pub title: String,
    pub r#type: ViewType,
    /// An SVG in the plugin's folder, drawn in the current text colour.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

/// A view the plugin opens in a tab of its own.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct ViewContribution {
    pub id: String,
    pub title: String,
    pub r#type: ViewType,
    /// "page": its tab zooms, the page told the zoom to draw by itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zoom: Option<PageZoom>,
}

/// A file type the plugin opens in a tab.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct CustomEditorContribution {
    pub view_type: String,
    pub display_name: String,
    /// Glob-like file name patterns: "*.pdf", "*.kanban.md".
    pub filename_patterns: Vec<String>,
    /// Front matter keys that make a Markdown document the plugin's.
    pub front_matter: Vec<String>,
    pub priority: EditorPriority,
    /// "page": its tab zooms, the page told the zoom to draw by itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zoom: Option<PageZoom>,
}

/// Files opened as documents in the editor: `keep`, what of their syntax
/// stays as written (editor/markdown/verbatim-rules.ts).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct DocumentTypeContribution {
    pub extensions: Vec<String>,
    pub keep: Option<VerbatimRules>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct VerbatimRules {
    pub block_starts: Vec<String>,
    pub braces: bool,
    pub jsx: bool,
}

/// A folder with this extension opened as one document: the first of
/// `documents` found in it.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct FolderDocumentContribution {
    pub extension: String,
    pub documents: Vec<String>,
}

/// A file type opened as plain text in the source editor, coloured as
/// `language` (a fence's name).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct TextFileContribution {
    pub extensions: Vec<String>,
    pub language: Option<String>,
}

/// A code language coloured from a grammar file of the plugin's.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct CodeLanguageContribution {
    pub id: String,
    pub aliases: Vec<String>,
    /// The grammar's JSON file, inside the plugin.
    pub path: String,
}

/// A set of icons for the files and folders listed; `path` is its JSON.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct FileIconThemeContribution {
    pub id: String,
    pub label: String,
    pub path: String,
}

/// A setting's default: by its type.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(untagged)]
pub enum SettingDefault {
    Bool(bool),
    Number(f64),
    Text(String),
    List(Vec<String>),
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct SettingContribution {
    pub key: String,
    pub r#type: SettingType,
    /// None for a "button"; a "#rrggbb" for a "color", strings for a "list".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default: Option<SettingDefault>,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// A heading the setting goes under; the ones after it share it until
    /// another is named.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// Shown only while another setting is so: "legend", "!legend",
    /// "style == dark".
    #[serde(skip_serializing_if = "Option::is_none")]
    pub when: Option<String>,
    /// For "enum": the values, and what each is called.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<SettingOption>>,
    /// For "string": several lines, in a box under its title.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub multiline: Option<bool>,
    /// For "number": the least and most it takes.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    /// For "button": the command it runs.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct SettingOption {
    pub value: String,
    pub label: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct SettingsPage {
    pub title: String,
}

/// A tool the plugin gives Textus AI: what the model is told and its
/// arguments as a JSON schema.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct AiToolContribution {
    pub name: String,
    pub description: String,
    pub parameters: Map<String, Value>,
}

/// Where a plugin suggests completions as you type ("math", "text", "any"
/// or "code"), once the words before the caret match `pattern`.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct CompletionContribution {
    pub id: String,
    pub r#where: CompletionPlace,
    /// Anchored at the caret; its last capture group is the query.
    pub pattern: String,
    /// The panel group's heading; the plugin's name without it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

/// `![[...]]` embeds whose content the plugin gives as Markdown; `targets`
/// among "note", "heading", "block".
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct EmbedContribution {
    pub id: String,
    pub targets: Vec<EmbedKind>,
}

/// Links a plugin opens on Ctrl/Cmd+click instead of the browser.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct LinkContribution {
    pub pattern: String,
    pub command: String,
}

/// A status in the window bar shown from the manifest, before the plugin's
/// code starts.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct StatusItemContribution {
    pub id: String,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tooltip: Option<String>,
    /// One of its contributes.commands, run on click.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
}

/// Code blocks of a language the plugin draws in the document.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct CodeBlockContribution {
    pub language: String,
    /// What the block is called where Textus names it ("Task query").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// "none": the block sits on the page without a figure's box.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub frame: Option<BlockFrame>,
    /// "interface": drawn at the interface's text size.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<BlockSize>,
    /// "scale": the document's zoom as a larger text scale, not the
    /// page root's CSS zoom ("css", the default); "fixed": at the
    /// interface's size, out of the document's zoom.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub zoom: Option<PageZoom>,
    /// "full": as wide as the text the reader's content width gives at
    /// 100% zoom (Full: the editor less its margins), whatever the zoom.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<BlockWidth>,
}

/// A small page of the plugin's that floats; `place`: "desktop", "window"
/// or "either"; its size in points.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct FloatingViewContribution {
    pub id: String,
    pub title: String,
    pub width: u32,
    pub height: u32,
    pub place: FloatingPlace,
}

/// An AI agent on the user's computer that Textus AI's panel can talk to.
/// `{pluginDir}` in `args` and `env` is the plugin's own folder.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[serde(rename_all = "camelCase")]
pub struct AgentContribution {
    pub id: String,
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
    pub env: BTreeMap<String, String>,
    /// How to install it and sign in, shown when it can't start.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub setup: Option<String>,
    /// The provider whose models it runs ("anthropic", "openai").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    /// Its mode that asks before each change, where its names don't say.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ask_mode: Option<String>,
    /// The sign-in method Textus may run for it; "" for none. Unset: one it
    /// runs itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sign_in: Option<String>,
}

/// Markdown the `/` menu puts in at the caret (`$0` where it lands).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct SnippetContribution {
    pub label: String,
    pub body: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keywords: Option<String>,
}

/// Steps for after it is installed, on its page in Settings.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct WalkthroughContribution {
    pub title: String,
    pub steps: Vec<WalkthroughStep>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct WalkthroughStep {
    pub title: String,
    pub description: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
}
