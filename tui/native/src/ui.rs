use crate::app::{App, GitRow, Mode, Panel, SearchRow};
use ratatui::layout::{Constraint, Direction, Layout, Rect};
use ratatui::style::{Color, Modifier, Style};
use ratatui::text::{Line, Span};
use ratatui::widgets::{Block, Borders, Clear, List, ListItem, Paragraph, Tabs};
use ratatui::Frame;
use unicode_width::UnicodeWidthStr;

const BG: Color = Color::Rgb(30, 30, 30);
const PANEL: Color = Color::Rgb(37, 37, 38);
const RAIL: Color = Color::Rgb(24, 24, 24);
const FG: Color = Color::Rgb(204, 204, 204);
const MUTED: Color = Color::Rgb(150, 150, 150);
const BLUE: Color = Color::Rgb(0, 122, 204);
const ACCENT: Color = Color::Rgb(79, 193, 255);
const SELECTED: Color = Color::Rgb(4, 57, 94);
const HOVER: Color = Color::Rgb(45, 45, 46);
const STRING: Color = Color::Rgb(206, 145, 120);
const KEYWORD: Color = Color::Rgb(86, 156, 214);
const COMMENT: Color = Color::Rgb(106, 153, 85);

const MENU: &str = "  Explorer    Search    Git    Terminal    Commands";

fn file_tint(name: &str, directory: bool) -> Color {
    if directory { return Color::Rgb(212, 177, 115); }
    match name.rsplit('.').next().unwrap_or_default().to_lowercase().as_str() {
        "rs" => Color::Rgb(222, 165, 132),
        "ts" | "tsx" => ACCENT,
        "js" | "jsx" | "mjs" => Color::Rgb(220, 220, 170),
        "py" => Color::Rgb(229, 192, 123),
        "json" | "jsonc" => Color::Rgb(206, 145, 120),
        "md" => Color::Rgb(86, 156, 214),
        "css" | "scss" => Color::Rgb(197, 134, 192),
        _ => FG,
    }
}
fn file_icon(name: &str, directory: bool, expanded: bool) -> &'static str {
    if directory { return if expanded { "▾" } else { "▸" }; }
    match name.rsplit('.').next().unwrap_or_default().to_lowercase().as_str() {
        "rs" => "◆", "ts" | "tsx" => "T", "js" | "jsx" | "mjs" => "J",
        "py" => "P", "json" | "jsonc" => "{}", "md" => "◇",
        "css" | "scss" => "#", _ => "·",
    }
}
fn display_name(name: &str, width: usize) -> String {
    name.chars().take(width).collect()
}
fn tab_label(name: &str, dirty: bool) -> String {
    format!(" {}{}  × ", name, if dirty { " ●" } else { "" })
}
fn highlight_line(source: &str, file_name: &str) -> Line<'static> {
    let ext = file_name.rsplit('.').next().unwrap_or_default();
    if !matches!(ext, "rs"|"ts"|"tsx"|"js"|"jsx"|"mjs"|"py"|"json"|"jsonc") {
        return Line::from(Span::styled(source.to_string(), Style::default().fg(FG)));
    }
    let (code, comment) = if matches!(ext, "json"|"jsonc") {
        source.split_once("//").map_or((source, None), |(a,b)| (a,Some(b)))
    } else {
        source.split_once("//").map_or((source, None), |(a,b)| (a,Some(b)))
    };
    let mut spans: Vec<Span<'static>> = Vec::new();
    for token in code.split_inclusive(|c: char| c.is_whitespace() || "(){}[];:,.".contains(c)) {
        let term = token.trim_matches(|c: char| c.is_whitespace() || "(){}[];:,.".contains(c));
        let color = if matches!(term, "fn"|"let"|"mut"|"pub"|"use"|"impl"|"struct"|"enum"|
            "trait"|"mod"|"const"|"return"|"match"|"if"|"else"|"async"|"await"|
            "export"|"import"|"from"|"class"|"def"|"function"|"true"|"false") {
            KEYWORD
        } else if term.starts_with('"') || term.starts_with('\'') || term.starts_with('`') {
            STRING
        } else if !term.is_empty() && term.chars().all(|c| c.is_ascii_digit()) {
            Color::Rgb(181, 206, 168)
        } else { FG };
        spans.push(Span::styled(token.to_string(), Style::default().fg(color)));
    }
    if let Some(comment) = comment {
        spans.push(Span::styled(format!("//{}",comment), Style::default().fg(COMMENT)));
    }
    Line::from(spans)
}

