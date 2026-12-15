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

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GitRow {
    Branch, Actions, StagedHeading, StagedFile(usize),
    ChangesHeading, ChangedFile(usize), Footer,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SearchRow {
    File { path: PathBuf, count: usize, first_match: usize, collapsed: bool },
    Match { result_index: usize },
}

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
    pub selected_search_row: usize,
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
    pub terminal_height: u16,
    pub sidebar_dragging: bool,
    pub terminal_dragging: bool,
    pub collapse_staged: bool,
    pub collapse_changes: bool,
    pub hover_activity: Option<Panel>,
    pub search_replace_open: bool,
    pub replace_query: String,
    pub search_field_replace: bool,
    pub search_collapsed: HashSet<PathBuf>,
}

impl App {
    pub fn new(workspace: Workspace) -> io::Result<Self> {
        let entries = workspace.list(".")?;
        let git = GitService::new(workspace.root()).ok();
        let git_status = git.as_ref().and_then(|service| service.status().ok()).unwrap_or_default();
        let mut app = Self {
            workspace, folder: PathBuf::from("."), entries, selected: 0,
            panel: Panel::Explorer, mode: Mode::Normal, docs: Vec::new(), active: None,
            search: String::new(), results: Vec::new(), selected_result: 0, selected_search_row:0,
            command: String::new(),
            status: String::from("Ctrl+O Explorer · Ctrl+F Search · Ctrl+P Commands · Ctrl+S Save · Ctrl+Q Exit"),
            show_sidebar: true, sidebar_width: 30, quit: false, last_area: (100, 30),
            tree: Vec::new(), expanded: HashSet::new(), git, git_status,
            selected_git:0, sidebar_scroll:0, git_preview:String::new(), commit_message:String::new(),
            terminal:None,terminal_visible:false,terminal_height:12,
            sidebar_dragging:false,terminal_dragging:false,
            collapse_staged:false,collapse_changes:false,hover_activity:None,
            search_replace_open:false,replace_query:String::new(),search_field_replace:false,
            search_collapsed:HashSet::new(),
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
    pub fn git_rows(&self) -> Vec<GitRow> {
        let mut rows = vec![GitRow::Branch, GitRow::Actions, GitRow::StagedHeading];
        if !self.collapse_staged {
            for (i, file) in self.git_status.files.iter().enumerate() {
                if file.index != ' ' && file.index != '?' {
                    rows.push(GitRow::StagedFile(i));
                }
            }
        }
        rows.push(GitRow::ChangesHeading);
        if !self.collapse_changes {
            for (i, file) in self.git_status.files.iter().enumerate() {
                if file.worktree != ' ' || file.index == '?' {
                    rows.push(GitRow::ChangedFile(i));
                }
            }
        }
        rows.push(GitRow::Footer);
        rows
    }

    pub fn git_counts(&self) -> (usize, usize) {
        let staged = self.git_status.files.iter()
            .filter(|f| f.index != ' ' && f.index != '?').count();
        let changed = self.git_status.files.iter()
            .filter(|f| f.worktree != ' ' || f.index == '?').count();
        (staged, changed)
    }

    pub fn ensure_sidebar_visible(&mut self) {
        let visible = self.last_area.1.saturating_sub(5).max(1) as usize;
        let selection = match self.panel {
            Panel::Explorer => self.selected,
            Panel::Search => self.search_field_rows()+self.selected_search_row.min(self.search_rows().len().saturating_sub(1)),
            Panel::Source => self.git_rows().iter().position(|row| {
                matches!(row, GitRow::ChangedFile(i) | GitRow::StagedFile(i) if *i == self.selected_git)
            }).unwrap_or(0),
            Panel::Terminal => 0
        };
        if selection < self.sidebar_scroll {
            self.sidebar_scroll = selection;
        } else if selection >= self.sidebar_scroll + visible {
            self.sidebar_scroll = selection - visible + 1;
        }
    }

    pub fn resize_sidebar(&mut self, column: u16) {
        let maximum = self.last_area.0.saturating_sub(25).max(18);
        self.sidebar_width = column.saturating_sub(5).clamp(18, maximum);
    }

    pub fn resize_terminal_panel(&mut self, row: u16) {
        let maximum = self.last_area.1.saturating_sub(11).max(6);
        self.terminal_height = self.last_area.1.saturating_sub(1)
            .saturating_sub(row).clamp(6, maximum);
    }

    pub fn close_terminal_panel(&mut self) {
        self.terminal.take();
        self.terminal_visible = false;
        self.terminal_dragging = false;
        if self.mode == Mode::Terminal { self.mode = Mode::Normal; }
        self.status = "Terminal closed".into();
    }

    pub fn terminal_panel_action(&mut self, action: char) -> io::Result<()> {
        match action {
            'n' => { self.close_terminal_panel(); self.open_terminal()?; }
            'x' => self.close_terminal_panel(),
            'm' => {
                self.terminal_height = if self.terminal_height > 12 {
                    12
                } else {
                    self.last_area.1.saturating_sub(11).max(6)
                };
            }
            _ => {}
        }
        Ok(())
    }

    pub fn git_click(&mut self, index: usize, column: u16) -> io::Result<()> {
        let row = self.git_rows().get(index).copied();
        let right = column >= 5 + self.sidebar_width.saturating_sub(5);
        match row {
            Some(GitRow::Branch | GitRow::Actions) => self.git_action('r')?,
            Some(GitRow::StagedHeading) => { self.collapse_staged = !self.collapse_staged; }
            Some(GitRow::ChangesHeading) => { self.collapse_changes = !self.collapse_changes; }
            Some(GitRow::StagedFile(i)) => {
                self.selected_git = i;
                self.git_action(if right { 'u' } else { 'd' })?;
            }
            Some(GitRow::ChangedFile(i)) => {
                self.selected_git = i;
                self.git_action(if right { 's' } else { 'd' })?;
            }
            Some(GitRow::Footer) => {
                let x = column.saturating_sub(5);
                self.git_action(if x < 12 { 'c' } else if x < 21 { 'p' } else { 'l' })?;
            }
            None => {}
        }
        Ok(())
    }

    pub fn activity_at(row: u16) -> Option<Panel> {
        match row {
            3..=4 => Some(Panel::Explorer),
            5..=6 => Some(Panel::Search),
            7..=8 => Some(Panel::Source),
            9..=10 => Some(Panel::Terminal),
            _ => None,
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

    /// Number of fixed sidebar rows before the first grouped search result.
    pub fn search_field_rows(&self) -> usize {
        if self.search_replace_open { 4 } else { 3 }
    }

    /// The one ordered search row model used by rendering, mouse hit testing,
    /// keyboard selection and scrolling. A file group renders exactly once.
    pub fn search_rows(&self) -> Vec<SearchRow> {
        let mut rows = Vec::new();
        let mut groups: Vec<(PathBuf,Vec<usize>)> = Vec::new();
        for (i, hit) in self.results.iter().enumerate() {
            if let Some((_, matches)) = groups.iter_mut().find(|(path,_)| path==&hit.path) {
                matches.push(i);
            } else {
                groups.push((hit.path.clone(),vec![i]));
            }
        }
        groups.sort_by(|(a,_),(b,_)|a.cmp(b));
        for (path, matches) in groups {
            let collapsed=self.search_collapsed.contains(&path);
            rows.push(SearchRow::File {
                path, count:matches.len(), first_match:matches[0], collapsed,
            });
            if !collapsed {
                for result_index in matches {
                    rows.push(SearchRow::Match {result_index});
                }
            }
        }
        rows
    }

    pub fn search_click(&mut self,index:usize,column:u16)->io::Result<()> {
        match index {
            0 => {self.search_field_replace=false;self.mode=Mode::SearchInput;}
            1 if self.search_replace_open => {
                self.search_field_replace=true;self.mode=Mode::SearchInput;
            }
            1 => {self.search_replace_open=true;self.search_field_replace=true;self.mode=Mode::SearchInput;}
            2 if self.search_replace_open => {self.replace_matches()?;}
            2 => {self.run_search()?;}
            3 if self.search_replace_open => {self.run_search()?;}
            _ => {
                let start=self.search_field_rows();
                if index<start{return Ok(());}
                self.selected_search_row=index-start;
                let row=self.search_rows().get(self.selected_search_row).cloned();
                match row {
                    Some(SearchRow::File{path,first_match,..}) => {
                        // Only the chevron is a collapse target. Clicking the
                        // filename opens its first match (single-click behavior).
                        if column<=7 {
                            if !self.search_collapsed.insert(path.clone()) {
                                self.search_collapsed.remove(&path);
                            }
                            self.selected_search_row=self.selected_search_row
                                .min(self.search_rows().len().saturating_sub(1));
                        } else {
                            self.selected_result=first_match;
                            self.open_result()?;
                        }
                    }
                    Some(SearchRow::Match{result_index}) => {
                        self.selected_result=result_index;
                        self.open_result()?;
                    }
                    None => {}
                }
            }
        }
        Ok(())
    }

    pub fn search_move(&mut self,down:bool) {
        let rows=self.search_rows();
        if rows.is_empty(){return;}
        self.selected_search_row=if down {
            (self.selected_search_row+1).min(rows.len()-1)
        } else {self.selected_search_row.saturating_sub(1)};
        match &rows[self.selected_search_row] {
            SearchRow::Match{result_index}=>self.selected_result=*result_index,
            SearchRow::File{first_match,..}=>self.selected_result=*first_match,
        }
    }

    pub fn replace_matches(&mut self) -> io::Result<usize> {
        if self.search.is_empty() { return Ok(0); }
        // Search is bounded to 500 result lines. Do not silently modify
        // unrelated files or replace matches not presented in the search UI.
        let matches = self.workspace.search(&self.search, 501)?;
        if matches.len() > 500 {
            return Err(io::Error::other("Too many results to replace safely (500 limit)"));
        }
        let mut paths = std::collections::BTreeSet::new();
        for hit in matches { paths.insert(hit.path); }
        let mut changes = Vec::new();
        for path in paths {
            let full = self.workspace.within(&path)?;
            let source = std::fs::read_to_string(&full)?;
            if let Some(open) = self.docs.iter().find(|doc| doc.path==full && doc.dirty) {
                return Err(io::Error::other(format!("Save {} before replacing",open.path.display())));
            }
            let occurrences = source.matches(&self.search).count();
            if occurrences > 0 {
                changes.push((full,source.replace(&self.search,&self.replace_query),occurrences));
            }
        }
        let mut count=0usize;
        for (full,updated,occurrences) in changes {
            std::fs::write(&full,&updated)?;
            count += occurrences;
            if let Some(open) = self.docs.iter_mut().find(|doc| doc.path==full) {
                open.text = ropey::Rope::from_str(&updated);
                open.row = open.row.min(open.text.len_lines().saturating_sub(1));
                open.column=0;
            }
        }
        self.run_search()?;
        self.status=format!("Replaced {count} occurrences");
        Ok(count)
    }

    pub fn run_search(&mut self) -> io::Result<()> {
        self.results = self.workspace.search(&self.search, 500)?;
        self.search_collapsed.clear();
        self.selected_search_row=0;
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
        if ctrl && key.code == KeyCode::Char('h') {self.select_panel(Panel::Search)?;self.search_replace_open=true;self.search_field_replace=true;return Ok(());}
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
                KeyCode::Enter => { self.run_search()?; }
                KeyCode::Tab if self.search_replace_open => {
                    self.search_field_replace=!self.search_field_replace;
                }
                KeyCode::Backspace => {
                    if self.search_field_replace {self.replace_query.pop();}
                    else {self.search.pop();}
                }
                KeyCode::Char(c) if !ctrl => {
                    if self.search_field_replace {self.replace_query.push(c);}
                    else {self.search.push(c);}
                }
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
                KeyCode::Down if self.panel == Panel::Search => self.search_move(true),
                KeyCode::Up if self.panel == Panel::Search => self.search_move(false),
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
        self.ensure_sidebar_visible();
        Ok(())
    }

    pub fn mouse(&mut self, mouse: MouseEvent) -> io::Result<()> {
        use crossterm::event::MouseButton;
        let width = if self.show_sidebar { self.sidebar_width } else { 0 };
        let editor_start = 6 + width;
        let separator = 5 + width;
        let terminal_top = self.last_area.1.saturating_sub(1)
            .saturating_sub(self.terminal_height);
        match mouse.kind {
            MouseEventKind::Down(MouseButton::Left) => {
                if mouse.row == 0 { return self.menu_click(mouse.column); }
                if self.show_sidebar && mouse.column == separator && mouse.row >= 3
                    && mouse.row < self.last_area.1.saturating_sub(1) {
                    self.sidebar_dragging = true;
                    return Ok(());
                }
                if mouse.column < 5 && mouse.row >= 3 {
                    if let Some(panel) = Self::activity_at(mouse.row) {
                        self.select_panel(panel)?;
                    }
                } else if self.terminal_visible && mouse.column >= editor_start
                    && mouse.row == terminal_top {
                    let offset = mouse.column.saturating_sub(editor_start);
                    if (12..=18).contains(&offset) { self.terminal_panel_action('n')?; }
                    else if (21..=34).contains(&offset) { self.terminal_panel_action('m')?; }
                    else if (37..=46).contains(&offset) { self.terminal_panel_action('x')?; }
                    else { self.terminal_dragging = true; }
                } else if self.terminal_visible && mouse.column >= editor_start
                    && mouse.row > terminal_top {
                    self.mode = Mode::Terminal;
                } else if self.show_sidebar && mouse.column >= 5
                    && mouse.column < separator && mouse.row >= 3 {
                    if mouse.row == 3 {
                        match self.panel {
                            Panel::Explorer => self.refresh()?,
                            Panel::Source => self.refresh_git()?,
                            Panel::Search => self.mode = Mode::SearchInput,
                            Panel::Terminal => self.open_terminal()?,
                        }
                    } else {
                        let index = (mouse.row - 4) as usize + self.sidebar_scroll;
                        match self.panel {
                            Panel::Explorer => {
                                if index < self.tree.len() {
                                    self.selected = index;
                                    self.open_selected()?;
                                }
                            }
                            Panel::Search => self.search_click(index, mouse.column)?,
                            Panel::Source => self.git_click(index, mouse.column)?,
                            Panel::Terminal => match index {
                                0 => self.open_terminal()?,
                                1 => self.terminal_panel_action('n')?,
                                2 => self.terminal_panel_action('m')?,
                                3 => self.terminal_panel_action('x')?,
                                _ => {}
                            },
                            _ => {}
                        }
                    }
                } else if mouse.column >= editor_start && mouse.row >= 4
                    && mouse.row < self.last_area.1.saturating_sub(1) {
                    if let Some(doc) = self.document_mut() {
                        let y = mouse.row.saturating_sub(4) as usize;
                        let x = mouse.column.saturating_sub(editor_start + 7) as usize;
                        doc.row = (doc.scroll + y).min(doc.text.len_lines().saturating_sub(1));
                        doc.column = x.min(doc.line_len(doc.row));
                        self.mode = Mode::Editor;
                    }
                }
            }
            MouseEventKind::Drag(MouseButton::Left) => {
                if self.sidebar_dragging { self.resize_sidebar(mouse.column); }
                else if self.terminal_dragging { self.resize_terminal_panel(mouse.row); }
            }
            MouseEventKind::Up(MouseButton::Left) => {
                if self.sidebar_dragging { self.resize_sidebar(mouse.column); }
                if self.terminal_dragging { self.resize_terminal_panel(mouse.row); }
                self.sidebar_dragging = false;
                self.terminal_dragging = false;
            }
            MouseEventKind::Moved => {
                self.hover_activity = if mouse.column < 5 {
                    Self::activity_at(mouse.row)
                } else { None };
            }
            MouseEventKind::ScrollDown | MouseEventKind::ScrollUp => {
                if self.show_sidebar && mouse.column >= 5 && mouse.column < separator {
                    let down = matches!(mouse.kind, MouseEventKind::ScrollDown);
                    let step = if down { 3 } else { 0 };
                    match self.panel {
                        Panel::Explorer => self.selected = if down {
                            (self.selected + step).min(self.tree.len().saturating_sub(1))
                        } else { self.selected.saturating_sub(3) },
                        Panel::Search => {
                            for _ in 0..3{self.search_move(down);}
                        },
                        Panel::Source => self.selected_git = if down {
                            (self.selected_git + step).min(self.git_status.files.len().saturating_sub(1))
                        } else { self.selected_git.saturating_sub(3) },
                        Panel::Terminal => {}
                    }
                }
            }
            _ => {}
        }
        self.ensure_sidebar_visible();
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
