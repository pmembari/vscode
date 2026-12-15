import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SgrMouseDecoder,geometry,tabHit} from '../src/mouse.mjs';
import {TerminalWorkbench} from '../src/terminal.mjs';
test('SGR decoder handles split click drag wheel and release',()=>{
 const d=new SgrMouseDecoder();
 assert.deepEqual(d.feed('\x1b[<0;5;'),[]);
 const click=d.feed('7M');
 assert.equal(click.length,1);
 assert.deepEqual([click[0].x,click[0].y,click[0].type],[4,6,'down']);
 assert.equal(d.feed('\x1b[<32;5;7M')[0].type,'drag');
 assert.equal(d.feed('\x1b[<64;5;7M')[0].delta,-1);
 assert.equal(d.feed('\x1b[<0;5;7m')[0].type,'up');
});
test('geometry and tab hit tests are bounded',()=>{
 const g=geometry(100,30,true,24);
 assert.equal(g.editorStart,31);
 assert.deepEqual(tabHit([{name:'alpha.ts',buffer:{dirty:false}}],3),{index:0,close:false});
 assert.deepEqual(tabHit([{name:'alpha.ts',buffer:{dirty:false}}],13),{index:0,close:true});
 assert.equal(tabHit([],3),null);
});
test('Explorer and editor clicks open files and set cursor',async()=>{
 const root=await mkdtemp(join(tmpdir(),'vscode-mouse-'));
 const t=new TerminalWorkbench(root);
 t.repaint=()=>{};
 try{
  await mkdir(join(root,'folder'));
  await writeFile(join(root,'folder','file.ts'),'one\ntwo\n');
  await t.refreshFiles();
  await t.handleMouse({x:geometry().activity+1,y:3,type:'down',button:0});
  assert.equal(t.folder,'folder');
  await t.handleMouse({x:geometry().activity+1,y:3,type:'down',button:0});
  assert.equal(t.workspace.opened.name,'folder/file.ts');
  const g=geometry(process.stdout.columns,process.stdout.rows,true,null);
  await t.handleMouse({x:g.editorStart+7,y:4,type:'down',button:0});
  assert.equal(t.workspace.opened.buffer.row,1);
  assert.equal(t.workspace.opened.buffer.column,1);
 }finally{t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});

test('top menu opens filtered native command palette',async()=>{
 const root=await mkdtemp(join(tmpdir(),'vscode-mouse-menu-'));
 const t=new TerminalWorkbench(root);
 t.repaint=()=>{};
 try {
  await t.refreshFiles();
  const menu='  VS CODE  |  File  Edit  Selection  View  Go  Run  Terminal  Help';
  await t.handleMouse({x:menu.indexOf('File'),y:0,type:'down',button:0});
  assert.equal(t.panel,'commands');
  assert.equal(t.commandQuery,'File:');
 } finally {t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});
