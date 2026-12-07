//! The app's own key files, kept out of the page's file commands
//! (`files::own::not_a_secret`).

/// The files the app keeps keys and sign-ins in: never read or written
/// through the page's file commands.
pub(crate) const SECRET_FILES: [&str; 5] = [
    crate::auth::keys::FILE,
    crate::auth::claude::FILE,
    crate::auth::openai_codex::FILE,
    crate::auth::custom_endpoint::FILE,
    crate::plugins::files::SECRETS_FILE,
];
