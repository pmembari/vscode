import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalWorkspace } from '../src/workspace.mjs';
import { TerminalWorkbench } from '../src/terminal.mjs';

test('editor tabs preserve separate VS Code buffers and switch predictably', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vscode-tabs-'));
  const workspace = new LocalWorkspace(root);
  try {
    await writeFile(join(root, 'first.ts'), 'first');
    await writeFile(join(root, 'second.ts'), 'second');
    await workspace.open('first.ts');
    workspace.opened.buffer.insert('!');
    await workspace.open('second.ts');
    assert.equal(workspace.documents.length, 2);
    assert.equal(workspace.opened.buffer.text, 'second');
    assert.equal(workspace.cycleTab(-1), true);
    assert.equal(workspace.opened.buffer.text, '!first');
    assert.equal(workspace.opened.buffer.dirty, true);
    assert.equal(workspace.cycleTab(1), true);
    assert.equal(workspace.opened.name, 'second.ts');
    await workspace.open('first.ts');
    assert.equal(workspace.documents.length, 2);
    assert.equal(workspace.opened.buffer.text, '!first');
  } finally {
    workspace.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test('closing a dirty tab refuses to discard edits', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vscode-close-'));
  const workspace = new LocalWorkspace(root);
  try {
    await writeFile(join(root, 'file.txt'), 'original');
    await workspace.open('file.txt');
    workspace.opened.buffer.insert('dirty');
    assert.throws(() => workspace.closeTab(), /Save changes/);
    assert.equal(workspace.documents.length, 1);
    await workspace.save();
    assert.equal(workspace.closeTab(), true);
    assert.equal(workspace.opened, null);
  } finally {
    workspace.dispose();
    await rm(root, { recursive: true, force: true });
  }
});

test('native renderer draws workbench chrome and palette overlay', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vscode-workbench-'));
  const workbench = new TerminalWorkbench(root);
  const oldWrite = process.stdout.write;
  let output = '';
  try {
    await writeFile(join(root, 'main.ts'), 'let name = 1;');
    await workbench.workspace.open('main.ts');
    process.stdout.write = function(chunk) {
      output += String(chunk);
      return true;
    };
    workbench.repaint();
    assert.match(output, /File  Edit  Selection  View/);
    assert.match(output, /main.ts/);
    assert.match(output, /UTF-8/);
    assert.match(output, /Ln 1, Col 1/);
    output = '';
    await workbench.keypress({ ctrl: true, name: 'p' });
    assert.match(output, /Command Palette/);
    assert.match(output, /View: Explorer/);
    assert.match(output, /main.ts/);
  } finally {
    process.stdout.write = oldWrite;
    workbench.commands.dispose();
    workbench.workspace.dispose();
    await rm(root, { recursive: true, force: true });
  }
});
