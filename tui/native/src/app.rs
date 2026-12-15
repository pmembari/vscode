use crate::editor::Document;
use crate::workspace::{Entry, SearchHit, Workspace};
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers, MouseEvent, MouseEventKind};
use std::io;
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Panel { Explorer, Search, Source, Terminal }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode { Normal, SearchInput, Commands, Editor }

pub struct App {
    pub workspace: Workspace,
    pub folder: PathBuf,
    pub entries: Vec<Entry>,
    pub selected: usize,
    pub panel: Panel,
    pub mode: Mode,
    pub docs: Vec<Document>,
    pub active: Option<usize>,
    pub search: String,
    pub results: Vec<SearchHit>,
    pub selected_result: usize,
    pub command: String,
    pub status: String,
    pub show_sidebar: bool,
    pub sidebar_width: u16,
    pub quit: bool,
    pub last_area: (u16, u16),
}

impl App {
    pub fn new(workspace: Workspace) -> io::Result<Self> {
        let entries = workspace.list(".")?;
        Ok(Self {
            workspace, folder: PathBuf::from("."), entries, selected: 0,
            panel: Panel::Explorer, mode: Mode::Normal, docs: Vec::new(), active: None,
            search: String::new(), results: Vec::new(), selected_result: 0,
            command: String::new(),
            status: String::from("Ctrl+O Explorer · Ctrl+F Search · Ctrl+P Commands · Ctrl+S Save · Ctrl+Q Exit"),
            show_sidebar: true, sidebar_width: 30, quit: false, last_area: (100, 30)
        })
    }

    pub fn document(&self) -> Option<&Document> { self.active.and_then(|i| self.docs.get(i)) }
    pub fn document_mut(&mut self) -> Option<&mut Document> { self.active.and_then(|i| self.docs.get_mut(i)) }

    pub fn refresh(&mut self) -> io::Result<()> {
        self.entries = self.workspace.list(&self.folder)?;
        self.selected = self.selected.min(self.entries.len().saturating_sub(1));
        Ok(())
    }

    pub fn open_selected(&mut self) -> io::Result<()> {
        let Some(entry) = self.entries.get(self.selected).cloned() else { return Ok(()); };
        if entry.directory {
            self.folder = entry.path;
            self.selected = 0;
            self.refresh()?;
            self.status = format!("Explorer: {}", self.folder.display());
        } else {
            self.open_file(entry.path, None)?;
        }
        Ok(())
    }

    pub fn open_file(&mut self, path: PathBuf, line: Option<usize>) -> io::Result<()> {
        let absolute = self.workspace.within(&path)?;
        let index = if let Some(i) = self.docs.iter().position(|doc| doc.path == absolute) { i }
            else {
                self.docs.push(Document::open(&self.workspace, &path)?);
                self.docs.len() - 1
            };
        self.active = Some(index);
        if let Some(line) = line {
            let doc = &mut self.docs[index];
            doc.row = line.min(doc.text.len_lines().saturating_sub(1));
            doc.column = 0;
        }
        self.mode = Mode::Editor;
        self.status = format!("Opened {}", path.display());
        Ok(())
    }

    pub fn run_search(&mut self) -> io::Result<()> {
        self.results = self.workspace.search(&self.search, 500)?;
        self.selected_result = 0;
        self.mode = Mode::Normal;
        self.status = format!("{} matching lines", self.results.len());
        Ok(())
    }

    pub fn open_result(&mut self) -> io::Result<()> {
        if let Some(hit) = self.results.get(self.selected_result).cloned() {
            self.open_file(hit.path, Some(hit.line))?;
        }
        Ok(())
    }

    pub fn parent(&mut self) -> io::Result<()> {
        if self.folder == PathBuf::from(".") { return Ok(()); }
        self.folder.pop();
        if self.folder.as_os_str().is_empty() { self.folder = PathBuf::from("."); }
        self.selected = 0;
        self.refresh()
    }

    pub fn save(&mut self) -> io::Result<()> {
        if let Some(doc) = self.document_mut() {
            doc.save()?;
            self.status = String::from("Saved file");
        }
        Ok(())
    }

