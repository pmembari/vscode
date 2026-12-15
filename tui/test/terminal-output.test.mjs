import assert from 'node:assert/strict';
import test from 'node:test';
import { changedFrameRows } from '../src/terminal.mjs';

test('rendering a keystroke updates only the changed terminal rows', () => {
  const old = ['header', 'sidebar  A', 'file line 1', 'status'];
  const current = ['header', 'sidebar  A', 'file line 2', 'status'];
  assert.deepEqual(changedFrameRows(old, current), [2]);
  assert.deepEqual(changedFrameRows(old, current, true), [0, 1, 2, 3]);
  assert.deepEqual(changedFrameRows(current, current), []);
});
