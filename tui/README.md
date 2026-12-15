# Native VS Code terminal port

The terminal document adapter now uses the original VS Code PieceTreeTextBuffer and Range from this repository, bundled locally with esbuild. No independent text storage implementation or fallback.

```sh
cd tui
npm install --workspaces=false
npm run build
npm test
node bin/vscode-tui.mjs ..
```

This is the first upstream engine integration, not the full TextModel, workbench or extension host. The terminal UI is still preliminary. No Electron or HTTP server is required. Build and tests must be validated locally.
