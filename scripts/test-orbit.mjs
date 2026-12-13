import assert from 'node:assert/strict';
import { test } from 'node:test';
import { swipeStep, orbitPose, wheelStep, wheelPixels } from '../project-orbit.mjs';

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

test('a short flick must have speed in the same direction and clear tap slop', () => {
  assert.equal(swipeStep(-16, 390, -.6), 1);
  assert.equal(swipeStep(16, 390, -.6), 0);
  assert.equal(swipeStep(12, 390, 1.4), 0);
});

test('three models share a continuous front projection, independent of camera yaw', () => {
  for (const compact of [false, true]) {
    const front = orbitPose(0, compact);
    assert.equal(front.x, 0);
    assert.equal(front.scale, 1);
    const rear = orbitPose(1, compact);
    assert.ok(rear.x > .35 && rear.y < -.25);
    assert.ok(rear.scale > .16 && rear.opacity > .4);
    for (let n = 1; n <= 300; n++) {
      const d = n / 200;
      const right = orbitPose(d, compact), left = orbitPose(-d, compact);
      assert.equal(right.x, -left.x);
      assert.equal(right.y, left.y);
      assert.equal(right.scale, left.scale);
      assert.ok(Math.abs(right.x) < .465 && right.scale > 0 && right.scale <= 1);
      assert.ok(right.scale <= orbitPose(d - .005, compact).scale);
      assert.ok(!('yaw' in right));
      const wrapped = orbitPose(d - 3, compact);
      for (const key of ['x','y','scale','opacity']) assert.ok(Math.abs(right[key] - wrapped[key]) < 1e-10);
    }
    assert.ok(Math.abs(orbitPose(1.5, compact).x) < 1e-10);
  }
});

test('native scroll and pinch zoom win, wheel delta units are normalized', () => {
  const event = { deltaMode: 0, deltaX: 2, deltaY: 72 };
  assert.equal(wheelPixels(event, 400, true), 0);
  assert.equal(wheelPixels(event, 400, false), 72);
  assert.equal(wheelPixels({ ...event, ctrlKey: true }, 400, false), 0);
  assert.equal(wheelPixels({ ...event, shiftKey: true }, 400, true), 72);
  assert.equal(wheelPixels({ deltaMode: 1, deltaX: -3, deltaY: 1 }, 400, true), -48);
  assert.equal(wheelPixels({ deltaMode: 2, deltaX: 1, deltaY: 0 }, 400, true), 400);
});

test('a trackpad burst steps once despite inertia, then accepts a fresh gesture', () => {
  const burst = {};
  const sequence = [4, 9, 14, 30, 50, 23, 12, 9, 5, 3, 1, -1];
  assert.equal(sequence.reduce((n, dx, i) => n + wheelStep(burst, dx, i*12), 0), 1);
  assert.equal(wheelStep(burst, 80, 450), 1);
  assert.equal(wheelStep(burst, -80, 520), -1);
});

test('three wheel ticks in one direction complete a full turn at desktop input rates', () => {
  for (const [delta, threshold] of [[100,26],[-120,26],[16,16],[-16,16]]) {
    for (const gap of [65,90,110,150,180,340]) {
      const burst = {};
      const steps = [0, gap, gap * 2].map(t => wheelStep(burst, delta, t, threshold, true));
      assert.deepEqual(steps, Array(3).fill(Math.sign(delta)));
    }
  }
});

test('filter inertia without locking out sustained wheel movement or the next swipe', () => {
  const burst = {};
  const inertia = [110,95,84,67,48,31,20,7,3,1];
  assert.equal(inertia.reduce((n, d, i) => n + wheelStep(burst, d, i*28, 26, d >= 26), 0), 1);
  assert.equal(wheelStep(burst, 44, 335), 1);
  const wheel = {};
  const turns = Array.from({length: 32}, (_, i) => wheelStep(wheel, 100, i*20, 26, true));
  assert.equal(turns.reduce((a,b) => a+b), 3);
});
