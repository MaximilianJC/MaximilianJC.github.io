import assert from 'node:assert/strict';
import { test } from 'node:test';
import { swipeStep, orbitPose } from '../project-orbit.mjs';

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

test('the model moves along the arc without turning the camera on a swipe', () => {
  assert.equal(orbitPose(0).x, 0);
  assert.equal(orbitPose(0).scale, 1);
  assert.equal(orbitPose(0).label, 1);
  for (let n = 1; n <= 200; n++) {
    const right = orbitPose(n / 200), left = orbitPose(-n / 200);
    assert.ok(right.x > orbitPose((n - 1) / 200).x);
    assert.equal(right.x, -left.x);
    assert.equal(right.scale, left.scale);
    assert.ok(right.x + right.scale / 2 <= .5);
    assert.ok(right.scale >= 0 && right.scale <= 1);
    assert.ok(!('yaw' in right));
  }
});
