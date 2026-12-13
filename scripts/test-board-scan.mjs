import { test } from 'node:test';
import assert from 'node:assert/strict';
import { square, moves } from '../board-scan.mjs';

test('chess coordinates start at a8 in the top left', () => {
  assert.deepEqual(square('a8'), [0,0]);
  assert.deepEqual(square('h1'), [7,7]);
  assert.deepEqual(square('e2'), [4,6]);
  assert.deepEqual(square('e3'), [4,5]);
});
test('the scan starts with the video example and stays on the board', () => {
  assert.deepEqual(moves[0], ['e2', 'e3']);
  for (const [source, target] of moves) {
    assert.notEqual(source, target);
    for (const name of [source, target]) assert.match(name, /^[a-h][1-8]$/);
  }
});
