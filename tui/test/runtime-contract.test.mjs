import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { runtimeInfo } from '../src/runtime-contract.mjs';

test('terminal runtime declares its limited compatible capabilities', () => {
  const info = runtimeInfo();
  assert.equal(info.runtime, 'vscode-tui');
  assert.equal(info.protocol, 1);
  assert.equal(info.rendering, 'terminal');
  assert.equal(info.launcher.appId, '__vscode_tui__');
  assert.equal(info.launcher.displayName, 'VS Code TUI');
  assert.equal(info.launcher.returnShortcut, 'Ctrl+Q');
  assert.equal(info.capabilities.extensionHost, false);
  assert.equal(info.capabilities.codeServer, false);
  assert.equal(info.capabilities.electron, false);
});

test('runtime info requires no interactive tty or editor startup', () => {
  const child = spawnSync(process.execPath, ['bin/vscode-tui.mjs', '--runtime-info'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 5000,
  });
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout), runtimeInfo());
});


test('terminal application version does not require a PTY', () => {
  const child = spawnSync(process.execPath, ['bin/vscode-tui.mjs', '--version'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8', timeout: 5000,
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout.trim(), 'VS Code TUI ' + runtimeInfo().version);
});
