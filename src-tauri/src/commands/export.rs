//! Export. `export_save_dialog` and the PDF are shared with iOS; the rest
//! needs processes, desktop webviews or a file manager. Pandoc itself is
//! the `export` crate's: the commands here hand it what the window gave.

#[cfg_attr(mobile, allow(unused_imports))]
pub(crate) use export::pandoc_options;
#[cfg_attr(mobile, allow(unused_imports))]
pub(crate) use export::pdf_page_numbers;

/// Returns the path of a working pandoc binary, or None. GUI apps launched
/// from Finder lack the shell's PATH, so the usual install locations are probed.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn detect_pandoc() -> Option<String> {
    export::pandoc::detect_pandoc().await
}

/// The first of the user's Pandoc arguments the export keeps for itself
/// (`--output`, `--from`, `--to`, an input file), or None.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub fn check_pandoc_args(args: Vec<String>) -> Option<String> {
    export::pandoc::check_pandoc_args(args)
}

/// Converts the document text to `format` via a user-installed pandoc, through
/// stdin; --resource-path lets relative images resolve. The user's arguments
/// come first, so the export's own win; none is passed through a shell.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
#[allow(clippy::too_many_arguments)]
pub async fn export_via_pandoc(
    pandoc_path: String,
    markdown: String,
    output_path: String,
    format: String,
    resource_dir: Option<String>,
    title: String,
    reference_doc: Option<String>,
    options: pandoc_options::PandocOptions,
) -> Result<(), String> {
    export::pandoc::export_via_pandoc(
        pandoc_path,
        markdown,
        output_path,
        format,
        resource_dir,
        title,
        reference_doc,
        options,
    )
    .await
}

/// Where `textus export` saves, and whether the export has taken it.
static CLI_EXPORT_TARGET: std::sync::Mutex<Option<(String, bool)>> = std::sync::Mutex::new(None);

#[cfg(desktop)]
pub(crate) fn set_cli_export_target(target: Option<String>) {
    *CLI_EXPORT_TARGET.lock().unwrap_or_else(|e| e.into_inner()) = target.map(|t| (t, false));
}

#[cfg(desktop)]
pub(crate) fn cli_export_taken() -> bool {
    CLI_EXPORT_TARGET
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .is_some_and(|(_, taken)| *taken)
}

/// The target of a `textus export` waiting for its save dialog, taken once.
fn take_cli_export_target() -> Option<String> {
    let mut target = CLI_EXPORT_TARGET.lock().unwrap_or_else(|e| e.into_inner());
    match target.as_mut() {
        Some((path, taken)) if !*taken => {
            *taken = true;
            Some(path.clone())
        }
        _ => None,
    }
}

/// Save dialog for exports, with the target format's name and extension.
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn export_save_dialog(
    window: tauri::WebviewWindow,
    default_name: String,
    filter_name: String,
    ext: String,
) -> Option<String> {
    if let Some(target) = take_cli_export_target() {
        return Some(target);
    }
    crate::dialogs::save_file(window, default_name, None, (filter_name, ext)).await
}

#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn open_pandoc_install_page(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url("https://pandoc.org/installing.html", None::<&str>)
        .map_err(|e| e.to_string())
}

/// Shows the exported file in Finder, as visible feedback for the export.
#[cfg(desktop)]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn reveal_in_dir(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    // `textus export` prints where it saved; no file manager window.
    let from_terminal = CLI_EXPORT_TARGET
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .is_some_and(|(target, _)| *target == path);
    if from_terminal {
        return Ok(());
    }
    app.opener()
        .reveal_item_in_dir(&path)
        .map_err(|e| e.to_string())
}

/// The sheet a PDF is printed on, in points: the paper, and the band left
/// at its top and bottom (the sides are the page's own padding).
#[cfg(any(desktop, target_os = "ios"))]
#[derive(serde::Deserialize, Clone, Copy, Debug)]
#[cfg_attr(test, derive(specta::Type))]
pub struct PdfSheet {
    pub width: f64,
    pub height: f64,
    /// Read on Linux only: elsewhere the pages are laid out with the band
    /// already in them.
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    pub margin: f64,
}

