# VS Code-to-TUI compatibility engine (incremental)

This directory contains a first, **build-time** compatibility layer. It is not a
complete Code-OSS port or a claim that arbitrary VS Code browser components can
run in a terminal.

## Implemented

- TypeScript AST analysis with source-located diagnostics and a bounded
  transitive-import report (native, adapter candidate, blocked).
- Conservative transformation of literal `document.createElement('button')`
  and a small set of additional terminal element tags into
  `tui.document.createElement(...)`.
- Native virtual terminal elements with append/remove, text/value, attributes,
  class tokens, event listeners, focus and mouse/keyboard dispatch.
- Cell-based layout and hit testing with no browser globals.
- A Search input and Find button built from `compat/search-view.ts`, compiled
  into `generated/search-view.mjs`, and used by the existing Kitty workbench.
  The button is backed by the real workspace search operation.

## Build and inspect

From the repository root:

```bash
cd tui
npm install --workspaces=false
npm run build
npm test
npm run compat:report
node compiler/cli.mjs --entry src/vs/editor/common/core/range.ts --max-modules 100 --json
```

The analyzer's entry paths are relative to the repository root, not `tui/`.
For another component:

```bash
node compiler/cli.mjs --entry src/vs/workbench/browser/parts/editor/editorPart.ts --max-modules 100 --json
```

Unsupported APIs produce diagnostics. The compiler deliberately refuses
unsupported document operations, browser globals, Electron imports, JSX, and
dynamic imports rather than producing a clickable but nonfunctional facade.

## Boundaries and next steps

The AST transform does not provide whole-program type checking, symbol binding,
full browser DOM/CSS, Monaco's editor view, Electron IPC, extension activation,
debugging or PTY integration. A successful transpilation of one file is **not**
a guarantee that its dependency graph can run in the TUI.

A future compatibility layer must map VS Code service injection, import
resolution, menu/command contributions, configuration, workbench layouts,
extension-host APIs and native platform services. Do not mark a feature as
implemented until its real operation has an end-to-end test. The browser-free
Node.js release format and TUI Platform protocol remain unchanged.

## Raw Kitty input and native terminal (December 2026)

The runtime now has a **single stdin reader**, `TerminalInputRouter`. It separates
SGR mouse presses/releases/wheels from keyboard input before passing keyboard
bytes to readline, which prevents mouse coordinates from appearing in Search.
Kitty graphics replies and terminal queries are also filtered. Bracketed paste
is delivered as text without the framing sequences.

The activity-bar Terminal opens an interactive shell inside the same TUI. On
Linux the launch path uses util-linux `script` to allocate a **real PTY**
without Electron, Chromium, code-server or a native Node addon. The terminal
buffer supports common ANSI cursor/erase sequences, keyboard input and shell
output; rendering remains text-cell based and does not implement full xterm
emulation, rich SGR colors, PTY cell-size ioctl resizing or mouse reporting to
terminal applications. The visual viewport adjusts on resize, but complex
full-screen curses programs may not fit until those capabilities are ported.
If `script` or the configured shell is not installed, the Terminal panel
reports its spawn error rather than showing a fake shell.

For user acceptance, test clicks and typing **in Kitty itself**. Automated
SGR replay and PTY integration tests protect protocol handling, but they are
not equivalent to a live graphical session on each user's terminal.
