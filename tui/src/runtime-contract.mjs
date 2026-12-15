// Stable, terminal-only compatibility handshake for TUI Platform.
// This describes implemented functionality, not aspirational VS Code parity.
export function runtimeInfo() {
  return {
    runtime: 'vscode-tui',
    protocol: 1,
    version: '0.1.1',
    nodeMajor: 22,
    rendering: 'terminal',
    workspaceArgument: true,
    launcher: {
      appId: '__vscode_tui__',
      displayName: 'VS Code TUI',
      returnShortcut: 'Ctrl+Q',
      installation: 'on-demand-release',
    },
    capabilities: {
      editor: true,
      fileExplorer: true,
      gitStatus: true,
      gitStage: true,
      gitUnstage: true,
      gitDiff: true,
      recursiveExplorer: true,
      workspaceSearch: true,
      commandRegistry: true,
      commandPalette: true,
      activityBar: true,
      activityViewRouting: true,
      codiconIdentityMapping: true,
      kittyCodiconGraphics: true,
      editorTabs: true,
      statusBar: true,
      mouseInput: true,
      mouseExplorer: true,
      mouseTabs: true,
      wordInspection: true,
      extensionHost: false,
      codeServer: false,
      electron: false,
      debugger: false,
    },
  };
}
