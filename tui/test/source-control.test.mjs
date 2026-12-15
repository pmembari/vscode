import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {LocalWorkspace} from '../src/workspace.mjs';
import {TerminalWorkbench} from '../src/terminal.mjs';
function git(root,...args){const r=spawnSync('git',['-C',root,...args],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);}
async function repo(){
 const root=await mkdtemp(join(tmpdir(),'vscode-git-actions-'));
 git(root,'init','-q');git(root,'config','user.email','tui@example.invalid');
 git(root,'config','user.name','TUI Test');
 await writeFile(join(root,'file.txt'),'original\n');
 git(root,'add','file.txt');git(root,'commit','-qm','initial');
 await writeFile(join(root,'file.txt'),'original\nnew line\n');
 return root;
}
test('real Git action can stage, unstage and diff without shells',async()=>{
 const root=await repo(),ws=new LocalWorkspace(root);
 try{
  assert.match(await ws.gitStatus(),/file\.txt/);
  assert.match(await ws.gitDiff('file.txt'),/new line/);
  await ws.gitStage('file.txt');
  assert.match(await ws.gitStatus(),/M  file\.txt/);
  assert.match(await ws.gitDiff('file.txt'),/new line/);
  await ws.gitUnstage('file.txt');
  assert.match(await ws.gitStatus(),/ M file\.txt/);
  await assert.rejects(ws.gitStage('../outside.txt'),/outside workspace/);
 }finally{ws.dispose();await rm(root,{recursive:true,force:true});}
});
test('Source Control view handles stage and diff via keyboard',async()=>{
 const root=await repo(),t=new TerminalWorkbench(root);t.repaint=()=>{};
 try{
  await t.refreshFiles();await t.activateView('source');
  assert.equal(t.panel,'git');
  await t.keypress({name:'down'});await t.keypress({name:'a'});
  assert.match(t.status,/Staged file\.txt/);
  await t.keypress({name:'return'});
  assert.equal(t.panel,'git-diff');
  assert.match(t.diffLines.join('\n'),/new line/);
  await t.keypress({name:'escape'});assert.equal(t.panel,'git');
  await t.keypress({name:'u'});assert.match(t.status,/Unstaged file\.txt/);
 }finally{t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});