    pub fn command_items() -> &'static [&'static str] {
        &["Explorer: Show Files", "Search: Find in Files", "File: Save", "File: Close Tab", "Explorer: Refresh", "View: Toggle Sidebar"]
    }

    pub fn execute_command(&mut self) -> io::Result<()> {
        let needle = self.command.to_lowercase();
        let choice = Self::command_items().iter().find(|item| item.to_lowercase().contains(&needle)).copied();
        self.mode = Mode::Normal;
        match choice {
            Some("Explorer: Show Files") => { self.panel = Panel::Explorer; self.refresh()?; }
            Some("Search: Find in Files") => { self.panel = Panel::Search; self.mode = Mode::SearchInput; }
            Some("File: Save") => self.save()?,
            Some("File: Close Tab") => {
                if let Some(i) = self.active {
                    if self.docs[i].dirty {
                        self.status = String::from("Save changes before closing the tab");
                    } else {
                        self.docs.remove(i);
                        self.active = if self.docs.is_empty() { None } else { Some(i.min(self.docs.len()-1)) };
                    }
                }
            }
            Some("Explorer: Refresh") => self.refresh()?,
            Some("View: Toggle Sidebar") => self.show_sidebar = !self.show_sidebar,
            _ => self.status = format!("No matching command: {}", self.command),
        }
        Ok(())
    }

    pub fn key(&mut self, key: KeyEvent) -> io::Result<()> {
        let ctrl = key.modifiers.contains(KeyModifiers::CONTROL);
        if ctrl && key.code == KeyCode::Char('q') { self.quit = true; return Ok(()); }
        if ctrl && key.code == KeyCode::Char('s') { return self.save(); }
        if ctrl && key.code == KeyCode::Char('o') {
            self.panel = Panel::Explorer; self.mode = Mode::Normal; return self.refresh();
        }
        if ctrl && key.code == KeyCode::Char('f') {
            self.panel = Panel::Search; self.mode = Mode::SearchInput; return Ok(());
        }
        if ctrl && key.code == KeyCode::Char('p') {
            self.mode = Mode::Commands; self.command.clear(); return Ok(());
        }
        if ctrl && key.code == KeyCode::Char('b') { self.show_sidebar = !self.show_sidebar; return Ok(()); }
        if ctrl && key.code == KeyCode::Tab {
            if let Some(i) = self.active { if !self.docs.is_empty() { self.active = Some((i + 1) % self.docs.len()); } }
            return Ok(());
        }
        match self.mode {
            Mode::SearchInput => match key.code {
                KeyCode::Enter => self.run_search()?,
                KeyCode::Backspace => { self.search.pop(); }
                KeyCode::Char(c) if !ctrl => self.search.push(c),
                KeyCode::Esc => self.mode = Mode::Normal,
                _ => {}
            }
            Mode::Commands => match key.code {
                KeyCode::Enter => self.execute_command()?,
                KeyCode::Backspace => { self.command.pop(); }
                KeyCode::Char(c) if !ctrl => self.command.push(c),
                KeyCode::Esc => self.mode = Mode::Normal,
                _ => {}
            }
            Mode::Editor => {
                let Some(doc) = self.document_mut() else { self.mode = Mode::Normal; return Ok(()); };
                match key.code {
                    KeyCode::Char(c) if !ctrl => doc.insert(&c.to_string()),
                    KeyCode::Enter => doc.insert("\n"),
                    KeyCode::Tab => doc.insert("    "),
                    KeyCode::Backspace => doc.backspace(),
                    KeyCode::Delete => doc.delete(),
                    KeyCode::Left => doc.move_cursor(-1, 0),
                    KeyCode::Right => doc.move_cursor(1, 0),
                    KeyCode::Up => doc.move_cursor(0, -1),
                    KeyCode::Down => doc.move_cursor(0, 1),
                    KeyCode::Home => doc.column = 0,
                    KeyCode::End => doc.column = doc.line_len(doc.row),
                    KeyCode::Esc => self.mode = Mode::Normal,
                    _ => {}
                }
            }
            Mode::Normal => match key.code {
                KeyCode::Enter if self.panel == Panel::Explorer => self.open_selected()?,
                KeyCode::Enter if self.panel == Panel::Search => self.open_result()?,
                KeyCode::Backspace if self.panel == Panel::Explorer => self.parent()?,
                KeyCode::Down => {
                    let bound = if self.panel == Panel::Explorer { self.entries.len() } else { self.results.len() };
                    if bound > 0 {
                        if self.panel == Panel::Explorer { self.selected = (self.selected + 1).min(bound - 1); }
                        else { self.selected_result = (self.selected_result + 1).min(bound - 1); }
                    }
                }
                KeyCode::Up => {
                    if self.panel == Panel::Explorer { self.selected = self.selected.saturating_sub(1); }
                    else { self.selected_result = self.selected_result.saturating_sub(1); }
                }
                KeyCode::Char('i') if self.active.is_some() => self.mode = Mode::Editor,
                _ => {}
            }
        }
        Ok(())
    }

    pub fn mouse(&mut self, mouse: MouseEvent) -> io::Result<()> {
        let width = self.sidebar_width;
        match mouse.kind {
            MouseEventKind::Down(crossterm::event::MouseButton::Left) => {
                if mouse.column < 5 && mouse.row >= 3 {
                    match mouse.row {
                        3..=4 => { self.panel = Panel::Explorer; self.mode = Mode::Normal; }
                        5..=6 => { self.panel = Panel::Search; self.mode = Mode::SearchInput; }
                        7..=8 => { self.panel = Panel::Source; self.mode = Mode::Normal; }
                        9..=10 => { self.panel = Panel::Terminal; self.mode = Mode::Normal; }
                        _ => {}
                    }
                } else if self.show_sidebar && mouse.column >= 5 && mouse.column < width + 5 && mouse.row >= 4 {
                    let index = (mouse.row - 4) as usize;
                    match self.panel {
                        Panel::Explorer => { self.selected = index; self.open_selected()?; }
                        Panel::Search if index == 0 => self.mode = Mode::SearchInput,
                        Panel::Search if index > 1 => {
                            self.selected_result = index - 2;
                            self.open_result()?;
                        }
                        _ => {}
                    }
                } else if let Some(doc) = self.document_mut() {
                    let y = mouse.row.saturating_sub(4) as usize;
                    let x = mouse.column.saturating_sub(width + 12) as usize;
                    doc.row = (doc.scroll + y).min(doc.text.len_lines().saturating_sub(1));
                    doc.column = x.min(doc.line_len(doc.row));
                    self.mode = Mode::Editor;
                }
            }
            MouseEventKind::ScrollDown => {
                if self.panel == Panel::Explorer { self.selected = (self.selected + 3).min(self.entries.len().saturating_sub(1)); }
                else if self.panel == Panel::Search { self.selected_result = (self.selected_result + 3).min(self.results.len().saturating_sub(1)); }
            }
            MouseEventKind::ScrollUp => {
                if self.panel == Panel::Explorer { self.selected = self.selected.saturating_sub(3); }
                else if self.panel == Panel::Search { self.selected_result = self.selected_result.saturating_sub(3); }
            }
            _ => {}
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn actual_file_open_search_edit_and_save() {
        let dir = std::env::temp_dir().join(format!(
            "native-tui-app-{}-{}", std::process::id(),
            SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
        ));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("example.rs"), "hello\nworld\n").unwrap();
        let workspace = Workspace::new(&dir).unwrap();
        let mut app = App::new(workspace).unwrap();
        app.search = String::from("world");
        app.run_search().unwrap();
        assert_eq!(app.results.len(), 1);
        app.open_result().unwrap();
        assert_eq!(app.document().unwrap().row, 1);
        app.key(KeyEvent::new(KeyCode::Char('!'), KeyModifiers::NONE)).unwrap();
        app.save().unwrap();
        assert_eq!(fs::read_to_string(dir.join("example.rs")).unwrap(), "hello\n!world\n");
        fs::remove_dir_all(dir).unwrap();
    }
}
