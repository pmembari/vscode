# VS Code — experimental native TUI

This code belongs to **pmembari/vscode** itself. It is an initial
terminal-native presentation prototype for the source fork, with no GUI,
browser, Electron or HTTP server.

## Run

```bash
node tui/bin/vscode-tui.mjs /path/to/workspace
# Or:
cd tui && npm start -- /path/to/workspace
```

Features currently usable: root-directory explorer, open UTF-8 files,
edit text, save, and Git status. TUI Platform can suspend itself, launch
this command on the same terminal PTY, and resume afterward.

Shortcuts: Ctrl+O explorer, Enter open, Ctrl+E explorer, Ctrl+G Git,
Ctrl+S save, Ctrl+Q return to TUI Platform.

## Important implementation boundary

This initial terminal surface **does not yet use VS Code's production
`TextModel` or Node extension host**, which remain under `src/vs/`.
It is intentionally explicit about this gap: displaying a file in
terminal cells is not the same as porting VS Code's whole editor workbench.
The next stage must replace `tui/src/buffer.mjs` with an adapter around
the compiled piece-tree model and connect the existing editor services
and extension-host lifecycle. This is a staged port, not a feature-complete
terminal version of VS Code.

The TUI entry point is in this repository rather than in Croft.
No Rust build or Python Croft is involved.
