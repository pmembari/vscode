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
