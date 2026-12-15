use crate::app::{App, Mode, Panel};
use ratatui::layout::{Constraint, Direction, Layout, Rect};
use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, Borders, List, ListItem, Paragraph, Tabs, Wrap};
use ratatui::Frame;

const BG: Color = Color::Rgb(30, 30, 30);
const PANEL: Color = Color::Rgb(37, 37, 38);
const RAIL: Color = Color::Rgb(24, 24, 24);
const FG: Color = Color::Rgb(204, 204, 204);
const MUTED: Color = Color::Rgb(150, 150, 150);
const BLUE: Color = Color::Rgb(0, 122, 204);
const SELECTED: Color = Color::Rgb(4, 57, 94);

pub fn render(frame: &mut Frame<'_>, app: &App) {
    let area = frame.area();
    let outer = Layout::default()
        .direction(Direction::Vertical)
        .constraints([Constraint::Length(1), Constraint::Length(2), Constraint::Min(2), Constraint::Length(1)])
        .split(area);

    frame.render_widget(Paragraph::new("  Explorer    Search    Git    Terminal    Commands")
        .style(Style::default().fg(FG).bg(RAIL)), outer[0]);

    let title = format!("  VS CODE NATIVE  ·  {}", app.workspace.root().display());
    frame.render_widget(Paragraph::new(title).style(Style::default().fg(FG).bg(PANEL)), outer[1]);

    let sidebar = if app.show_sidebar { app.sidebar_width } else { 0 };
    let chunks = Layout::default()
        .direction(Direction::Horizontal)
        .constraints([Constraint::Length(5), Constraint::Length(sidebar), Constraint::Min(10)])
        .split(outer[2]);

    frame.render_widget(Paragraph::new("  ▤\n\n  ⌕\n\n  ⑂\n\n  >_")
        .style(Style::default().fg(FG).bg(RAIL)), chunks[0]);

    if app.show_sidebar { draw_sidebar(frame, app, chunks[1]); }
    draw_editor(frame, app, chunks[2]);

    let details = if let Some(doc) = app.document() {
        format!("  ◇ Native TUI     Ln {}, Col {}     UTF-8     Ctrl+Q Exit",
            doc.row+1, doc.column+1)
    } else {
        format!("  ◇ Native TUI    {}", app.status)
    };
    frame.render_widget(Paragraph::new(details).style(Style::default().fg(Color::White).bg(BLUE)), outer[3]);

    if app.mode == Mode::CommitInput {
        let popup = Rect::new(area.x+area.width.saturating_sub(65)/2,area.y+4,
            area.width.saturating_sub(12).min(65),3);
        frame.render_widget(ratatui::widgets::Clear,popup);
        frame.render_widget(Paragraph::new(format!("{}█",app.commit_message))
            .block(Block::default().title(" Commit staged changes · Enter to commit · Esc cancel ")
                .borders(Borders::ALL).style(Style::default().bg(PANEL).fg(FG))),popup);
    }
    if app.mode == Mode::Commands {
        let width = area.width.saturating_sub(12).min(70);
        let popup = Rect::new(area.x + (area.width.saturating_sub(width))/2, area.y+3,
            width, area.height.saturating_sub(7).min(13));
        frame.render_widget(ratatui::widgets::Clear, popup);
        let mut lines = vec![Line::from(format!("> {}█", app.command))];
        for item in App::command_items().iter().filter(|item| item.to_lowercase().contains(&app.command.to_lowercase())).take(7) {
            lines.push(Line::from(format!("  {item}")));
        }
        frame.render_widget(Paragraph::new(lines).block(Block::default().title(" Command Palette ")
            .borders(Borders::ALL).style(Style::default().bg(PANEL).fg(FG))), popup);
    }
}

fn draw_sidebar(frame: &mut Frame<'_>, app: &App, area: Rect) {
    let heading = match app.panel {
        Panel::Explorer => " EXPLORER ", Panel::Search => " SEARCH ",
        Panel::Source => " SOURCE CONTROL ", Panel::Terminal => " TERMINAL "
    };
    frame.render_widget(Block::default().title(heading).style(Style::default().bg(PANEL).fg(FG)), area);
    let interior = Rect::new(area.x, area.y+1, area.width, area.height.saturating_sub(1));
    let items = match app.panel {
        Panel::Explorer => app.tree.iter().enumerate().map(|(i, row)| {
            let entry=&row.entry;
            let icon = if row.expanded { "▾" } else if entry.directory { "▸" } else { "·" };
            let name = format!("  {}{icon} {}", "  ".repeat(row.depth),entry.name);
            let fg = if entry.directory { Color::Rgb(221, 221, 221) } else { FG };
            ListItem::new(name).style(Style::default().fg(fg).bg(if i==app.selected {SELECTED} else {PANEL}))
        }).collect(),
        Panel::Search => {
            let mut list = vec![
                ListItem::new(format!("  ⌕ {}{}",app.search,if app.mode==Mode::SearchInput {"█"} else {""}))
                    .style(Style::default().fg(Color::White).bg(Color::Rgb(60,60,60))),
                ListItem::new(format!("  {} results",app.results.len())).style(Style::default().fg(MUTED).bg(PANEL))
            ];
            for (i, hit) in app.results.iter().enumerate() {
                let label = format!("  {}:{} {}",hit.path.display(),hit.line+1,hit.preview);
                list.push(ListItem::new(label).style(Style::default().fg(FG).bg(if i==app.selected_result {SELECTED} else {PANEL})));
            }
            list
        }
        Panel::Source => {
            let mut rows=vec![
                ListItem::new(format!("  Branch: {}",app.git_status.branch))
                    .style(Style::default().fg(Color::Rgb(79,193,255)).bg(PANEL)),
                ListItem::new("  s Stage  u Unstage  d Diff")
                    .style(Style::default().fg(MUTED).bg(PANEL))
            ];
            if app.git.is_some(){
                for (i,file) in app.git_status.files.iter().enumerate(){
                    rows.push(ListItem::new(format!("  {}{} {}",file.index,file.worktree,file.path.display()))
                        .style(Style::default().fg(FG).bg(if i==app.selected_git {SELECTED} else {PANEL})));
                }
                if app.git_status.files.is_empty() {rows.push(ListItem::new("  Working tree clean"));}
                rows.push(ListItem::new("  c Commit  p Push  l Pull  r Refresh")
                    .style(Style::default().fg(MUTED).bg(PANEL)));
            } else {
                rows.push(ListItem::new("  Not a Git repository"));
            }
            rows
        }
        Panel::Terminal => vec![
            ListItem::new("  Interactive PTY running in editor panel"),
            ListItem::new("  Ctrl+J focus/unfocus terminal"),
            ListItem::new("  Ctrl+Q close IDE"),
        ],
    };
    let visible=items.into_iter().skip(app.sidebar_scroll).collect::<Vec<_>>();
    frame.render_widget(List::new(visible).style(Style::default().bg(PANEL)), interior);
}

