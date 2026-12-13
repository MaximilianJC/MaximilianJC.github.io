import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { legPose } from '../leg-motion.mjs';
import { createWalk } from '../leg-cycle.mjs';

const distance = ([x,y],[u,v]) => Math.hypot(x-u,y-v);
const near = (a,b,tolerance=.0001) => assert.ok(Math.abs(a-b) < tolerance, `${a} vs ${b}`);
// CAD reference values are rounded. The 130/108 mm web linkage matches
// all three within 0.005° at the hip and 0.03° at the knee.
for (const [phase, hip, knee] of [[0,46.493,66.078],[.21,47.419,82.931],[.42,61.879,70.817]]) {
  const pose = legPose(phase);
  near(pose.hip, hip, .005);
  near(pose.knee, knee, .03);
}
let last = legPose(0);
for (let i=0; i<=2000; i++) {
  const pose = legPose(i/2000);
  const {hip,knee,foot,A,B,C,D,E,F,transforms} = pose;
  assert.ok(hip>=30 && hip<=75 && knee>=59 && knee<=90);
  for (const [p,q,d] of [[A,B,36],[B,C,71],[D,F,37],[D,foot,108],[E,F,130]]) near(distance(p,q),d);
  if (i>=840) near(foot[0],194);
  // Check the actual renderer transforms too, including both ends of each rod.
  for (const [id, point, target] of [
    [10,[85.80022,-97.66434],D], [20,[-19.15613,41.70377],C],
    [20,[-41.33950,-19.93007],E], [30,[51.32764,-111.10463],F],
    [40,[34.93394,87.69577],B], [41,[34.93394,87.69577],B],
    [41,[-19.15613,41.70377],C], [42,[-41.33950,-19.93007],E],
    [42,[51.32764,-111.10463],F],
  ]) {
    const [[ox,oy],[tx,ty],a] = transforms[id];
    const x = point[0]-ox, y = point[1]-oy;
    const pos = [tx+x*Math.cos(a)-y*Math.sin(a),ty+x*Math.sin(a)+y*Math.cos(a)];
    near(distance(pos,target),0);
  }
  for (const id of Object.keys(transforms)) near(transforms[id][2],last.transforms[id][2],.01);
  last=pose;
}
assert.deepEqual(last,legPose(0));

// Test the longer project-page loop separately from the original preview.
const walk = createWalk();
const rear = legPose(0, 70);
near(rear.foot[1], -48);
near(legPose(.21, 70).foot[0], 178);
near(legPose(.42, 70).foot[1], 22);
assert.deepEqual(legPose(1, 70), rear);
for (let i=0; i<2000; i++) {
  const phase = i / 2000;
  const pose = legPose(phase, 70);
  assert.ok(pose.hip >= 30 && pose.hip <= 75 && pose.knee >= 59 && pose.knee <= 90);
  if (phase >= .42) near(pose.foot[0], 194);
  near(distance(pose.B,pose.C),71);
  near(distance(pose.E,pose.F),130);
  for (const [axis, id] of [['hip',10],['horn',40]]) {
    // Both readings follow their CAD shafts, even as the knee linkage folds.
    near(pose[axis] - rear[axis], (pose.transforms[id][2] - rear.transforms[id][2]) * 180/Math.PI);
    const seek = walk[axis].seek(pose[axis], phase);
    near(legPose(seek, 70)[axis], pose[axis], .001);
    const delta = Math.abs(seek - phase);
    near(Math.min(delta, 1-delta), 0, .002);
  }
}
for (const [key, track] of Object.entries(walk)) {
  for (const branch of [.2, .7]) {
    for (let n=0; n<=100; n++) {
      const wanted = track.min + n * (track.max - track.min) / 100;
      near(legPose(track.seek(wanted, branch), 70)[key], wanted, .001);
    }
  }
}

for (const name of ['leg','arm']) {
  const base = new URL('../assets/showcase/', import.meta.url);
  const data = JSON.parse(await readFile(new URL(name+'.json',base)));
  const bytes = gunzipSync(await readFile(new URL(name+'.bin.gz',base)));
  assert.equal(bytes.length, data.bytes);
  if (name==='leg') {
    const rods = data.threads.filter(t => t.joint===41 || t.joint===42);
    assert.deepEqual(rods.map(t => t.length),[33,92]);
    for (const thread of data.threads) near(Math.hypot(...thread.axis),1);
    // The front rim of the knee screw collapsed to a square in the first export.
    const cap = data.groups.find(g => g.joint===30 && g.material==='dae0e6');
    const rim = new Set(), socket = new Set();
    for (let i=0; i<cap.vertices; i++) {
      const offset = cap.offset + i*6;
      if (bytes.readInt16LE(offset+4)!==3200) continue;
      const x = bytes.readInt16LE(offset)/100, y = bytes.readInt16LE(offset+2)/100;
      const radius = Math.hypot(x-85.80022,y+97.66434);
      if (Math.abs(radius-3.5)<.02) rim.add(x+','+y);
      if (Math.abs(radius-1.2)<.06) socket.add(x+','+y);
    }
    assert.ok(rim.size>=14,'Keep all 14 unique points of the CAD rim');
    assert.equal(socket.size,6,'Keep the hex socket in the knee screw head');
  }
  let faces=0;
  for (const {vertices,offset,indices} of data.groups) {
    const start = offset + 9*vertices + vertices%2;
    for (let j=0;j<indices;j++) assert.ok(bytes.readUInt16LE(start+2*j)<vertices);
    faces+=indices/3;
  }
  assert.equal(faces,data.triangles);
}
console.log('EF linkage, three CAD references, travel limits, landing, continuity and preview meshes passed.');
