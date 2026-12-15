# VS Code source fork — terminal runtime release packaging

The original Code-OSS editor source remains under `src/vs/`. The
`tui/` directory is a **work-in-progress terminal presentation adapter**.
It already uses the upstream `PieceTreeTextBuffer` model but **is not
a fully ported VS Code workbench or extension host**.

## Build once, run many times

```bash
cd tui
npm install --workspaces=false
npm run build            # builds original VS Code piece-tree and packages TUI
npm test                 # verifies editor adapter; does NOT rebuild
npm start -- ..          # runs the already-built artifact; does NOT rebuild
```

The optimized output is `tui/dist/vscode-tui.mjs`, a single bundled Node
module using only Node's built-ins at runtime. There is **no** `code-server`,
Electron process, localhost server, `pnpm watch`, TypeScript compilation,
or esbuild process when starting the IDE.

## Package for TUI Platform / Rocky Linux

```bash
npm run package:release
ls -lh dist/release/
```

The release directory contains:

- `vscode-tui-node22.tar.gz` (bundled editor runtime only)
- `SHA256SUMS` (SHA-256 integrity file)
- `runtime-manifest.json` (protocol, app ID and truthful capability declaration)

Place these three files on a GitHub Release tagged
`vscode-tui-v0.1.1`, or use the manual-only GitHub workflow
`Package VS Code TUI`. It builds just this adapter, not the whole
Electron application. The TUI Platform installer verifies the checksum,
installs it when the dedicated **Apps → VS Code TUI** tile is clicked, then runs it using
the already-installed Node.js 22+ interpreter.

**Do not run `npm run build` or `npm install` on each launch.** They are
build-time operations and have been removed from the start/test hooks.

This does not magically deliver VS Code feature parity. The original
editor language services, extension host, debugging, advanced UI, and other
services still require explicit TUI adapters.

## Separate app identities

TUI Platform displays **Croft** and **VS Code TUI** as separate built-in
terminal applications. The original desktop **Visual Studio Code** continues
to come from the host operating system's desktop application catalog. Neither
terminal application launches or installs code-server or desktop Electron.
The terminal adapter declares its app ID as `__vscode_tui__` using
`node dist/vscode-tui.mjs --runtime-info`; TUI Platform checks the runtime
protocol before suspending Kitty. `--version` also works without a terminal.

The manual GitHub workflow publishes the prebuilt release. **Committing code
alone does not publish a release**, and the terminal adapter does not provide
full desktop VS Code extension-host or debugger support.

## Native Explorer and Search milestone

The terminal adapter now supports a navigable, recursively traversable file
Explorer (Enter to open a directory or file; Backspace to move to its parent),
in-workspace text search via Ctrl+F, and Enter to open a matching result at
its line. Search is bounded (up to 2,000 files, files <= 1 MiB, 100 results)
and excludes common dependency/cache directories. Symbolic links are never
followed when walking. Its editor continues to use the original VS Code
piece-tree buffer. Ctrl+G opens real Git status. Ctrl+Q returns to TUI
Platform. Rendering remains native ANSI/Kitty with no Electron or code-server.

These are native adapters, **not** a full port of VS Code's original
service registry, extension host, LSP stack, debug adapter or browser
workbench. The runtime manifest explicitly reports current functionality.

## Upstream command primitives

F1 or Ctrl+P opens the terminal command palette. It uses the original VS Code CommandsRegistry and fuzzy matcher; Editor: Inspect Word uses the original word helper. Only registered terminal actions are available. This is not the full workbench command service or language server integration.

## Self-contained TUI Platform compatibility tests

VS Code TUI is developed and tested exclusively in this repository. TUI Platform
is an external consumer, not a required test environment.

Run from tui/:

```bash
npm run build
npm test
npm run test:compat
npm run test:release
```

The compatibility tests verify bundled CLI metadata, protocol 1, the dedicated
app ID, terminal-only invocation behavior, and accurate capability declarations.
The release checks verify its one-file archive, manifest, and SHA-256 integrity.
All checks run without a TUI Platform checkout, running Kitty, Electron, or
code-server. They do not prove full VS Code feature parity or graphical UI fidelity.

