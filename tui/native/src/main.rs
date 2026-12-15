use crossterm::event::{self, Event, KeyEventKind};
use crossterm::terminal::{disable_raw_mode, enable_raw_mode, EnterAlternateScreen, LeaveAlternateScreen};
use crossterm::{execute, event::EnableMouseCapture, event::DisableMouseCapture};
use ratatui::backend::CrosstermBackend;
use ratatui::Terminal;
use std::io::{self, stdout};
use std::time::Duration;
use vscode_native_tui::{App, Workspace};

struct TerminalGuard;
impl Drop for TerminalGuard {
    fn drop(&mut self) {
        let _ = disable_raw_mode();
        let _ = execute!(stdout(), DisableMouseCapture, LeaveAlternateScreen);
    }
}

fn main() -> io::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|a| a == "--version") {
        println!("vscode-native-tui 0.1.0");
        return Ok(());
    }
    let root = args.first().map(String::as_str).unwrap_or(".");
    let workspace = Workspace::new(root)?;
    let mut app = App::new(workspace)?;
    enable_raw_mode()?;
    let _guard = TerminalGuard;
    execute!(stdout(), EnterAlternateScreen, EnableMouseCapture)?;
    let icons=vscode_native_tui::kitty::KittyIcons::new();
    let backend = CrosstermBackend::new(stdout());
    let mut terminal = Terminal::new(backend)?;
    let mut dirty = true;
    let mut previous_size = (0, 0);
    loop {
        let size = terminal.size()?;
        let current_size = (size.width, size.height);
        if current_size != previous_size {
            app.last_area = current_size;
            previous_size = current_size;
            dirty = true;
        }
        let sidebar = if app.show_sidebar { app.sidebar_width } else { 0 };
        let width = size.width.saturating_sub(6 + sidebar).max(10);
        if app.terminal_visible {
            app.terminal_resize(app.terminal_height.saturating_sub(1).max(2), width);
        }
        if app.poll_terminal() { dirty = true; }
        if dirty {
            terminal.draw(|frame| vscode_native_tui::ui::render(frame, &app))?;
            icons.draw(app.panel)?;
            dirty = false;
        }
        if app.quit { break; }
        if event::poll(Duration::from_millis(32))? {
            match event::read()? {
                Event::Key(key) if key.kind == KeyEventKind::Press => {
                    if let Err(error) = app.key(key) { app.status = error.to_string(); }
                }
                Event::Mouse(mouse) => {
                    if let Err(error) = app.mouse(mouse) { app.status = error.to_string(); }
                }
                Event::Paste(text) => {
                    if app.mode == vscode_native_tui::Mode::Terminal {
                        if let Some(pty) = app.terminal.as_mut() {
                            if let Err(error) = pty.paste(&text) { app.status = error.to_string(); }
                        }
                    } else if app.mode == vscode_native_tui::Mode::Editor {
                        if let Some(doc) = app.document_mut() { doc.insert(&text); }
                    } else if app.mode == vscode_native_tui::Mode::SearchInput {
                        app.search.push_str(&text);
                    } else if app.mode == vscode_native_tui::Mode::CommitInput {
                        app.commit_message.push_str(&text);
                    }
                }
                Event::Resize(_, _) => {}
                _ => {}
            }
            dirty = true;
        }
    }
    icons.clear()?;
    Ok(())
}