pub fn render(frame: &mut Frame<'_>, app: &App) {
    let area = frame.area();
    let outer = Layout::default()
        .direction(Direction::Vertical)
        .constraints([Constraint::Length(1), Constraint::Length(2), Constraint::Min(2), Constraint::Length(1)])
        .split(area);

    let menu_labels = [
        ("Explorer", Panel::Explorer), ("Search", Panel::Search),
        ("Git", Panel::Source), ("Terminal", Panel::Terminal)
    ];
    let mut menu_spans = Vec::new();
    let mut offset = 0usize;
    for (name,panel) in menu_labels {
        let at = MENU.find(name).unwrap_or(offset);
        if at > offset {
            menu_spans.push(Span::styled(MENU[offset..at].to_string(), Style::default().fg(MUTED)));
        }
        let active = app.panel == panel;
        menu_spans.push(Span::styled(name.to_string(),
            Style::default().fg(if active { Color::White } else { FG })
                .add_modifier(if active { Modifier::BOLD } else { Modifier::empty() })));
        offset = at + name.len();
    }
    if offset < MENU.len() {
        menu_spans.push(Span::styled(MENU[offset..].to_string(),Style::default().fg(FG)));
    }
    frame.render_widget(Paragraph::new(Line::from(menu_spans)).style(Style::default().bg(RAIL)),outer[0]);

    let title = format!("  VS CODE NATIVE   ›   {}", app.workspace.root().display());
    frame.render_widget(Paragraph::new(title).style(Style::default().fg(FG).bg(PANEL)),outer[1]);

    let sidebar = if app.show_sidebar { app.sidebar_width } else { 0 };
    let chunks = Layout::default()
        .direction(Direction::Horizontal)
        .constraints([Constraint::Length(5), Constraint::Length(sidebar), Constraint::Length(1), Constraint::Min(10)])
        .split(outer[2]);

    draw_activity(frame, app, chunks[0]);
    if app.show_sidebar { draw_sidebar(frame, app, chunks[1]); }
    frame.render_widget(Paragraph::new("│").style(
        Style::default().fg(if app.sidebar_dragging { ACCENT } else { Color::Rgb(65,65,65) })
            .bg(PANEL)),chunks[2]);
    draw_editor(frame, app, chunks[3]);

    let detail = if let Some(hover) = app.hover_activity {
        match hover {
            Panel::Explorer => "Explorer (Ctrl+O)",
            Panel::Search => "Search (Ctrl+F)",
            Panel::Source => "Source Control (Ctrl+G)",
            Panel::Terminal => "Terminal (Ctrl+T)",
        }.to_string()
    } else if let Some(doc) = app.document() {
        format!("Ln {}, Col {}    UTF-8   Rust TUI    {}", doc.row+1, doc.column+1, app.status)
    } else { app.status.clone() };
    frame.render_widget(Paragraph::new(format!(" ◇  Native TUI     {}", detail))
        .style(Style::default().fg(Color::White).bg(BLUE)),outer[3]);

    if app.mode == Mode::CommitInput {
        let width = area.width.saturating_sub(12).min(65);
        let popup = Rect::new(area.x+(area.width.saturating_sub(width))/2,area.y+4,width,3);
        frame.render_widget(Clear,popup);
        frame.render_widget(Paragraph::new(format!("{}█",app.commit_message))
            .block(Block::default().title(" Commit staged changes · Enter to commit · Esc cancel ")
                .borders(Borders::ALL).style(Style::default().bg(PANEL).fg(FG))),popup);
    }
    if app.mode == Mode::Commands {
        let width = area.width.saturating_sub(12).min(70);
        let popup = Rect::new(area.x+(area.width.saturating_sub(width))/2,area.y+3,
            width,area.height.saturating_sub(7).min(13));
        frame.render_widget(Clear,popup);
        let mut lines = vec![Line::from(format!("> {}█",app.command))];
        for item in App::command_items().iter()
            .filter(|item| item.to_lowercase().contains(&app.command.to_lowercase())).take(7) {
            lines.push(Line::from(format!("  {item}")));
        }
        frame.render_widget(Paragraph::new(lines).block(
            Block::default().title(" Command Palette ")
                .borders(Borders::ALL).style(Style::default().bg(PANEL).fg(FG))),popup);
    }
}

fn activity_glyph(panel: Panel) -> &'static str {
    match panel {
        Panel::Explorer => "▤",
        Panel::Search => "⌕",
        Panel::Source => "⑂",
        Panel::Terminal => ">_",
    }
}

