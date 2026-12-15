pub mod workspace;
pub mod editor;
pub mod app;
pub mod ui;
pub mod git;
pub mod terminal;

pub use app::{App, Mode, Panel};
pub use editor::Document;
pub use workspace::Workspace;

pub mod kitty;
