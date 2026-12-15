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
    capabilities: {
      editor: true,
      fileExplorer: true,
      gitStatus: true,
      extensionHost: false,
      codeServer: false,
      electron: false,
      debugger: false,
    },
  };
}
