import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';import {tmpdir} from 'node:os';
import {TerminalWorkbench} from '../src/terminal.mjs';
import {COLORS,searchGroups,formatSearchSidebar,tokenizeLine,fileIcon} from '../src/workbench-theme.mjs';

test('search rows are grouped by file and collapse without losing result identity',()=>{
 const matches=[{path:'a.ts',line:1,preview:'const query=1'},{path:'a.ts',line:4,preview:'query()'},{path:'b.ts',line:2,preview:'query here'}];
 const rows=searchGroups(matches);
 assert.equal(rows.length,5);
 assert.equal(rows[0].kind,'file');assert.equal(rows[0].count,2);
 assert.equal(rows[1].resultIndex,0);assert.equal(rows[2].resultIndex,1);
 assert.equal(rows[4].resultIndex,2);
 const collapsed=searchGroups(matches,new Set(['a.ts']));
 assert.equal(collapsed.length,3);
 assert.equal(collapsed[0].text.startsWith('▸'),true);
 assert.equal(collapsed[2].resultIndex,2);
 const sidebar=formatSearchSidebar({results:matches,collapsed:new Set(['a.ts'])});
 assert.match(sidebar[5].text,/3 matches/);
});
test('Dark+ tokens and syntax highlighting are generated without a browser',()=>{
 assert.equal(COLORS.editor,'#1f1f1f');
 assert.equal(fileIcon('app.ts'),'TS');
 const tokens=tokenizeLine('const answer = 12; // comment','ts');
 assert.ok(tokens.some(t=>t.value==='const'&&t.color===COLORS.keyword));
 assert.ok(tokens.some(t=>t.value==='12'&&t.color===COLORS.number));
 assert.ok(tokens.some(t=>t.value.startsWith('//')&&t.color===COLORS.comment));
});
test('workbench grouped search click collapses then opens correct line',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dark-search-'));
 const t=new TerminalWorkbench(root);t.repaint=()=>{};
 try{
  await writeFile(join(root,'a.ts'),'a\nneedle\nneedle\n');
  await writeFile(join(root,'b.ts'),'needle\n');
  await t.refreshFiles();await t.activateView('search');
  t.searchQuery='needle';await t.runSearch();t.sidebarEntries();
  assert.equal(t.searchRows[0].kind,'file');
  await t.handleMouse({x:8,y:9,type:'down',button:0});
  assert.equal(t.collapsedSearchFiles.has('a.ts'),true);
  t.sidebarEntries();
  assert.equal(t.searchRows[1].kind,'file');
  await t.handleMouse({x:8,y:10,type:'down',button:0});
  assert.equal(t.workspace.opened.name,'b.ts');
  assert.equal(t.workspace.opened.buffer.row,0);
 }finally{t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});
test('renderer emits Dark+ colors while retaining native workbench chrome',async()=>{
 const root=await mkdtemp(join(tmpdir(),'dark-render-'));const t=new TerminalWorkbench(root);
 const prev=process.stdout.write;let output='';
 try{
  await writeFile(join(root,'main.ts'),'const count = 42;');
  await t.workspace.open('main.ts');
  process.stdout.write=data=>{output+=String(data);return true;};
  t.repaint();
  assert.match(output,/VS CODE/);assert.match(output,/main.ts/);
  assert.match(output,/38;2;86;156;214m/); // original Dark+ keyword tint
  assert.match(output,/48;2;31;31;31m/); // editor background
 }finally{process.stdout.write=prev;t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});
