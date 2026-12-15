import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';import { tmpdir } from 'node:os';
import { TerminalSession,TerminalScreen } from '../src/terminal-session.mjs';

test('PTY screen renders shell output, ANSI cursor moves, clears and resizing',()=>{
 const s=new TerminalScreen(28,5);
 s.write('Hello\r\nworld\x1b[1A\rX');
 assert.equal(s.render()[0].startsWith('Xello'),true);
 s.write('\x1b[2J');
 assert.equal(s.text().trim(),'');
 s.write('green \x1b[32mtext\x1b[0m\x1b]0;title\x07!');
 assert.match(s.text(),/green text!/);
 s.resize(15,4);assert.equal(s.render().length,4);
});
test('util-linux script executes commands in a genuine Linux PTY', {
 skip:process.platform!=='linux'||spawnSync('script',['--version'],{stdio:'ignore'}).status!==0
},async()=>{
 const root=await mkdtemp(join(tmpdir(),'vscode-pty-'));
 const session=new TerminalSession({root,shell:'/bin/sh',columns:60,rows:10});
 try{
  session.start();
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('PTY shell produced no output')),6000);
    session.on('data',()=>{
      if(session.screen.text().includes('__TUI_PTY_OK__')){
        clearTimeout(timer);resolve();
      }
    });
    session.on('failure',error=>{clearTimeout(timer);reject(error);});
    session.write('printf "__TUI_PTY_OK__\\n"\n');
  });
  assert.match(session.screen.text(),/__TUI_PTY_OK__/);
  assert.equal(session.child.spawnfile,'script');
  session.resize(55,12);assert.equal(session.screen.columns,55);
 }finally{session.close();await rm(root,{recursive:true,force:true});}
});
