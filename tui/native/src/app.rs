use crate::editor::Document;
use crate::git::{GitService, GitStatus};
use crate::terminal::TerminalSession;
use crate::workspace::{Entry, SearchHit, Workspace};
use crossterm::event::{KeyCode, KeyEvent, KeyModifiers, MouseEvent, MouseEventKind};
use std::collections::HashSet;
use std::io;
use std::path::PathBuf;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Panel { Explorer, Search, Source, Terminal }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode { Normal, SearchInput, Commands, Editor, Terminal, CommitInput }

#[derive(Debug, Clone)]
pub struct TreeRow { pub entry: Entry, pub depth: usize, pub expanded: bool }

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
    pub tree: Vec<TreeRow>,
    pub expanded: HashSet<PathBuf>,
    pub git: Option<GitService>,
    pub git_status: GitStatus,
    pub selected_git: usize,
    pub sidebar_scroll: usize,
    pub git_preview: String,
    pub commit_message: String,
    pub terminal: Option<TerminalSession>,
    pub terminal_visible: bool,
}

impl App {
    pub fn new(workspace: Workspace) -> io::Result<Self> {
        let entries = workspace.list(".")?;
        let git = GitService::new(workspace.root()).ok();
        let git_status = git.as_ref().and_then(|service| service.status().ok()).unwrap_or_default();
        let mut app = Self {
            workspace, folder: PathBuf::from("."), entries, selected: 0,
            panel: Panel::Explorer, mode: Mode::Normal, docs: Vec::new(), active: None,
            search: String::new(), results: Vec::new(), selected_result: 0,
            command: String::new(),
            status: String::from("Ctrl+O Explorer · Ctrl+F Search · Ctrl+P Commands · Ctrl+S Save · Ctrl+Q Exit"),
            show_sidebar: true, sidebar_width: 30, quit: false, last_area: (100, 30),
            tree: Vec::new(), expanded: HashSet::new(), git, git_status,
            selected_git:0, sidebar_scroll:0, git_preview:String::new(), commit_message:String::new(),
            terminal:None,terminal_visible:false,
        };
        app.rebuild_tree()?;
        Ok(app)
    }

    pub fn document(&self) -> Option<&Document> { self.active.and_then(|i| self.docs.get(i)) }
    pub fn document_mut(&mut self) -> Option<&mut Document> { self.active.and_then(|i| self.docs.get_mut(i)) }

    pub fn refresh(&mut self) -> io::Result<()> {
        self.entries = self.workspace.list(&self.folder)?;
        self.rebuild_tree()
    }
    pub fn rebuild_tree(&mut self)->io::Result<()> {
        let mut rows=Vec::new();
        self.extend_tree(std::path::Path::new("."),0,&mut rows)?;
        self.tree=rows;
        self.selected=self.selected.min(self.tree.len().saturating_sub(1));
        self.sidebar_scroll=self.sidebar_scroll.min(self.selected);
        Ok(())
    }
    fn extend_tree(&self,dir:&std::path::Path,depth:usize,rows:&mut Vec<TreeRow>)->io::Result<()> {
        if depth>16 || rows.len()>=2000 { return Ok(()); }
        for entry in self.workspace.list(dir)? {
            if rows.len()>=2000 { break; }
            let expanded=entry.directory && self.expanded.contains(&entry.path);
            let dir_path=entry.path.clone();
            rows.push(TreeRow{entry,depth,expanded});
            if expanded { self.extend_tree(&dir_path,depth+1,rows)?; }
        }
        Ok(())
    }
    pub fn toggle_tree(&mut self)->io::Result<()>{
        if let Some(row)=self.tree.get(self.selected).cloned(){
            if row.entry.directory {
                if !self.expanded.insert(row.entry.path.clone()) { self.expanded.remove(&row.entry.path); }
                self.rebuild_tree()?;
            } else {self.open_file(row.entry.path,None)?;}
        }
        Ok(())
    }
    pub fn refresh_git(&mut self)->io::Result<()>{
        if let Some(git)=&self.git {
            self.git_status=git.status()?;
            self.selected_git=self.selected_git.min(self.git_status.files.len().saturating_sub(1));
        }
        Ok(())
    }
    pub fn menu_click(&mut self,column:u16)->io::Result<()>{
        const MENU:&str="  Explorer    Search    Git    Terminal    Commands";
        for (label,kind) in [("Explorer",0),("Search",1),("Git",2),("Terminal",3),("Commands",4)]{
            if let Some(start)=MENU.find(label){
                if (start..start+label.len()).contains(&(column as usize)){
                    match kind{
                        0=>self.select_panel(Panel::Explorer)?,
                        1=>self.select_panel(Panel::Search)?,
                        2=>self.select_panel(Panel::Source)?,
                        3=>self.select_panel(Panel::Terminal)?,
                        _=>{self.mode=Mode::Commands;self.command.clear();}
                    }
                    break;
                }
            }
        }
        Ok(())
    }
    pub fn select_panel(&mut self,panel:Panel)->io::Result<()>{
        self.panel=panel;
        self.sidebar_scroll=0;
        self.mode=Mode::Normal;
        match panel {
            Panel::Explorer=>self.refresh()?,
            Panel::Search=>self.mode=Mode::SearchInput,
            Panel::Source=>self.refresh_git()?,
            Panel::Terminal=>self.open_terminal()?,
        }
        Ok(())
    }
    pub fn open_terminal(&mut self)->io::Result<()>{
        if self.terminal.is_none() {
            let width=self.last_area.0.saturating_sub(if self.show_sidebar {self.sidebar_width+5} else {5}).max(10);
            self.terminal=Some(TerminalSession::spawn(self.workspace.root(),12,width)?);
        }
        self.terminal_visible=true;
        self.mode=Mode::Terminal;
        self.status=String::from("Integrated PTY · Ctrl+T focus/toggle · Ctrl+Q exit");
        Ok(())
    }
    pub fn poll_terminal(&mut self)->bool{
        self.terminal.as_mut().is_some_and(|terminal|terminal.poll())
    }
    pub fn terminal_resize(&mut self,rows:u16,cols:u16){
        if let Some(terminal)=self.terminal.as_mut() {
            if let Err(error)=terminal.resize(rows,cols){self.status=error.to_string();}
        }
    }
    pub fn git_action(&mut self,action:char)->io::Result<()>{
        let Some(git)=self.git.as_ref() else {self.status="Not a Git repository".into();return Ok(());};
        let selected=self.git_status.files.get(self.selected_git).map(|file|file.path.clone());
        let message=match action {
            's'=>{if let Some(path)=selected{git.stage(&path)?;} "Staged file".to_string()},
            'u'=>{if let Some(path)=selected{git.unstage(&path)?;} "Unstaged file".to_string()},
            'd'=>{
                if let Some(path)=selected{
                    let staged=self.git_status.files.get(self.selected_git)
                        .is_some_and(|file| file.index!=' ' && file.index!='?');
                    self.git_preview=git.diff(&path,staged)?;
                }
                "Opened diff".to_string()
            },
            'c'=>{self.mode=Mode::CommitInput;self.commit_message.clear();return Ok(());}
            'p'=>git.push()?,
            'l'=>git.pull()?,
            'r'=>"Refreshed Git status".to_string(),
            _=>return Ok(()),
        };
        self.refresh_git()?;self.status=message;
        Ok(())
    }

