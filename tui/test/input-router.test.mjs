import test from 'node:test';
import assert from 'node:assert/strict';
import {TerminalInputRouter} from '../src/input-router.mjs';
import {TerminalWorkbench} from '../src/terminal.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';import {tmpdir} from 'node:os';
import {PassThrough} from 'node:stream';
import {emitKeypressEvents} from 'node:readline';

test('SGR mouse sequences split across arbitrary chunks never become keyboard text',()=>{
 const keys=[],mouse=[];
 const route=new TerminalInputRouter({onKeyboard:k=>keys.push(k),onMouse:e=>mouse.push(e)});
 for(const chunk of ['hel','lo','\x1b','[<0;2;8','M','\x1b[<0;2;8m',' world','\x1b[<64;5;9M'])
   route.feed(Buffer.from(chunk));
 assert.equal(keys.join(''),'hello world');
 assert.equal(mouse.length,3);
 assert.deepEqual([mouse[0].x,mouse[0].y,mouse[0].type],[1,7,'down']);
 assert.equal(mouse[1].type,'up');assert.equal(mouse[2].type,'wheel');
 route.close();
});
test('mouse traffic, Kitty graphics replies and terminal queries do not pollute input',()=>{
 const keys=[],mouse=[];
 const route=new TerminalInputRouter({onKeyboard:k=>keys.push(k),onMouse:e=>mouse.push(e)});
 route.feed('f\x1b_Gi=15;OK\x1b\\\x1b[?1;2c\x1b[12;34R\x1b]0;title\x07o');
 route.feed('o\x1b[<0;1;1M\x1b[<0;1;1m');
 assert.equal(keys.join(''),'foo');assert.equal(mouse.length,2);
 route.close();
});
test('arrow shortcuts, bracketed paste, Unicode and tab are retained as keyboard input',()=>{
 const keys=[],pastes=[];
 const router=new TerminalInputRouter({onKeyboard:x=>keys.push(x),onPaste:p=>pastes.push(p)});
 router.feed(Buffer.from('é\x1b[A\t\x1b[200~paste'));
 router.feed(Buffer.from('d\x1b[201~!'));
 assert.equal(keys.join(''),'é\x1b[A\t!');
 assert.deepEqual(pastes,['pasted']);
 router.close();
});
test('routed mouse interactions do not corrupt Search query',async()=>{
 const root=await mkdtemp(join(tmpdir(),'raw-input-'));
 const workbench=new TerminalWorkbench(root);workbench.repaint=()=>{};
 try{
  await writeFile(join(root,'readme.txt'),'Hello world');
  await workbench.refreshFiles();await workbench.activateView('search');
  const pending=[];
  const router=new TerminalInputRouter({
   onKeyboard:chunk=>pending.push(workbench.keypress({name:chunk,sequence:chunk})),
   onMouse:e=>pending.push(workbench.handleMouse(e))
  });
  for(const char of 'hello')router.feed(char);
  await Promise.all(pending);pending.length=0;
  router.feed('\x1b[<0;2;8M');
  await Promise.all(pending);
  assert.equal(workbench.searchQuery,'hello');
  assert.equal(workbench.searchQuery.includes(';'),false);
  router.close();
 }finally{workbench.commands.dispose();workbench.workspace.dispose();await rm(root,{recursive:true,force:true});}
});

test('real readline stream receives only keys after raw Kitty traffic is demultiplexed',()=>{
 const keys=[],mouse=[];
 const keyboard=new PassThrough();
 emitKeypressEvents(keyboard);
 keyboard.on('keypress',(text,key)=>keys.push({text,name:key.name}));
 keyboard.resume();
 const router=new TerminalInputRouter({
   onKeyboard:chunk=>keyboard.write(chunk),
   onMouse:event=>mouse.push(event)
 });
 const ESC=String.fromCharCode(27);
 for(const chunk of ['fi',ESC,'[<0;2;8','M','nd',ESC+'[<0;2;8m',ESC+'[?25l']){
   router.feed(chunk);
 }
 assert.equal(keys.map(key=>key.text).join(''),'find');
 assert.equal(mouse.length,2);
 assert.equal(mouse[0].type,'down');
 assert.equal(mouse[1].type,'up');
 router.close();keyboard.destroy();
});
