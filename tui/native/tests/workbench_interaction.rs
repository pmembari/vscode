use crossterm::event::{KeyModifiers, MouseButton, MouseEvent, MouseEventKind};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};
use vscode_native_tui::app::GitRow;
use vscode_native_tui::{App, Panel, Workspace};

fn fixture() -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "native-workbench-ui-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()
    ));
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn mouse(kind: MouseEventKind, column: u16, row: u16) -> MouseEvent {
    MouseEvent { kind, column, row, modifiers: KeyModifiers::NONE }
}

#[test]
fn sidebar_divider_can_be_dragged_without_opening_a_file() {
    let root = fixture();
    fs::write(root.join("main.rs"), "fn main() {}\n").unwrap();
    let mut app = App::new(Workspace::new(&root).unwrap()).unwrap();
    app.last_area = (120, 40);
    app.mouse(mouse(MouseEventKind::Down(MouseButton::Left),35,8)).unwrap();
    assert!(app.sidebar_dragging);
    app.mouse(mouse(MouseEventKind::Drag(MouseButton::Left),48,8)).unwrap();
    app.mouse(mouse(MouseEventKind::Up(MouseButton::Left),48,8)).unwrap();
    assert_eq!(app.sidebar_width,43);
    assert!(!app.sidebar_dragging);
    assert!(app.document().is_none());
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn terminal_splitter_resizes_without_spawning_a_placeholder_terminal() {
    let root = fixture();
    let mut app = App::new(Workspace::new(&root).unwrap()).unwrap();
    app.last_area = (120, 40);
    app.terminal_visible = true;
    let terminal_header = 40 - 1 - app.terminal_height;
    app.mouse(mouse(MouseEventKind::Down(MouseButton::Left),41,terminal_header)).unwrap();
    assert!(app.terminal_dragging);
    app.mouse(mouse(MouseEventKind::Drag(MouseButton::Left),41,18)).unwrap();
    app.mouse(mouse(MouseEventKind::Up(MouseButton::Left),41,18)).unwrap();
    assert_eq!(app.terminal_height,21);
    assert!(!app.terminal_dragging);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn git_group_rows_track_staged_and_unstaged_files_and_have_live_actions() {
    let root = fixture();
    let run = |args: &[&str]| {
        let output = Command::new("git").arg("-C").arg(&root).args(args).output().unwrap();
        assert!(output.status.success(), "{}",String::from_utf8_lossy(&output.stderr));
    };
    run(&["init","-q"]);
    run(&["config","user.name","TUI CI"]);
    run(&["config","user.email","native@example.invalid"]);
    fs::write(root.join("tracked.rs"),"before\n").unwrap();
    run(&["add","tracked.rs"]);
    run(&["commit","-qm","initial"]);
    fs::write(root.join("tracked.rs"),"after\n").unwrap();
    run(&["add","tracked.rs"]);
    fs::write(root.join("new.txt"),"untracked\n").unwrap();
    let mut app = App::new(Workspace::new(&root).unwrap()).unwrap();
    app.select_panel(Panel::Source).unwrap();
    assert_eq!(app.git_counts(),(1,1));
    let rows = app.git_rows();
    assert!(rows.iter().any(|r| matches!(r,GitRow::StagedFile(_))));
    assert!(rows.iter().any(|r| matches!(r,GitRow::ChangedFile(_))));
    let changed = rows.iter().position(|r|matches!(r,GitRow::ChangedFile(_))).unwrap();
    app.git_click(changed,(5+app.sidebar_width)-2).unwrap();
    assert_eq!(app.git_counts(),(2,0));
    let row = app.git_rows().iter().position(|r|matches!(r,GitRow::StagedHeading)).unwrap();
    app.git_click(row,10).unwrap();
    assert!(app.collapse_staged);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn renderer_draws_responsive_workbench_and_git_sections() {
    let root = fixture();
    let mut app = App::new(Workspace::new(&root).unwrap()).unwrap();
    app.last_area = (64, 20);
    app.select_panel(Panel::Source).unwrap();
    let backend = ratatui::backend::TestBackend::new(64,20);
    let mut terminal = ratatui::Terminal::new(backend).unwrap();
    terminal.draw(|frame| vscode_native_tui::ui::render(frame,&app)).unwrap();
    let output: String = terminal.backend().buffer().content().iter()
        .map(|cell|cell.symbol()).collect();
    assert!(output.contains("SOURCE CONTROL"));
    assert!(output.contains("STAGED CHANGES"));
    assert!(output.contains("CHANGES"));
    fs::remove_dir_all(root).unwrap();
}