// One symbol at the FIRST row of each two-row mouse target.
// Do not repeat the symbol on the second row: Kitty's glyph rasterizer will
// otherwise show duplicate icons like the previous implementation.
fn draw_activity(frame: &mut Frame<'_>, app: &App, area: Rect) {
    let mut lines = Vec::new();
    for row in 0..area.height {
        let abs_row = area.y + row;
        let panel = App::activity_at(abs_row);
        let starts = matches!(abs_row, 3|5|7|9);
        let active = panel == Some(app.panel);
        let hover = panel.is_some() && panel == app.hover_activity;
        let bg = if active { HOVER } else if hover { PANEL } else { RAIL };
        let marker = if active && starts { "▌" } else { " " };
        let glyph = if starts && !crate::kitty::enabled() {
            panel.map(activity_glyph).unwrap_or("")
        } else { "" };
        let text = if glyph.is_empty() {
            format!("{marker}    ")
        } else {
            format!("{} {:<3}",marker,glyph)
        };
        let style = Style::default()
            .fg(if active { Color::White } else if hover { ACCENT } else { MUTED }).bg(bg);
        lines.push(Line::from(Span::styled(text,style)));
    }
    frame.render_widget(Paragraph::new(lines).style(Style::default().bg(RAIL)),area);
}

