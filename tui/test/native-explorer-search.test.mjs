import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { LocalWorkspace } from '../src/workspace.mjs';
import { TerminalWorkbench } from '../src/terminal.mjs';

test('Explorer enters nested directories and opens original VS Code buffer', async () => {
  const root=await mkdtemp(join(tmpdir(),'vscode-explorer-'));
  try {
    await mkdir(join(root,'nested'));
    await writeFile(join(root,'nested','sample.ts'),'const marker = 42;\n');
    const t=new TerminalWorkbench(root);
    await t.refreshFiles();
    assert.equal(t.files[0].name,'nested');
    await t.enterExplorer();
    assert.equal(t.folder,'nested');
    await t.enterExplorer();
    assert.equal(t.workspace.opened.name,'nested/sample.ts');
    assert.equal(t.workspace.opened.buffer.line(0),'const marker = 42;');
    await t.parentFolder();
    assert.equal(t.folder,'.');
    t.workspace.opened.buffer.dispose();
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('workspace search excludes dependencies and does not follow symlinks', async () => {
  const root=await mkdtemp(join(tmpdir(),'vscode-search-'));
  const external=await mkdtemp(join(tmpdir(),'vscode-external-'));
  try {
    await mkdir(join(root,'src'));
    await mkdir(join(root,'node_modules'));
    await writeFile(join(root,'src','app.py'),'first line\nfind this phrase\n');
    await writeFile(join(root,'node_modules','hidden.py'),'find this phrase\n');
    await writeFile(join(external,'leak.txt'),'find this phrase\n');
    await symlink(external,join(root,'outside'));
    const ws=new LocalWorkspace(root);
    const hits=await ws.search('FIND THIS');
    assert.deepEqual(hits.map(x=>[x.path,x.line]),[['src/app.py',2]]);
    await ws.open(hits[0].path,hits[0].line);
    assert.equal(ws.opened.buffer.row,1);
    ws.opened.buffer.dispose();
  } finally {
    await rm(root,{recursive:true,force:true});
    await rm(external,{recursive:true,force:true});
  }
});

test('search keyboard enters real results without browser or dev server', async () => {
  const root=await mkdtemp(join(tmpdir(),'vscode-keyboard-'));
  try {
    await writeFile(join(root,'test.txt'),'alpha\nbeta token\n');
    const t=new TerminalWorkbench(root);
    await t.refreshFiles();
    t.repaint=()=>{};
    await t.keypress({ctrl:true,name:'f'});
    for(const c of 'token')await t.keypress({name:c,sequence:c});
    await t.keypress({name:'return'});
    assert.equal(t.panel,'search-results');
    assert.equal(t.results.length,1);
    await t.keypress({name:'return'});
    assert.equal(t.focus,'editor');
    assert.equal(t.workspace.opened.buffer.row,1);
    t.workspace.opened.buffer.dispose();
  } finally { await rm(root,{recursive:true,force:true}); }
});
