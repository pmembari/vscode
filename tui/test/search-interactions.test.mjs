import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, readFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {TerminalWorkbench} from '../src/terminal.mjs';

test('Search mouse selects query, executes search and opens the clicked result',async()=>{
 const root=await mkdtemp(join(tmpdir(),'vscode-search-mouse-'));
 const t=new TerminalWorkbench(root);t.repaint=()=>{};
 try{
  await writeFile(join(root,'file.txt'),'first\nTarget token\n');
  await t.refreshFiles();await t.activateView('search');
  const g=(await import('../src/mouse.mjs')).geometry(process.stdout.columns,process.stdout.rows);
  await t.handleMouse({x:g.activity+3,y:4,type:'down',button:0});
  assert.equal(t.focus,'search');assert.equal(t.searchField,'query');
  for(const c of 'token')await t.keypress({name:c,sequence:c});
  await t.handleMouse({x:g.activity+4,y:6,type:'down',button:0});
  assert.equal(t.panel,'search-results');assert.equal(t.results.length,1);
  await t.handleMouse({x:g.activity+4,y:9,type:'down',button:0});
  assert.equal(t.workspace.opened.name,'file.txt');
  assert.equal(t.workspace.opened.buffer.row,1);
 }finally{t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});

test('Search Ctrl+H replaces real matching content and refreshes results',async()=>{
 const root=await mkdtemp(join(tmpdir(),'vscode-replace-'));
 const t=new TerminalWorkbench(root);t.repaint=()=>{};
 try{
  await writeFile(join(root,'file.txt'),'Alpha alpha\n');
  await t.refreshFiles();
  await t.keypress({ctrl:true,name:'f'});
  for(const c of 'alpha')await t.keypress({name:c,sequence:c});
  await t.keypress({name:'return'});
  assert.equal(t.results.length,1);
  await t.keypress({ctrl:true,name:'h'});
  assert.equal(t.searchField,'replacement');
  for(const c of 'beta')await t.keypress({name:c,sequence:c});
  await t.keypress({ctrl:true,name:'return'});
  assert.equal(await readFile(join(root,'file.txt'),'utf8'),'beta beta\n');
  assert.equal(t.results.length,0);
  assert.match(t.status,/Replaced 2 occurrences/);
 }finally{t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});
