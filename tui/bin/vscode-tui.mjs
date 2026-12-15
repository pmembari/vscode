#!/usr/bin/env node
// Native terminal presentation for the VS Code source fork.
// It is deliberately *not* Electron, a browser or code-server.
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { runtimeInfo } from '../src/runtime-contract.mjs';
import { TerminalWorkbench } from '../src/terminal.mjs';

export function main(argv = process.argv.slice(2)) {
  if (argv.includes('--runtime-info')) {
    process.stdout.write(JSON.stringify(runtimeInfo()) + '\n');
    return;
  }
  if (argv.includes('--version')) {
    process.stdout.write('VS Code TUI ' + runtimeInfo().version + '\n');
    return;
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write('Usage: node tui/bin/vscode-tui.mjs [--runtime-info | --version | workspace]\n');
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write('vscode-tui requires an interactive terminal (Kitty recommended).\n');
    process.exitCode = 2;
    return;
  }
  const workspace = realpathSync(resolve(argv[0] ?? '.'));
  new TerminalWorkbench(workspace).run();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
