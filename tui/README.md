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
