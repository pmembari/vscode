use std::fs;
use std::time::{SystemTime,UNIX_EPOCH};
use crossterm::event::{MouseEvent,MouseEventKind,MouseButton,KeyModifiers};
use ratatui::backend::TestBackend;
use ratatui::Terminal;
use vscode_native_tui::{App,Panel,Workspace};

fn fixture()->std::path::PathBuf {
    let root=std::env::temp_dir().join(format!(
        "native-activity-search-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
    fs::create_dir_all(&root).unwrap();
    root
}
fn click(x:u16,y:u16)->MouseEvent {
    MouseEvent{kind:MouseEventKind::Down(MouseButton::Left),
        column:x,row:y,modifiers:KeyModifiers::NONE}
}
fn screen(app:&App)->String {
    let backend=TestBackend::new(100,30);
    let mut terminal=Terminal::new(backend).unwrap();
    terminal.draw(|frame|vscode_native_tui::ui::render(frame,app)).unwrap();
    terminal.backend().buffer().content().iter().map(|c|c.symbol()).collect()
}
#[test]
fn activity_icons_render_once_per_two_row_click_target() {
    let root=fixture();
    let mut app=App::new(Workspace::new(&root).unwrap()).unwrap();
    app.last_area=(100,30);
    let text=screen(&app);
    // Each activity glyph must be drawn exactly once, never once on
    // both lines of the two-cell activity hit target.
    assert_eq!(text.matches('▤').count(),1);
    assert_eq!(text.matches('⌕').count(),1);
    assert_eq!(text.matches('⑂').count(),1);
    assert_eq!(text.matches(">_").count(),1);
    app.mouse(click(2,5)).unwrap();
    assert_eq!(app.panel,Panel::Search);
    app.mouse(click(2,6)).unwrap();
    assert_eq!(app.panel,Panel::Search);
    app.mouse(click(2,7)).unwrap();
    assert_eq!(app.panel,Panel::Source);
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn search_replace_controls_perform_actual_changes() {
    let root=fixture();
    fs::write(root.join("a.txt"),"alpha and alpha\n").unwrap();
    fs::write(root.join("b.txt"),"alpha\n").unwrap();
    let mut app=App::new(Workspace::new(&root).unwrap()).unwrap();
    app.select_panel(Panel::Search).unwrap();
    app.search="alpha".into();
    app.run_search().unwrap();
    assert_eq!(app.results.len(),2);
    app.search_click(1,12).unwrap();
    assert!(app.search_replace_open);
    app.replace_query="beta".into();
    app.search_click(2,12).unwrap();
    assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(),"beta and beta\n");
    assert_eq!(fs::read_to_string(root.join("b.txt")).unwrap(),"beta\n");
    assert_eq!(app.results.len(),0);
    assert!(app.status.contains("Replaced 3"));
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn search_results_are_clickable_with_replace_panel_expanded() {
    let root=fixture();
    fs::write(root.join("a.txt"),"hello native IDE\n").unwrap();
    let mut app=App::new(Workspace::new(&root).unwrap()).unwrap();
    app.select_panel(Panel::Search).unwrap();
    app.search="native".into();
    app.search_replace_open=true;
    app.run_search().unwrap();
    assert_eq!(app.search_field_rows(),4);
    // Header row is y=3; first sidebar content row is y=4.
    app.mouse(click(10,8)).unwrap();
    assert!(app.document().is_some());
    fs::remove_dir_all(root).unwrap();
}