    pub fn open_selected(&mut self) -> io::Result<()> {
        self.toggle_tree()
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
        if self.folder == PathBuf::from(".") {
            if let Some(row)=self.tree.get(self.selected).cloned(){
                if let Some(parent)=row.entry.path.parent() {
                    if parent!=std::path::Path::new("") {
                        if let Some(index)=self.tree.iter().position(|r| r.entry.path==parent) {
                            self.selected=index;
                            if self.expanded.remove(parent){self.rebuild_tree()?;}
                        }
                    }
                }
            }
            return Ok(());
        }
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
        &["Explorer: Show Files", "Search: Find in Files", "File: Save", "File: Close Tab", "Explorer: Refresh", "View: Toggle Sidebar", "Source Control: Open", "Terminal: Open"]
    }

    pub fn execute_command(&mut self) -> io::Result<()> {
        let needle = self.command.to_lowercase();
        let choice = Self::command_items().iter().find(|item| item.to_lowercase().contains(&needle)).copied();
        self.mode = Mode::Normal;
        match choice {
            Some("Explorer: Show Files") => self.select_panel(Panel::Explorer)?,
            Some("Search: Find in Files") => self.select_panel(Panel::Search)?,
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
            Some("Source Control: Open") => self.select_panel(Panel::Source)?,
            Some("Terminal: Open") => self.select_panel(Panel::Terminal)?,
            _ => self.status = format!("No matching command: {}", self.command),
        }
        Ok(())
    }

