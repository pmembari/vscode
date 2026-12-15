# VS Code Native TUI — Rust foundation

This is a **separate native terminal application** built with Rust, Ratatui,
Crossterm and Ropey. The earlier Node.js `tui/` implementation remains
available and unchanged during migration.

## Build and launch

Requires a Rust stable toolchain. From the repository root:

```bash
cargo test --manifest-path tui/native/Cargo.toml
cargo run --manifest-path tui/native/Cargo.toml --release -- .
```

Open inside Kitty (or another modern terminal). The current implementation
uses terminal cells, not an embedded browser, Electron or code-server.

## Implemented in this first milestone

- Full-screen terminal workbench with VS Code-inspired panels, editor tabs,
  activity bar and command palette.
- Expandable workspace tree with click-to-toggle folders, keyboard selection and mouse navigation.
- Rope-backed file editing (Unicode, cursor movement, insert/delete/backspace),
  saving, dirty indicators and tab switching.
- Recursive bounded text search; open a result at its source line.
- Git status, diff, stage, unstage, commit, push and fast-forward-only pull using local Git CLI (user-triggered operations).
- Interactive native PTY bottom panel backed by portable-pty and VT100 parsing. Shell output, text input and terminal resizing work without a browser.
- Clickable top navigation for Explorer, Search, Git, Terminal and Commands.
- Keyboard and mouse handling, resize and terminal cleanup.
- Explicit workspace-boundary and symlink protection; binary and oversized
  files are rejected.
- Unit tests that exercise real files and editing operations.

## Keyboard controls

| Shortcut | Action |
| --- | --- |
| Ctrl+O | Explorer |
| Ctrl+F | Search field; Enter executes search |
| Ctrl+P | Command palette |
| Ctrl+S | Save |
| Ctrl+B | Toggle sidebar |
| Ctrl+Tab | Next tab |
| Ctrl+G | Source Control / Git status |
| Ctrl+T | Open / focus integrated PTY (Ctrl+J alias) |
| Ctrl+Q | Exit |
| Enter (Explorer) | Open folder/file |
| Backspace (Explorer) | Parent folder |
| Enter (Search results) | Open match |
| i (normal mode) | Enter editor typing mode |
| s / u (Source Control) | Stage / unstage selected file |
| d / Enter (Source Control) | Show selected Git diff |
| c (Source Control) | Write and commit staged changes |
| p / l (Source Control) | Explicit Git push / fast-forward pull |
| r (Source Control) | Refresh Git status |
| Esc | Leave current input mode |

This is a native **development foundation**, not yet a VS Code-compatible
extension host. Debug Adapter Protocol, Language Server Protocol,
Testing, Remote Explorer, VS Code extension-host compatibility and VSIX activation
require independent backend integrations. Native Git and integrated PTY are now
implemented but they are not the original VS Code backend services. Full-screen
terminal app compatibility, terminal mouse forwarding and 1:1 VS Code Codicon
rendering remain separate future milestones. The source and terminal UI do not contain
browser runtimes or VS Code's original Electron workbench.

The existing `tui/dist/vscode-tui.mjs` artifact and TUI Platform release
contract are **not replaced** by this binary. A migration to the native
executable requires separate packaging and TUI Platform compatibility tests.

## Development principles

- Keep original VS Code services behind reusable adapters where feasible.
- Never count a placeholder status line as implemented functionality.
- Test actual file operations and real protocol integrations.
- Prefer terminal-native widgets and accessible keyboard controls.
- Avoid claiming full VS Code parity until the end-to-end workflows work.

## Verification scope

Run `cargo test --manifest-path tui/native/Cargo.toml` for real workspace editing,
Git staging/commits, PTY command execution, and UI rendering. The `Native Rust TUI`
GitHub workflow also runs `cargo check` and an optimized release build.
These tests do not establish feature parity with the original VS Code application,
or pixel-exact Kitty graphical Codicon rendering.

## Native workbench improvements

- VS Code Dark+-inspired colors, highlighted activity rail, file-type symbols,
  clickable Source Control groups and stage/unstage actions.
- Drag the separator between the Explorer/Search/Git sidebar and the editor to
  resize the sidebar. Drag empty space on the Terminal header to resize its
  bottom panel. The Terminal header also has New, Maximize, and Close actions.
- Source Control separates staged changes from unstaged/untracked changes and
  uses the actual Git index. Click the [+] control to stage or [-] to unstage.
- The repository ignores `tui/native/target/`, so generated Rust build files
  should no longer fill the Source Control view after pulling the update.
- Rendering is event-driven rather than blindly refreshing every 25ms, and
  syntax-aware coloring is a minimal built-in highlighter (not Tree-sitter yet).

The activity icons are currently Unicode fallbacks. **Original graphical VS Code
Codicons via Kitty Graphics are not yet implemented in the Rust backend.**
The native IDE remains a separate application; do not assume pixel-exact parity
or VS Code extension-host compatibility.

For a reproducible local Rust build, generate and commit the application's
`Cargo.lock` once dependencies are resolved:

```bash
cargo generate-lockfile --manifest-path tui/native/Cargo.toml
git add tui/native/Cargo.lock
```
