import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalWorkspace } from '../src/workspace.mjs';

test('workspace edits require a file within the selected root', async () => {
  const root=await mkdtemp(join(tmpdir(),'vscode-tui-'));
  try {
    await writeFile(join(root,'sample.txt'),'original');
    const ws=new LocalWorkspace(root);
    await ws.open('sample.txt');
    ws.opened.buffer.insert('changed ');
    await ws.save();
    assert.equal(ws.opened.buffer.dirty,false);
    assert.throws(()=>ws.resolveWithin('../outside'),/outside workspace/);
  } finally { await rm(root,{recursive:true,force:true}); }
});
