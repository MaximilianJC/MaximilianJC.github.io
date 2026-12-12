import assert from 'node:assert/strict';
import { test } from 'node:test';
import { destination, orbitPose } from '../project-orbit.mjs';

test('one project faces the visitor at each stop in either direction', () => {
  for (let stop = -12; stop <= 12; stop++) {
    const poses = [0,1,2].map(i => orbitPose(i, stop));
    const active = poses[(stop % 3 + 3) % 3];
    assert.equal(poses.filter(Boolean).length, 1);
    assert.equal(active.scale, 1);
    assert.equal(active.label, 1);
    assert.equal(Math.abs(active.x) + Math.abs(active.y) + Math.abs(active.yaw), 0);
  }
});

test('a full turn preserves poses and keeps the rear model out of the viewport', () => {
  for (let n = -768; n <= 768; n++) {
    const at = n / 256;
    const poses = [0,1,2].map(i => orbitPose(i, at));
    assert.deepEqual(poses, [0,1,2].map(i => orbitPose(i, at + 3)));
    assert.equal(poses.filter(Boolean).length, n % 256 === 0 ? 1 : 2);
    for (const pose of poses.filter(Boolean)) {
      assert.ok(pose.scale > 0 && pose.scale <= 1);
      assert.ok(Object.values(pose).every(Number.isFinite));
    }
  }
  const left = orbitPose(2, 2.5), right = orbitPose(0, 2.5);
  assert.equal(left.x, -right.x);
  assert.equal(left.yaw, -right.yaw);
  assert.equal(left.scale, right.scale);
});

test('short drags snap back, deliberate flicks advance, long drags land near release', () => {
  assert.equal(destination(.09, 0), 0);
  assert.equal(destination(.25, 2), 1);
  assert.equal(destination(-.25, -2), -1);
  assert.equal(destination(2.8, 0), 3);
  assert.equal(destination(1, 200), 1);
});
