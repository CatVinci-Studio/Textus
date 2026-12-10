//! Textus's export, without the app: finding and running a pandoc the user
//! installed (`pandoc`), what each format is given (`pandoc_options`,
//! `formats`), the table fix an ODT needs (`odt_tables`) and page numbers
//! on a finished PDF (`pdf_page_numbers`). Printing the PDF itself needs a
//! web view, which is the app's.

pub mod cli_target;
#[cfg(desktop)]
pub mod formats;
pub mod image_host;
#[cfg(desktop)]
pub mod odt_tables;
pub mod pandoc;
pub mod pandoc_options;
pub mod pdf_page_numbers;
