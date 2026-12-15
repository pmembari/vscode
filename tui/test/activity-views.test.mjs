import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {TerminalWorkbench} from '../src/terminal.mjs';
import {ACTIVITY_VIEWS,RAIL_WIDTH,activityViewAt,activityGlyphAt,activityArtAt,unavailableViewMessage} from '../src/activity-views.mjs';
import {geometry} from '../src/mouse.mjs';

test('compact rail uses upstream Codicon IDs and consistent hit targets for every section',()=>{
  const g=geometry(120,50);
  assert.equal(RAIL_WIDTH,6);
  assert.equal(g.activity,RAIL_WIDTH);
  for(let i=0;i<ACTIVITY_VIEWS.length;i++) {
    const view=ACTIVITY_VIEWS[i];
    const y=view.id==='settings'?47:4+i*3;
    assert.equal(activityViewAt(y,50)?.id,view.id);
    assert.equal(activityGlyphAt(y,50),view.fallback);
    assert.equal(activityArtAt(y,50),view.fallback);
    assert.ok(view.codicon.length > 2);
    assert.ok(!('art' in view));
  }
  assert.equal(activityViewAt(1,50),null);
  assert.equal(activityViewAt(49,50),null);
  for(let i=0;i<8;i++) assert.equal(activityViewAt(4+i*2,28)?.id,ACTIVITY_VIEWS[i].id);
  assert.equal(activityViewAt(25,28)?.id,'settings');
});
test('all supported rail actions invoke functional views',async()=>{
  const root=await mkdtemp(join(tmpdir(),'vscode-views-'));
  const t=new TerminalWorkbench(root);t.repaint=()=>{};
  try {
    await writeFile(join(root,'file.txt'),'search me');
    await t.refreshFiles();
    for(const [id,panel,focus] of [['explorer','explorer','explorer'],['search','search-input','search'],['source','git','git']]) {
      assert.equal(await t.activateView(id),true);
      assert.equal(t.activeView,id);
      assert.equal(t.panel,panel);
      assert.equal(t.focus,focus);
    }
    t.searchQuery='search me';
    await t.runSearch();
    assert.equal(t.results.length,1);
    assert.equal(t.panel,'search-results');
    assert.equal(t.results[0].path,'file.txt');
  } finally {t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});
test('unported VS Code sections never masquerade as working services',async()=>{
  const root=await mkdtemp(join(tmpdir(),'vscode-disabled-'));
  const t=new TerminalWorkbench(root);t.repaint=()=>{};
  try{
    await t.refreshFiles();
    for(const view of ACTIVITY_VIEWS.filter(x=>!x.available)){
      const previous=t.activeView;
      assert.equal(await t.activateView(view.id),false);
      assert.equal(t.activeView,previous);
      assert.match(t.status,/not yet ported/);
      assert.ok(unavailableViewMessage(view).includes(view.label));
    }
  }finally{t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});
test('mouse clicks route all available rail sections using same geometry',async()=>{
  const root=await mkdtemp(join(tmpdir(),'vscode-rail-mouse-'));
  const t=new TerminalWorkbench(root);t.repaint=()=>{};
  try {
    await t.refreshFiles();
    const h=Math.max(14,process.stdout.rows||28);
    const step=h<35?2:3;
    for(const [i,panel] of [[0,'explorer'],[1,'search-input'],[2,'git']]) {
      await t.handleMouse({x:2,y:4+i*step,type:'down',button:0});
      assert.equal(t.panel,panel);
    }
    await t.handleMouse({x:2,y:4+3*step,type:'down',button:0});
    assert.equal(t.lastUnavailable,'debug');
  }finally{t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});

test('Git view reports missing repository rather than showing a false clean status',async()=>{
  const root=await mkdtemp(join(tmpdir(),'vscode-git-view-'));
  const t=new TerminalWorkbench(root);t.repaint=()=>{};
  try {
    await t.refreshFiles();
    await t.activateView('source');
    assert.match(t.gitLines.join('\n'),/Source Control unavailable/);
    assert.equal(t.activeView,'source');
  } finally {t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});

test('unavailable sections preserve the active view and show a useful message',async()=>{
  const root=await mkdtemp(join(tmpdir(),'vscode-same-view-'));
  const t=new TerminalWorkbench(root);t.repaint=()=>{};
  try {
    await t.refreshFiles();
    await t.activateView('search');
    const before=t.activeView;
    await t.handleMouse({x:2,y:4+3*(28<35?2:3),type:'down',button:0});
    assert.equal(t.activeView,before);
    assert.equal(t.lastUnavailable,'debug');
    assert.match(t.viewAnnouncement,/requires original VS Code services/);
  } finally {t.commands.dispose();t.workspace.dispose();await rm(root,{recursive:true,force:true});}
});

test('native terminal snapshot has no box-drawn activity icons',async()=>{
  const root=await mkdtemp(join(tmpdir(),'vscode-snapshot-'));
  const t=new TerminalWorkbench(root);
  let snapshot='';
  const previous=process.stdout.write;
  try {
    t.repaint=TerminalWorkbench.prototype.repaint.bind(t);
    process.stdout.write=(data)=>{snapshot+=String(data);return true;};
    t.repaint();
    for(const shape of ['╭──╮','╰──╯','╭┬─╮','╰┴─╯']) assert.ok(!snapshot.includes(shape),shape);
    assert.ok(snapshot.includes('VS CODE'));
  } finally {
    process.stdout.write=previous;
    t.commands.dispose();t.workspace.dispose();
    await rm(root,{recursive:true,force:true});
  }
});
