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
- Workspace browsing with directory traversal and mouse selection.
- Rope-backed file editing (Unicode, cursor movement, insert/delete/backspace),
  saving, dirty indicators and tab switching.
- Recursive bounded text search; open a result at its source line.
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
| Ctrl+Q | Exit |
| Enter (Explorer) | Open folder/file |
| Backspace (Explorer) | Parent folder |
| Enter (Search results) | Open match |
| i (normal mode) | Enter editor typing mode |
| Esc | Leave current input mode |

This is a native **development foundation**, not yet a VS Code-compatible
extension host. Git, Debug Adapter Protocol, Language Server Protocol,
Testing, Remote Explorer, integrated PTY and VSIX activation require
independent backend integrations. The source and terminal UI do not contain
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
