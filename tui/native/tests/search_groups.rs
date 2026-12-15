use std::fs;
use std::time::{SystemTime,UNIX_EPOCH};
use crossterm::event::{MouseEvent,MouseEventKind,MouseButton,KeyModifiers,KeyCode,KeyEvent};
use ratatui::backend::TestBackend;
use ratatui::Terminal;
use vscode_native_tui::app::SearchRow;
use vscode_native_tui::{App,Mode,Panel,Workspace};

fn fixture()->std::path::PathBuf {
    let path=std::env::temp_dir().join(format!(
        "native-group-search-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
    fs::create_dir_all(&path).unwrap();
    path
}
fn click(x:u16,y:u16)->MouseEvent {
    MouseEvent{kind:MouseEventKind::Down(MouseButton::Left),
        column:x,row:y,modifiers:KeyModifiers::NONE}
}
#[test]
fn files_group_once_and_matches_preserve_original_indices() {
    let root=fixture();
    fs::write(root.join("a.ts"),"needle here\nno\nneedle again\n").unwrap();
    fs::write(root.join("b.ts"),"needle there\n").unwrap();
    let mut app=App::new(Workspace::new(&root).unwrap()).unwrap();
    app.select_panel(Panel::Search).unwrap();
    app.search="needle".into();
    app.run_search().unwrap();
    let rows=app.search_rows();
    assert_eq!(rows.len(),5);
    assert_eq!(rows.iter().filter(|r|matches!(r,SearchRow::File{..})).count(),2);
    assert!(matches!(&rows[0],SearchRow::File{path,count:2,..} if path.to_string_lossy()=="a.ts"));
    assert!(matches!(&rows[3],SearchRow::File{path,count:1,..} if path.to_string_lossy()=="b.ts"));
    for row in rows.iter().filter(|row|matches!(row,SearchRow::Match{..})) {
        if let SearchRow::Match{result_index}=row {
            assert!(app.results[*result_index].path.to_string_lossy()=="a.ts"
                || app.results[*result_index].path.to_string_lossy()=="b.ts");
        }
    }
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn collapsed_group_chevron_does_not_open_file_but_title_does() {
    let root=fixture();
    fs::write(root.join("a.ts"),"needle\nneedle\n").unwrap();
    fs::write(root.join("b.ts"),"needle\n").unwrap();
    let mut app=App::new(Workspace::new(&root).unwrap()).unwrap();
    app.last_area=(90,30);
    app.select_panel(Panel::Search).unwrap();
    app.search="needle".into();
    app.run_search().unwrap();
    app.mouse(click(7,7)).unwrap(); // first file group (3 fixed rows)
    assert_eq!(app.search_rows().len(),3);
    assert!(app.document().is_none());
    assert!(matches!(app.search_rows()[0],SearchRow::File{collapsed:true,..}));
    app.mouse(click(10,8)).unwrap(); // b.ts header (first group collapsed)
    assert_eq!(app.document().unwrap().path.file_name().unwrap(),"b.ts");
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn keyboard_moves_over_grouped_results_and_opens_selected_line() {
    let root=fixture();
    fs::write(root.join("a.ts"),"needle\nother\nneedle second\n").unwrap();
    let mut app=App::new(Workspace::new(&root).unwrap()).unwrap();
    app.select_panel(Panel::Search).unwrap();
    app.search="needle".into();
    app.run_search().unwrap();
    app.key(KeyEvent::new(KeyCode::Down,KeyModifiers::NONE)).unwrap();
    app.key(KeyEvent::new(KeyCode::Down,KeyModifiers::NONE)).unwrap();
    assert_eq!(app.selected_search_row,2);
    assert_eq!(app.results[app.selected_result].path.to_string_lossy(),"a.ts");
    assert_eq!(app.results[app.selected_result].line,2);
    app.key(KeyEvent::new(KeyCode::Enter,KeyModifiers::NONE)).unwrap();
    assert_eq!(app.document().unwrap().row,2);
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn sidebar_renders_filename_once_with_highlighted_matches() {
    let root=fixture();
    fs::write(root.join("a.ts"),"needle here\nneedle again\n").unwrap();
    let mut app=App::new(Workspace::new(&root).unwrap()).unwrap();
    app.last_area=(100,30);
    app.select_panel(Panel::Search).unwrap();
    app.search="needle".into();
    app.run_search().unwrap();
    let backend=TestBackend::new(100,30);
    let mut terminal=Terminal::new(backend).unwrap();
    terminal.draw(|frame|vscode_native_tui::ui::render(frame,&app)).unwrap();
    let visible=terminal.backend().buffer().content().iter()
        .map(|cell|cell.symbol()).collect::<String>();
    assert_eq!(visible.matches("a.ts").count(),1);
    assert!(visible.contains("needle here") && visible.contains("needle again"));
    fs::remove_dir_all(root).unwrap();
}
