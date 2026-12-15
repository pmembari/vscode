#!/usr/bin/env node
// Native terminal presentation for the VS Code source fork.
// Production launches NEVER build, install dependencies, watch sources,
// start code-server, or open a browser. The core is compiled once, offline.
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export async function main(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(
      'Usage: vscode-tui [workspace]\n' +
      'Production runtime: no build, watch, localhost, or code-server.\n' +
      'Compile once using npm run build in the tui directory.\n'
    );
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write('vscode-tui requires an interactive terminal (Kitty recommended).\n');
    process.exitCode = 2;
    return;
  }
  const workspace = realpathSync(resolve(argv[0] ?? '.'));
  let TerminalWorkbench;
  try {
    ({ TerminalWorkbench } = await import('../src/terminal.mjs'));
  } catch (error) {
    if (error?.code === 'ERR_MODULE_NOT_FOUND' &&
        (String(error.message).includes('generated/core.mjs'))) {
      process.stderr.write(
        'VS Code terminal core is not built. Run npm run build ONCE ' +
        'during packaging; runtime never builds.\n'
      );
      process.exitCode = 2;
      return;
    }
    throw error;
  }
  await new TerminalWorkbench(workspace).run();
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    process.stderr.write('VS Code TUI startup failed: ' + (error?.stack || error) + '\n');
    process.exitCode = 1;
  });
}
