import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runtimeInfo } from '../src/runtime-contract.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const release = resolve(root, 'dist/release');
const archive = 'vscode-tui-node22.tar.gz';
const manifest = 'runtime-manifest.json';

test('release archive contains exactly the supported bundled runtime', () => {
  const result = spawnSync('tar', ['-tzf', resolve(release, archive)], {
    encoding: 'utf8', timeout: 5000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n'), ['vscode-tui.mjs']);
});
test('manifest matches host-facing runtime identity', () => {
  assert.deepEqual(JSON.parse(readFileSync(resolve(release, manifest))), runtimeInfo());
  assert.equal(statSync(resolve(release, archive)).isFile(), true);
});
test('archive and manifest match published SHA-256 checksum list', () => {
  const lines = readFileSync(resolve(release, 'SHA256SUMS'),'ascii').trim().split('\n');
  const hashes = new Map(lines.map(line => {
    const match = /^([a-f0-9]{64})\s+\*?(.+)$/.exec(line);
    assert.ok(match, line);
    return [match[2], match[1]];
  }));
  assert.deepEqual([...hashes.keys()].sort(), [archive, manifest].sort());
  for (const name of [archive, manifest]) {
    const hash = createHash('sha256').update(readFileSync(resolve(release,name))).digest('hex');
    assert.equal(hashes.get(name), hash);
  }
});