fn draw_sidebar(frame: &mut Frame<'_>, app: &App, area: Rect) {
    if area.height == 0 { return; }
    let heading = match app.panel {
        Panel::Explorer => "  EXPLORER",
        Panel::Search => "  SEARCH",
        Panel::Source => "  SOURCE CONTROL",
        Panel::Terminal => "  TERMINALS",
    };
    let header = format!("{}  ↻",heading);
    frame.render_widget(Paragraph::new(header)
        .style(Style::default().bg(PANEL).fg(Color::White).add_modifier(Modifier::BOLD)),
        Rect::new(area.x,area.y,area.width,1));

    let inner = Rect::new(area.x,area.y+1,area.width,area.height.saturating_sub(1));
    let items: Vec<ListItem> = match app.panel {
        Panel::Explorer => app.tree.iter().enumerate().map(|(i,row)| {
            let entry = &row.entry;
            let icon = file_icon(&entry.name,entry.directory,row.expanded);
            let name = display_name(&entry.name,area.width.saturating_sub(5+row.depth as u16*2) as usize);
            let color = file_tint(&entry.name,entry.directory);
            let spans = vec![
                Span::raw(format!("  {}", "  ".repeat(row.depth))),
                Span::styled(format!("{} ",icon), Style::default().fg(color)),
                Span::styled(name,Style::default().fg(if entry.directory { FG } else { color })),
            ];
            ListItem::new(Line::from(spans)).style(Style::default()
                .bg(if i==app.selected { SELECTED } else { PANEL }))
        }).collect(),
        Panel::Search => {
            let input_style=Style::default().fg(Color::White).bg(Color::Rgb(60,60,60));
            let mut list=vec![
                ListItem::new(format!("  ⌕ {}{}",app.search,
                    if app.mode==Mode::SearchInput && !app.search_field_replace { "█" } else { "" }))
                    .style(input_style)
            ];
            if app.search_replace_open {
                list.push(ListItem::new(format!("  ⇄ {}{}",app.replace_query,
                    if app.mode==Mode::SearchInput && app.search_field_replace { "█" } else { "" }))
                    .style(input_style));
                list.push(ListItem::new("  [Replace All] · Tab switches field")
                    .style(Style::default().fg(MUTED).bg(PANEL)));
            } else {
                list.push(ListItem::new("  ▸ Replace  Ctrl+H")
                    .style(Style::default().fg(MUTED).bg(PANEL)));
            }
            list.push(ListItem::new(format!("  ▾ SEARCH RESULTS     {} matches",app.results.len()))
                .style(Style::default().fg(FG).bg(HOVER)));
            let rows=app.search_rows();
            for (index,row) in rows.iter().enumerate() {
                let selected=index==app.selected_search_row;
                let bg=if selected { SELECTED } else { PANEL };
                match row {
                    SearchRow::File{path,count,collapsed,..} => {
                        let name=path.file_name().unwrap_or_default().to_string_lossy();
                        let directory=path.parent().unwrap_or(std::path::Path::new(""));
                        let parent=directory.to_string_lossy();
                        let indicator=if *collapsed{"▸"}else{"▾"};
                        list.push(ListItem::new(Line::from(vec![
                            Span::styled(format!("  {indicator} "),Style::default().fg(FG)),
                            Span::styled(format!("{name} "),Style::default().fg(ACCENT)
                                .add_modifier(Modifier::BOLD)),
                            Span::styled(format!("({count}) "),Style::default().fg(MUTED)),
                            Span::styled(parent.into_owned(),Style::default().fg(MUTED)),
                        ])).style(Style::default().bg(if selected {SELECTED}else {HOVER})));
                    }
                    SearchRow::Match{result_index} => {
                        let hit=&app.results[*result_index];
                        let mut spans=vec![
                            Span::styled(format!("      {:>4}  ",hit.line+1),
                                Style::default().fg(MUTED)),
                        ];
                        let preview=hit.preview.trim();
                        // Highlight the actual query, rather than repeating
                        // the complete path on every matching line.
                        let matched=preview.to_ascii_lowercase()
                            .find(&app.search.to_ascii_lowercase());
                        if let Some(start)=matched {
                            if preview.is_char_boundary(start) &&
                                preview.is_char_boundary(start+app.search.len()) {
                                spans.push(Span::styled(preview[..start].to_string(),
                                    Style::default().fg(FG)));
                                spans.push(Span::styled(preview[start..start+app.search.len()].to_string(),
                                    Style::default().fg(Color::Rgb(255,215,130))
                                        .bg(Color::Rgb(96,66,21))));
                                spans.push(Span::styled(preview[start+app.search.len()..].to_string(),
                                    Style::default().fg(FG)));
                            } else {
                                spans.push(Span::styled(preview.to_string(),Style::default().fg(FG)));
                            }
                        } else {
                            spans.push(Span::styled(preview.to_string(),Style::default().fg(FG)));
                        }
                        list.push(ListItem::new(Line::from(spans))
                            .style(Style::default().bg(bg)));
                    }
                }
            }
            list
        }
        Panel::Source => {
            let (staged,changed)=app.git_counts();
            let mut rows=Vec::new();
            for row in app.git_rows() {
                let item = match row {
                    GitRow::Branch => ListItem::new(format!("  ⑂  {}",app.git_status.branch))
                        .style(Style::default().fg(ACCENT).bg(PANEL)),
                    GitRow::Actions => ListItem::new("  ↻ Refresh")
                        .style(Style::default().fg(MUTED).bg(PANEL)),
                    GitRow::StagedHeading => ListItem::new(
                        format!("  {} STAGED CHANGES  ({staged})",
                            if app.collapse_staged { "▸" } else { "▾" }))
                        .style(Style::default().fg(Color::White).bg(HOVER)),
                    GitRow::ChangesHeading => ListItem::new(
                        format!("  {} CHANGES  ({changed})",
                            if app.collapse_changes { "▸" } else { "▾" }))
                        .style(Style::default().fg(Color::White).bg(HOVER)),
                    GitRow::StagedFile(i) | GitRow::ChangedFile(i) => {
                        let file=&app.git_status.files[i];
                        let staged_row = matches!(row, GitRow::StagedFile(_));
                        let action = if staged_row { "[-]" } else { "[+]" };
                        let name=file.path.to_string_lossy();
                        let available=area.width.saturating_sub(10) as usize;
                        let shortened=display_name(&name,available);
                        let padding=available.saturating_sub(UnicodeWidthStr::width(shortened.as_str()));
                        ListItem::new(Line::from(vec![
                            Span::styled(format!("  {} ",if staged_row {"M"}else {"·"}),
                                Style::default().fg(if staged_row {ACCENT}else {MUTED})),
                            Span::styled(format!("{}{}",shortened," ".repeat(padding)),
                                Style::default().fg(FG)),
                            Span::styled(action,Style::default().fg(if staged_row {STRING}else {ACCENT}))
                        ])).style(Style::default().bg(if app.selected_git==i {SELECTED}else {PANEL}))
                    }
                    GitRow::Footer => ListItem::new("  ✓ Commit    ↑ Push    ↓ Pull")
                        .style(Style::default().fg(ACCENT).bg(HOVER)),
                };
                rows.push(item);
            }
            rows
        }
        Panel::Terminal => vec![
            ListItem::new("  ▸ Shell session").style(Style::default().fg(ACCENT).bg(SELECTED)),
            ListItem::new("  + New Terminal").style(Style::default().fg(FG).bg(PANEL)),
            ListItem::new("  ↗ Maximize panel").style(Style::default().fg(FG).bg(PANEL)),
            ListItem::new("  × Close terminal").style(Style::default().fg(FG).bg(PANEL)),
        ],
    };
    frame.render_widget(List::new(items.into_iter().skip(app.sidebar_scroll).collect::<Vec<_>>())
        .style(Style::default().bg(PANEL)),inner);
}

