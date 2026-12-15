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

Place these two files on a GitHub Release tagged
`vscode-tui-v0.1.0`, or use the manual-only GitHub workflow
`Package VS Code TUI`. It builds just this adapter, not the whole
Electron application. The TUI Platform installer verifies the checksum,
installs it on first Code Space click and then runs it directly using
the already-installed Node.js 22+ interpreter.

**Do not run `npm run build` or `npm install` on each launch.** They are
build-time operations and have been removed from the start/test hooks.

This does not magically deliver VS Code feature parity. The original
editor language services, extension host, debugging, advanced UI, and other
services still require explicit TUI adapters.
