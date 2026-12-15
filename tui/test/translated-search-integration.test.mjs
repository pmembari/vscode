import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {TerminalWorkbench} from '../src/terminal.mjs';

test('the compiled browser-style Search button dispatches a real file search',async()=>{
 const root=await mkdtemp(join(tmpdir(),'translated-search-'));
 const t=new TerminalWorkbench(root);
 t.repaint=()=>{};
 try{
  await writeFile(join(root,'file.txt'),'one\ntoken here\n');
  await t.refreshFiles();
  await t.activateView('search');
  t.sidebarEntries();
  for(const char of 'token')await t.keypress({name:char,sequence:char});
  assert.equal(t.searchQuery,'token');
  assert.equal(t.compatSearchInput.value,'token');
  const sidebar=t.sidebarEntries();
  assert.match(sidebar[3],/Find in Files/);
  await t.handleMouse({x:8,y:6,type:'down',button:0});
  assert.equal(t.panel,'search-results');
  assert.equal(t.results.length,1);
  assert.equal(t.results[0].line,2);
  assert.equal(t.results[0].path,'file.txt');
 }finally{
  t.commands.dispose();t.workspace.dispose();
  await rm(root,{recursive:true,force:true});
 }
});
test('translated controls are compiled into the terminal runtime without a browser',async()=>{
 const {createSearchControls}=await import('../generated/search-view.mjs');
 assert.equal(typeof createSearchControls,'function');
 assert.equal('document' in globalThis,false);
});
