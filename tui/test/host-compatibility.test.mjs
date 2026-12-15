import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { runtimeInfo } from '../src/runtime-contract.mjs';

const base = fileURLToPath(new URL('../', import.meta.url));
const entry = resolve(base, 'dist/vscode-tui.mjs');
function invoke(args) {
  const result = spawnSync(process.execPath, [entry, ...args], {
    cwd: base, encoding: 'utf8', timeout: 5000,
    env: { ...process.env, CI: 'true' },
  });
  assert.equal(result.error, undefined);
  return result;
}
test('prebuilt runtime exists for direct host launching', () => {
  assert.ok(statSync(entry).isFile());
});
test('bundled CLI reports compatible host protocol and truthful capabilities', () => {
  const result = invoke(['--runtime-info']);
  assert.equal(result.status, 0, result.stderr);
  const info = JSON.parse(result.stdout);
  assert.deepEqual(info, runtimeInfo());
  assert.equal(info.runtime, 'vscode-tui');
  assert.equal(info.protocol, 1);
  assert.equal(info.rendering, 'terminal');
  assert.equal(info.workspaceArgument, true);
  assert.equal(info.launcher.appId, '__vscode_tui__');
  assert.equal(info.launcher.returnShortcut, 'Ctrl+Q');
  assert.equal(info.launcher.installation, 'on-demand-release');
  assert.equal(info.nodeMajor, 22);
  assert.equal(info.capabilities.editor, true);
  for (const service of ['codeServer', 'electron', 'extensionHost', 'debugger']) {
    assert.equal(info.capabilities[service], false, service);
  }
});
test('CLI metadata works without PTY or host application', () => {
  const help = invoke(['--help']);
  const version = invoke(['--version']);
  assert.equal(help.status, 0, help.stderr);
  assert.match(help.stdout, /workspace/);
  assert.equal(version.status, 0, version.stderr);
  assert.equal(version.stdout.trim(), 'VS Code TUI ' + runtimeInfo().version);
});
test('interactive startup without a PTY fails predictably', () => {
  const result = invoke([base]);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /requires an interactive terminal/);
});