fn draw_editor(frame: &mut Frame<'_>,app: &App,area: Rect) {
    let height = if app.terminal_visible {
        app.terminal_height.min(area.height.saturating_sub(6))
    } else { 0 };
    let parts=Layout::default().direction(Direction::Vertical)
        .constraints([Constraint::Min(1),Constraint::Length(height)]).split(area);
    let editor_area=parts[0];
    let sections=Layout::default().direction(Direction::Vertical)
        .constraints([Constraint::Length(1),Constraint::Min(1)]).split(editor_area);
    let titles= if app.docs.is_empty() {
        vec!["Get Started".to_string()]
    } else {
        app.docs.iter().map(|doc|tab_label(&doc.path.file_name()
            .unwrap_or_default().to_string_lossy(),doc.dirty)).collect()
    };
    let titles: Vec<Line> = titles.into_iter().map(Line::from).collect();
    frame.render_widget(Tabs::new(titles).select(app.active.unwrap_or(0))
        .style(Style::default().bg(PANEL).fg(MUTED))
        .highlight_style(Style::default().bg(BG).fg(Color::White)
            .add_modifier(Modifier::BOLD)),sections[0]);

    if app.panel==Panel::Source && !app.git_preview.is_empty() {
        let preview: Vec<Line> = app.git_preview.lines().map(|line| {
            let color = if line.starts_with('+') { COMMENT }
                else if line.starts_with('-') { STRING } else { FG };
            Line::from(Span::styled(line.to_string(), Style::default().fg(color)))
        }).collect();
        frame.render_widget(Paragraph::new(preview).style(Style::default().bg(BG)),sections[1]);
    } else if let Some(doc)=app.document() {
        let visible=sections[1].height as usize;
        let scroll=doc.row.saturating_sub(visible.saturating_sub(1)).max(doc.scroll);
        let ext=doc.path.file_name().unwrap_or_default().to_string_lossy();
        let mut lines=Vec::new();
        for row in scroll..(scroll+visible).min(doc.text.len_lines()) {
            let text=doc.line(row);
            let mut spans=vec![Span::styled(format!("{:>4} │ ",row+1),
                Style::default().fg(MUTED))];
            spans.extend(highlight_line(&text,&ext).spans);
            lines.push(Line::from(spans));
        }
        frame.render_widget(Paragraph::new(lines).style(Style::default().bg(BG)),sections[1]);
        if app.mode==Mode::Editor && sections[1].width>7 && sections[1].height>0 {
            let row=doc.row.saturating_sub(scroll) as u16;
            let col=doc.column as u16;
            frame.set_cursor_position((sections[1].x.saturating_add(7).saturating_add(col)
                .min(sections[1].right().saturating_sub(1)),
                sections[1].y.saturating_add(row).min(sections[1].bottom().saturating_sub(1))));
        }
    } else {
        frame.render_widget(Paragraph::new(
            "  Native Rust IDE\n\n  Explorer: select a file and press Enter\n  Search: Ctrl+F\n  Git: Ctrl+G\n  Terminal: Ctrl+T\n  Commands: Ctrl+P")
            .style(Style::default().bg(BG).fg(MUTED)),sections[1]);
    }

    if app.terminal_visible && parts[1].height>1 {
        let panel=parts[1];
        let terminal_area=Rect::new(panel.x,panel.y+1,panel.width,panel.height.saturating_sub(1));
        frame.render_widget(Paragraph::new("  TERMINAL  + New   ↗ Maximize   × Close")
            .style(Style::default().bg(PANEL).fg(if app.mode==Mode::Terminal {Color::White}else {MUTED})),
            Rect::new(panel.x,panel.y,panel.width,1));
        if let Some(terminal)=&app.terminal {
            let rows=terminal.rows().into_iter().map(Line::from).collect::<Vec<_>>();
            frame.render_widget(Paragraph::new(rows).style(Style::default().bg(BG).fg(FG)),terminal_area);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn icons_and_syntax_have_native_rendering_tokens() {
        assert_eq!(file_icon("main.rs",false,false),"◆");
        assert_eq!(file_icon("src",true,true),"▾");
        assert_eq!(file_tint("main.rs",false),Color::Rgb(222,165,132));
        let line=highlight_line("fn main() { // comment }","main.rs");
        assert!(line.spans.iter().any(|span| span.style.fg == Some(KEYWORD)));
        assert!(line.spans.iter().any(|span| span.style.fg == Some(COMMENT)));
    }
}
