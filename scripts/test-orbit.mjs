import assert from 'node:assert/strict';
import { test } from 'node:test';
import { swipeStep, dragYaw } from '../project-orbit.mjs';

test('a short drag commits even after the finger has been held still', () => {
  for (const width of [288, 350, 560, 900]) {
    assert.equal(swipeStep(-32, width), 1);
    assert.equal(swipeStep(32, width), -1);
    assert.equal(swipeStep(12, width), 0);
    assert.equal(swipeStep(0, width), 0);
  }
  assert.equal(swipeStep(-28, 350), 1);
  assert.equal(swipeStep(-24, 288), 1);
});

test('one gesture always advances by at most one project', () => {
  for (const direction of [1, -1]) {
    assert.equal(swipeStep(direction * 900, 340), -direction);
    assert.equal(swipeStep(direction * 23, 340), 0);
  }
});

test('camera rotation follows the drag and stays bounded in either direction', () => {
  for (let distance = 1; distance <= 700; distance++) {
    const yaw = dragYaw(distance, 350);
    assert.ok(yaw < dragYaw(distance - 1, 350));
    assert.ok(Math.abs(yaw) <= .62);
    assert.equal(yaw, -dragYaw(-distance, 350));
  }
});