    pub fn key(&mut self, key: KeyEvent) -> io::Result<()> {
        let ctrl = key.modifiers.contains(KeyModifiers::CONTROL);
        if ctrl && key.code == KeyCode::Char('q') { self.quit = true; return Ok(()); }
        if ctrl && key.code == KeyCode::Char('s') { return self.save(); }
        if ctrl && key.code == KeyCode::Char('o') {return self.select_panel(Panel::Explorer);}
        if ctrl && key.code == KeyCode::Char('f') {return self.select_panel(Panel::Search);}
        if ctrl && key.code == KeyCode::Char('g') {return self.select_panel(Panel::Source);}
        if ctrl && (key.code == KeyCode::Char('j') || key.code == KeyCode::Char('t')) {
            if self.mode==Mode::Terminal {self.mode=Mode::Normal;} else {self.open_terminal()?;}
            return Ok(());
        }
        if ctrl && key.code == KeyCode::Char('p') {
            self.mode = Mode::Commands; self.command.clear(); return Ok(());
        }
        if ctrl && key.code == KeyCode::Char('b') { self.show_sidebar = !self.show_sidebar; return Ok(()); }
        if ctrl && key.code == KeyCode::Tab {
            if let Some(i) = self.active { if !self.docs.is_empty() { self.active = Some((i + 1) % self.docs.len()); } }
            return Ok(());
        }
        if self.mode==Mode::Terminal {
            if let Some(terminal)=self.terminal.as_mut(){terminal.key(key)?;}
            return Ok(());
        }
        match self.mode {
            Mode::CommitInput=>match key.code {
                KeyCode::Enter=>{
                    if let Some(git)=&self.git {self.status=git.commit(&self.commit_message)?;self.refresh_git()?;}
                    self.mode=Mode::Normal;
                }
                KeyCode::Backspace=>{self.commit_message.pop();}
                KeyCode::Char(c) if !ctrl=>self.commit_message.push(c),
                KeyCode::Esc=>self.mode=Mode::Normal,
                _=>{}
            }
            Mode::Terminal=>{}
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
                KeyCode::Enter if self.panel == Panel::Source => self.git_action('d')?,
                KeyCode::Backspace if self.panel == Panel::Explorer => self.parent()?,
                KeyCode::Right if self.panel == Panel::Explorer=>{
                    if let Some(row)=self.tree.get(self.selected){if row.entry.directory && !row.expanded{self.toggle_tree()?;}}
                }
                KeyCode::Left if self.panel == Panel::Explorer=>{
                    if let Some(row)=self.tree.get(self.selected){if row.entry.directory && row.expanded{self.toggle_tree()?;}}
                }
                KeyCode::Char(c) if self.panel==Panel::Source && matches!(c,'s'|'u'|'d'|'c'|'p'|'l'|'r')=>self.git_action(c)?,
                KeyCode::Down => {
                    let bound = match self.panel {Panel::Explorer=>self.tree.len(),Panel::Search=>self.results.len(),Panel::Source=>self.git_status.files.len(),Panel::Terminal=>0};
                    if bound > 0 {
                        if self.panel == Panel::Explorer { self.selected = (self.selected + 1).min(bound - 1); }
                        else if self.panel==Panel::Search { self.selected_result = (self.selected_result + 1).min(bound - 1); }
                        else if self.panel==Panel::Source {self.selected_git=(self.selected_git+1).min(bound-1);}
                    }
                }
                KeyCode::Up => {
                    if self.panel == Panel::Explorer { self.selected = self.selected.saturating_sub(1); }
                    else if self.panel==Panel::Search { self.selected_result = self.selected_result.saturating_sub(1); }
                    else if self.panel==Panel::Source {self.selected_git=self.selected_git.saturating_sub(1);}
                }
                KeyCode::Char('i') if self.active.is_some() => self.mode = Mode::Editor,
                _ => {}
            }
        }
        let visible=self.last_area.1.saturating_sub(5).max(1) as usize;
        let selection=match self.panel{
            Panel::Explorer=>self.selected, Panel::Search=>self.selected_result+2,
            Panel::Source=>self.selected_git+2, Panel::Terminal=>0
        };
        if selection<self.sidebar_scroll{self.sidebar_scroll=selection;}
        else if selection>=self.sidebar_scroll+visible{
            self.sidebar_scroll=selection-visible+1;
        }
        Ok(())
    }

    pub fn mouse(&mut self, mouse: MouseEvent) -> io::Result<()> {
        let width = if self.show_sidebar {self.sidebar_width} else {0};
        match mouse.kind {
            MouseEventKind::Down(crossterm::event::MouseButton::Left) => {
                if mouse.row==0{return self.menu_click(mouse.column);}
                if mouse.column < 5 && mouse.row >= 3 {
                    match mouse.row {
                        3..=4 => self.select_panel(Panel::Explorer)?,
                        5..=6 => self.select_panel(Panel::Search)?,
                        7..=8 => self.select_panel(Panel::Source)?,
                        9..=10 => self.select_panel(Panel::Terminal)?,
                        _ => {}
                    }
                } else if self.terminal_visible && mouse.row>=self.last_area.1.saturating_sub(12)
                    && mouse.column>=5+width {
                    self.mode=Mode::Terminal;
                } else if self.show_sidebar && mouse.column >= 5 && mouse.column < width + 5 && mouse.row >= 4 {
                    let index = (mouse.row - 4) as usize+self.sidebar_scroll;
                    match self.panel {
                        Panel::Explorer => { if index<self.tree.len(){self.selected = index; self.open_selected()?;} }
                        Panel::Search if index == 0 => self.mode = Mode::SearchInput,
                        Panel::Search if index > 1 => {
                            self.selected_result = index - 2;
                            self.open_result()?;
                        }
                        Panel::Source if index>=2 && index-2<self.git_status.files.len() => {self.selected_git=index-2;self.git_action('d')?;}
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
                if self.panel == Panel::Explorer { self.selected = (self.selected + 3).min(self.tree.len().saturating_sub(1)); }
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
