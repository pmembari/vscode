import assert from 'node:assert/strict';
import test from 'node:test';
import { DocumentBuffer } from '../src/buffer.mjs';

test('document edits use cursor-aware insert and deletion', () => {
  const b = new DocumentBuffer('alpha\nbeta');
  b.setCursor(0, 5);
  b.insert('!');
  assert.equal(b.text, 'alpha!\nbeta');
  b.newline();
  assert.equal(b.lineCount, 3);
  b.backspace();
  assert.equal(b.lineCount, 2);
  assert.equal(b.dirty, true);
});
