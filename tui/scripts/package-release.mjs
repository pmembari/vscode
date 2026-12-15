#!/usr/bin/env node
/**
 * Package an already-built, self-contained Node ESM terminal runtime.
 * No Code-OSS source, TypeScript, node_modules, Electron, code-server or
 * browser server is shipped in this portable artifact.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entry = resolve(base, 'dist/vscode-tui.mjs');
const outputDir = resolve(base, 'dist/release');
const archiveName = 'vscode-tui-node22.tar.gz';
const manifestName = 'runtime-manifest.json';

async function main() {
  const built = await stat(entry);
  if (!built.isFile() || built.size === 0) {
    throw new Error('Build dist/vscode-tui.mjs first: npm run build');
  }
  await mkdir(outputDir, { recursive: true });
  const result = spawnSync(
    'tar',
    ['-czf', resolve(outputDir, archiveName), '-C', resolve(base, 'dist'), 'vscode-tui.mjs'],
    { encoding: 'utf8' }
  );
  if (result.error || result.status !== 0) {
    throw new Error(result.error?.message || result.stderr || 'tar failed');
  }
  const { runtimeInfo } = await import('../src/runtime-contract.mjs');
  const metadata = runtimeInfo();
  if (metadata.protocol !== 1 || metadata.runtime !== 'vscode-tui' ||
      metadata.launcher?.appId !== '__vscode_tui__') {
    throw new Error('Unsupported runtime contract');
  }
  await writeFile(resolve(outputDir, manifestName), JSON.stringify(metadata, null, 2) + '\n');
  const bytes = await readFile(resolve(outputDir, archiveName));
  const sum = createHash('sha256').update(bytes).digest('hex');
  const manifestBytes = await readFile(resolve(outputDir, manifestName));
  const manifestSum = createHash('sha256').update(manifestBytes).digest('hex');
  await writeFile(resolve(outputDir, 'SHA256SUMS'), `${sum}  ${archiveName}\n${manifestSum}  ${manifestName}\n`);
  process.stdout.write(
    `Packaged ${archiveName} (${(bytes.length/1024/1024).toFixed(2)} MiB)\n`
    + `SHA256: ${sum}\n`
    + 'Runtime requirement: Node.js >=22. No source build on app launch.\n'
  );
}

main().catch(error => {
  process.stderr.write(`Package error: ${error.message}\n`);
  process.exitCode = 1;
});
