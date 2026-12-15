import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const cwd = resolve(dirname(fileURLToPath(import.meta.url)), '..');
test('the terminal command does not build or launch a server at startup', () => {
  const pkg = JSON.parse(readFileSync(resolve(cwd, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.prestart, undefined);
  assert.equal(pkg.scripts.start, 'node bin/vscode-tui.mjs');
  const r = spawnSync(process.execPath, ['bin/vscode-tui.mjs', '--help'], {
    cwd, encoding: 'utf8'
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Production runtime/);
  const executable = readFileSync(resolve(cwd, 'bin/vscode-tui.mjs'), 'utf8');
  assert(!/\b(?:spawn|exec|fork)\s*\(/.test(executable), 'startup must not spawn build or server processes');
});