Future work should focus on translating original VS Code services and views
to native terminal rendering. If host compatibility changes, test the contract
here before requesting any TUI Platform modifications.

## Native workbench layout milestone

The terminal renderer now presents a VS Code-style top menu, compact activity
rail, open-file tabs, blue status bar (cursor position and file extension),
and a command-palette overlay. Ctrl+Tab switches open buffers, Ctrl+W closes
a clean tab, Ctrl+B toggles the Explorer sidebar, and F1 / Ctrl+P opens the
palette. Dirty tabs cannot be silently closed. All editor buffers continue to
use the original VS Code piece-tree text model, and the protocol 1 host contract
is unchanged.

This is a **terminal-native representation**, not the original DOM workbench
or extension host. Rail icons are currently visual markers; do not interpret
them as implemented clickable Debug/Extensions views. Syntax highlighting,
IntelliSense and mouse event routing are not yet integrated.

## Native mouse milestone

Kitty SGR mouse events (1006) are enabled while the workbench is active and
disabled on exit. Left-click Explorer files/folders, search results, tabs and
the editor; wheel-scroll the active region; drag the sidebar boundary to resize.
Activity rail clicks select Explorer, Search, Source Control, or command palette
where implemented. Unsupported icons show a status message instead of
pretending to launch extension/debug functionality. Mouse events are decoded,
bounded and tested directly here without a TUI Platform checkout.

## Activity rail integration tests

The rail now uses a shared view registry and a 6-cell width. Each entry occupies
three terminal rows to improve hit targets. Explorer, Search and Source Control
navigate to real views; the remaining entries state clearly that the original
VS Code services are not yet ported. All entries have headless unit tests,
including mouse routing and missing-service behavior. Native icon graphics
and the extension host remain future work.

### Workbench interaction test policy

Every activity-bar item is tested for its visible target, mouse route, and
whether the corresponding service exists. Explorer, workspace Search and Git
status are implemented and covered. Debug, Extensions, Testing, Remote,
Terminal and Settings explicitly report unavailable until their upstream VS
Code services have genuine terminal adapters. Git status no longer incorrectly
reports a clean tree when the workspace is not a Git repository. The test job
runs only from this fork, on TUI changes, and never invokes TUI Platform.

### Activity bar icon presentation

The temporary three-row Unicode box drawings have been removed. Each view is
mapped to its original VS Code Codicon ID (from `src/vs/base/common/codicons.ts`)
and renders as a compact, neutral fallback glyph in terminal-only mode. The
same registry drives mouse hit testing and availability. The Codicon font is a
browser asset and is **not** bundled with this Node TUI runtime; graphical
Kitty icon rasterization is a separate, unimplemented backend, not a feature
claimed by these tests. The adapter retains the protocol 1 host contract.

Native activity-bar fallback glyphs have no character-drawn borders. In a
real Kitty session, the current renderer still uses Unicode symbols: Codicon
asset IDs are defined for future image-based rendering but do not imply that
a font or PNG has been loaded. The TUI compatibility contract remains v1.

### Optional native Kitty Codicon images

The build now rasterizes the original MIT-licensed VS Code Codicon font using
`@vscode/codicons` and `@napi-rs/canvas` **at build time only**. All generated
PNG data is embedded in the single Node.js runtime bundle, so users need no
font installation, image library, Chromium, Electron, or code-server. When
running in Kitty, 40×40 transparent Codicons replace text glyph fallbacks via
the Kitty Graphics Protocol. Set `VSCODE_TUI_GRAPHICS=0` to disable graphical
icons. Other terminals continue to use simple one-line Unicode symbols.

This is icon rendering only; unavailable VS Code services remain unavailable.
The runtime protocol and TUI Platform compatibility contract remain version 1.

## Native Git source control actions

Source Control supports local Git operations with no shell or server: select a
changed file using Up/Down or mouse, A to stage, U to unstage, Enter to view
its diff and R to refresh. Esc returns from diff. Git paths are validated
against the workspace and command output is bounded. GitHub authentication,
push/pull, merge conflict management and the original VS Code SCM provider are
not implemented.