// macOS can't use window.print() (wry's NSPrintPanel flashes and dismisses
// itself) or NSPrintOperation (no @page margins), so WKWebView's createPDF
// renders the paginated page at 1 px = 1 pt and PDFKit cuts it into A4 sheets.
/// Writes the themed, paginated document to a PDF at `output_path`, offscreen
/// with no print dialog. Same text on every variant: it is the generated TS doc.
#[cfg(target_os = "macos")]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn export_pdf_native(
    app: tauri::AppHandle,
    html: String,
    base_dir: Option<String>,
    output_path: String,
    page_numbers: bool,
    sheet: PdfSheet,
) -> Result<(), String> {
    let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
    let target = output_path.clone();
    app.run_on_main_thread(move || {
        pdf_macos::start_pdf_export(html, base_dir, target, sheet, tx);
    })
    .map_err(|e| e.to_string())?;
    // Bounded wait so a hung render can never leave the frontend spinner stuck.
    match tokio::task::spawn_blocking(move || rx.recv_timeout(std::time::Duration::from_secs(60)))
        .await
        .map_err(|e| e.to_string())?
    {
        Ok(result) => result,
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => Err(crate::errors::error("pdfTimeout")),
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
            Err(crate::errors::error("pdfFailed"))
        }
    }?;
    add_page_numbers(output_path, page_numbers).await
}

/// Writes the themed, paginated document to a PDF at `output_path`, offscreen
/// with no print dialog. Same text on every variant: it is the generated TS doc.
#[cfg(target_os = "ios")]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn export_pdf_native(
    app: tauri::AppHandle,
    html: String,
    base_dir: Option<String>,
    output_path: String,
    page_numbers: bool,
    sheet: PdfSheet,
) -> Result<(), String> {
    // iOS's WebKit and PDFKit draw it as macOS's do, from the app's native
    // plugin (PdfExport.swift).
    let args = serde_json::json!({
        "html": html,
        "baseDir": base_dir,
        "outputPath": output_path,
        "sheet": { "width": sheet.width, "height": sheet.height },
    });
    tokio::task::spawn_blocking(move || tauri_plugin_textus_files::export_pdf(&app, args))
        .await
        .map_err(|e| e.to_string())??;
    add_page_numbers(output_path, page_numbers).await
}

/// Settings › "Page numbers in PDF": numbers the finished file's pages the
/// same way whichever webview rendered it.
#[cfg(any(target_os = "macos", target_os = "ios", windows, target_os = "linux"))]
async fn add_page_numbers(output_path: String, page_numbers: bool) -> Result<(), String> {
    if !page_numbers {
        return Ok(());
    }
    tokio::task::spawn_blocking(move || {
        pdf_page_numbers::number_pdf_file(std::path::Path::new(&output_path))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Labels of the hidden windows the Windows/Linux PDF export renders in, never
/// an editor window.
#[cfg(desktop)]
pub const PDF_EXPORT_LABEL_PREFIX: &str = "pdf-export-";

// Windows and Linux render the paginated page offscreen in a hidden window,
// loaded from a temp file since inline images can exceed a data URL's limit.
/// Writes the themed, paginated document to a PDF at `output_path`, offscreen
/// with no print dialog. Same text on every variant: it is the generated TS doc.
#[cfg(any(windows, target_os = "linux"))]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn export_pdf_native(
    app: tauri::AppHandle,
    html: String,
    _base_dir: Option<String>,
    output_path: String,
    page_numbers: bool,
    sheet: PdfSheet,
) -> Result<(), String> {
    pdf_offscreen::export(app, html, output_path.clone(), sheet).await?;
    add_page_numbers(output_path, page_numbers).await
}

// Any other desktop: none.
/// Writes the themed, paginated document to a PDF at `output_path`, offscreen
/// with no print dialog. Same text on every variant: it is the generated TS doc.
#[cfg(all(desktop, not(any(target_os = "macos", windows, target_os = "linux"))))]
#[tauri::command]
#[cfg_attr(test, specta::specta)]
pub async fn export_pdf_native(
    _app: tauri::AppHandle,
    _html: String,
    _base_dir: Option<String>,
    _output_path: String,
    _page_numbers: bool,
    _sheet: PdfSheet,
) -> Result<(), String> {
    Err(crate::errors::error("pdfUnsupported"))
}

#[cfg(any(windows, target_os = "linux"))]
mod pdf_offscreen;

#[cfg(target_os = "macos")]
mod pdf_macos;
