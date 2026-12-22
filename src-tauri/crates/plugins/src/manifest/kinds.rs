//! The closed sets a manifest names its kinds from, each said once here:
//! serde reads them from the manifest's text, and the window's types are
//! generated from them.

use serde::Serialize;
use serde_json::Value;

/// One of the closed sets a manifest names its kinds from: read from its
/// text by serde, so the names are said once, here.
macro_rules! kinds {
    ($(#[$doc:meta])* $name:ident { $($variant:ident = $text:literal),+ $(,)? }) => {
        $(#[$doc])*
        #[derive(Serialize, serde::Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
        #[cfg_attr(feature = "specta", derive(specta::Type))]
        pub enum $name {
            $(#[serde(rename = $text)] $variant),+
        }
        impl $name {
            /// Every one, in the order named.
            #[allow(dead_code)]
            pub const ALL: &[&str] = &[$($text),+];
            /// The one `text` names.
            #[allow(dead_code)]
            pub fn named(text: &str) -> Option<Self> {
                serde_json::from_value(Value::String(text.to_string())).ok()
            }
        }
    };
}

kinds!(
    /// Where a command is listed: the editor's context menu, the `/` menu, a
    /// file's or tab's (given its path), a view's title buttons, a floating
    /// view's right-click menu, the Plugins menu, or the tray menu.
    MenuId {
        EditorContext = "editor/context",
        EditorSlash = "editor/slash",
        FileContext = "file/context",
        TabContext = "tab/context",
        ViewTitle = "view/title",
        FloatingContext = "floating/context",
        AppPlugins = "app/plugins",
        AppTray = "app/tray",
    }
);
kinds!(
    /// A view drawn by Textus from the plugin's items, or a page of its own.
    ViewType { List = "list", Webview = "webview" }
);
kinds!(
    /// "default" opens matching files in it; "option" only offers it in
    /// the file's Open With.
    EditorPriority { Default = "default", Offered = "option" }
);
kinds!(SettingType {
    Boolean = "boolean",
    Text = "string",
    Number = "number",
    Enum = "enum",
    Color = "color",
    List = "list",
    Button = "button",
});
kinds!(
    /// Where completions are offered: in a formula, the text, both, or a
    /// code block.
    CompletionPlace { Math = "math", Text = "text", Any = "any", Code = "code" }
);
kinds!(
    /// What `![[...]]` embeds point at.
    EmbedKind { Note = "note", Heading = "heading", Block = "block" }
);
kinds!(
    /// The hover cards a plugin gives.
    HoverKind { Document = "document", Link = "link", Citation = "citation" }
);
kinds!(
    /// What a document can hold that a plugin works with, so Textus suggests
    /// it for a document that does.
    SuggestKind { Wikilinks = "wikilinks" }
);
kinds!(
    /// Where a floating view may be: on the desktop, in Textus's window, or
    /// either, as the user picks.
    FloatingPlace { Desktop = "desktop", Window = "window", Either = "either" }
);
kinds!(
    /// A code block without the box drawn round a figure.
    BlockFrame { Bare = "none" }
);
kinds!(
    /// A code block drawn at the interface's text size.
    BlockSize { Interface = "interface" }
);
kinds!(
    /// A code block as wide as the content width's text at 100% zoom.
    BlockWidth { Full = "full" }
);
kinds!(
    /// How a plugin's page takes the document's zoom (plugins/views/page-view.ts):
    /// as its root's CSS zoom, as a larger text scale, told and left to it,
    /// or not at all: a block drawn at the interface's size whatever the
    /// document's zoom and text size.
    PageZoom { Css = "css", Scale = "scale", Page = "page", Fixed = "fixed" }
);
kinds!(
    /// A Textus setting a plugin needs on to do all it does.
    RequiredSetting { RunInBackground = "runInBackground" }
);
kinds!(
    /// Where a plugin runs.
    PluginPlatform { Desktop = "desktop", Ios = "ios" }
);
