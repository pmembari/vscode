import test from 'node:test';
import assert from 'node:assert/strict';
import { TerminalCommands, wordAtCursor } from '../src/services.mjs';
import { CommandsRegistry } from '../generated/core.mjs';
import { DocumentBuffer } from '../src/buffer.mjs';
test('terminal commands register in upstream registry and execute', async()=>{
 let calls=0;
 const commands=new TerminalCommands([['tui.test.save','File: Save',()=>++calls]]);
 try {
  assert.ok(CommandsRegistry.getCommand('tui.test.save'));
  assert.equal(commands.search('save').length,1);
  await commands.execute('tui.test.save');
  assert.equal(calls,1);
 } finally { commands.dispose(); }
 assert.equal(CommandsRegistry.getCommand('tui.test.save'),undefined);
});
test('upstream word helper resolves cursor word',()=>{
 const b=new DocumentBuffer('const example = 1');
 try { b.setCursor(0,8); assert.equal(wordAtCursor(b).word,'example'); }
 finally { b.dispose(); }
});
