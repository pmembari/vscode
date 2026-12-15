use std::fs;
use std::process::Command;
use std::time::{SystemTime,UNIX_EPOCH};
use vscode_native_tui::{App, Mode, Panel, Workspace};
use crossterm::event::{KeyCode,KeyEvent,KeyModifiers};

fn fixture()->std::path::PathBuf {
    let path=std::env::temp_dir().join(format!(
        "native-ide-integration-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos()));
    fs::create_dir_all(&path).unwrap();
    path
}
#[test]
fn explorer_tree_expands_without_replacing_workbench_and_opens_actual_file() {
    let root=fixture();
    fs::create_dir(root.join("src")).unwrap();
    fs::write(root.join("src/main.rs"),"let example = 1;\n").unwrap();
    let mut app=App::new(Workspace::new(&root).unwrap()).unwrap();
    assert_eq!(app.tree[0].entry.name,"src");
    app.open_selected().unwrap();
    assert_eq!(app.tree.len(),2);
    assert!(app.tree[0].expanded);
    assert_eq!(app.tree[1].entry.name,"main.rs");
    app.selected=1;
    app.open_selected().unwrap();
    assert!(app.document().is_some());
    assert_eq!(app.mode,Mode::Editor);
    app.key(KeyEvent::new(KeyCode::Char('!'),KeyModifiers::NONE)).unwrap();
    app.save().unwrap();
    assert_eq!(fs::read_to_string(root.join("src/main.rs")).unwrap(),"!let example = 1;\n");
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn source_control_actions_stage_and_unstage_real_files() {
    let root=fixture();
    let run=|args:&[&str]|{
        let output=Command::new("git").arg("-C").arg(&root).args(args).output().unwrap();
        assert!(output.status.success(),"{}",String::from_utf8_lossy(&output.stderr));
    };
    run(&["init","-q"]);
    run(&["config","user.name","Native IDE"]);
    run(&["config","user.email","ide@example.invalid"]);
    fs::write(root.join("file.txt"),"initial\n").unwrap();
    let mut app=App::new(Workspace::new(&root).unwrap()).unwrap();
    app.select_panel(Panel::Source).unwrap();
    assert_eq!(app.git_status.files.len(),1);
    app.git_action('s').unwrap();
    assert_eq!(app.git_status.files[0].index,'A');
    app.git_action('d').unwrap();
    assert!(app.git_preview.contains("+initial"));
    app.git_action('u').unwrap();
    assert_eq!(app.git_status.files[0].index,'?');
    app.git_action('s').unwrap();
    app.commit_message="initial commit".into();
    app.git_action('c').unwrap();
    assert_eq!(app.mode,Mode::CommitInput);
    app.commit_message="initial commit".into();
    app.key(KeyEvent::new(KeyCode::Enter,KeyModifiers::NONE)).unwrap();
    assert!(app.git_status.files.is_empty());
    assert!(root.join(".git").is_dir());
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn ui_renders_source_control_commands_with_native_backend() {
    let root=fixture();
    let app=App::new(Workspace::new(&root).unwrap()).unwrap();
    let backend=ratatui::backend::TestBackend::new(100,30);
    let mut terminal=ratatui::Terminal::new(backend).unwrap();
    terminal.draw(|frame| vscode_native_tui::ui::render(frame,&app)).unwrap();
    let frame=terminal.backend().buffer();
    let output=frame.content().iter().map(|cell|cell.symbol()).collect::<String>();
    assert!(output.contains("EXPLORER"));
    assert!(output.contains("Get Started"));
    fs::remove_dir_all(root).unwrap();
}
