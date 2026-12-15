# VS Code fork: prebuilt terminal runtime

This is a **terminal-native prototype using the original VS Code piece-tree
buffer**, not the entire graphical VS Code workbench or its JavaScript
extension host. It must not be advertised as full VS Code.

## One-time build (not at startup)

The `tui/` package is a **production artifact boundary**. Build only
when publishing a new version, not when Code Space is clicked:

```bash
cd vscode/tui
npm install --workspaces=false
npm run build
npm test
npm run pack:production
```

The `npm pack` tarball contains `bin/`, `src/` and
`generated/core.mjs`, but **not** the 1+ GiB VS Code source tree, native
dev dependencies, Electron or code-server. The terminal program has zero
runtime NPM dependencies and requires Node 22+ on the host.

To run the prebuilt artifact from a source checkout:

```bash
node bin/vscode-tui.mjs /path/to/project
```

**Do not use** `pnpm watch`, `npm run dev`, `code-server`, or
`uv run` for the terminal editor. The startup path does not build
or resolve packages. `--help` works even without a compiled core.

TUI Platform may point to a release installation through
`TUI_PLATFORM_VSCODE_TUI_SOURCE=/path/to/unpacked/package` and select
`TUI_PLATFORM_CODE_SPACE_ENGINE=vscode-tui`. A parent TUI suspends itself
and starts Node directly on its existing PTY, then resumes when the user
exits with Ctrl+Q.

## Missing functionality

The terminal renderer is **not the original VS Code UI**. Workbench
layout, tabs, source control views, terminal processes, Webview,
extension-host APIs, debug adapters and LSP integration need genuine
terminal adapters. The production package makes startup predictable;
it does not add those IDE features. Those must be implemented and
verified before making this the default Code Space engine.