fn draw_editor(frame: &mut Frame<'_>, app: &App, area: Rect) {
    // The integrated terminal is a bottom panel and never replaces open tabs.
    let parts= if app.terminal_visible {
        Layout::default().direction(Direction::Vertical).constraints(
            [Constraint::Min(6),Constraint::Length(12)]).split(area)
    } else {
        Layout::default().direction(Direction::Vertical).constraints(
            [Constraint::Min(1),Constraint::Length(0)]).split(area)
    };
    let editor_area=parts[0];
    let sections = Layout::default()
        .direction(Direction::Vertical)
        .constraints([Constraint::Length(1), Constraint::Min(1)])
        .split(editor_area);
    let titles = if app.docs.is_empty() {
        vec!["Get Started".to_string()]
    } else {
        app.docs.iter().map(|doc|format!("{}{}",doc.path.file_name().unwrap_or_default().to_string_lossy(),
            if doc.dirty {" ●"} else {""})).collect()
    };
    let titles: Vec<Line> = titles.into_iter().map(Line::from).collect();
    let selected=app.active.unwrap_or(0);
    frame.render_widget(Tabs::new(titles).select(selected).style(Style::default().bg(PANEL).fg(MUTED))
        .highlight_style(Style::default().bg(BG).fg(Color::White).add_modifier(Modifier::BOLD)),sections[0]);

    if app.panel==Panel::Source && !app.git_preview.is_empty() {
        frame.render_widget(Paragraph::new(app.git_preview.as_str())
            .style(Style::default().bg(BG).fg(FG)),sections[1]);
    } else if let Some(doc) = app.document() {
        let mut lines = Vec::new();
        let visible = sections[1].height as usize;
        let scroll = doc.row.saturating_sub(visible.saturating_sub(1)).max(doc.scroll);
        for row in scroll..(scroll+visible).min(doc.text.len_lines()) {
            let text = doc.line(row);
            lines.push(Line::from(vec![
                Span::styled(format!("{:>4} │ ",row+1),Style::default().fg(MUTED)),
                Span::styled(text,Style::default().fg(FG))
            ]));
        }
        frame.render_widget(Paragraph::new(lines).style(Style::default().bg(BG)).wrap(Wrap{trim:false}),sections[1]);
        if app.mode == Mode::Editor && sections[1].width>7 && sections[1].height>0 {
            let row = doc.row.saturating_sub(scroll) as u16;
            let col = doc.column as u16;
            frame.set_cursor_position((sections[1].x.saturating_add(7).saturating_add(col).min(sections[1].right().saturating_sub(1)),
                sections[1].y.saturating_add(row).min(sections[1].bottom().saturating_sub(1))));
        }
    } else {
        frame.render_widget(Paragraph::new("  Native Rust IDE\n\n  Explorer: select a file and press Enter\n  Search: Ctrl+F\n  Git: Ctrl+G\n  Terminal: Ctrl+T\n  Commands: Ctrl+P")
            .style(Style::default().bg(BG).fg(MUTED)), sections[1]);
    }

    if app.terminal_visible && parts[1].height>1 {
        let panel=parts[1];
        let terminal_area=Rect::new(panel.x,panel.y+1,panel.width,panel.height.saturating_sub(1));
        frame.render_widget(Paragraph::new("  TERMINAL   Ctrl+T focus / return to workbench")
            .style(Style::default().bg(PANEL).fg(if app.mode==Mode::Terminal {Color::White} else {MUTED})),
            Rect::new(panel.x,panel.y,panel.width,1));
        if let Some(terminal)=&app.terminal {
            let lines=terminal.rows().into_iter().map(Line::from).collect::<Vec<_>>();
            frame.render_widget(Paragraph::new(lines).style(Style::default().bg(BG).fg(FG)),terminal_area);
        }
    }
}
