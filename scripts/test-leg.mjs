import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { legPose } from '../leg-motion.mjs';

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
for (const name of ['leg','arm']) {
  const base = new URL('../assets/showcase/', import.meta.url);
  const data = JSON.parse(await readFile(new URL(name+'.json',base)));
  const bytes = gunzipSync(await readFile(new URL(name+'.bin.gz',base)));
  assert.equal(bytes.length, data.bytes);
  let faces=0;
  for (const {vertices,offset,indices} of data.groups) {
    const start = offset + 9*vertices + vertices%2;
    for (let j=0;j<indices;j++) assert.ok(bytes.readUInt16LE(start+2*j)<vertices);
    faces+=indices/3;
  }
  assert.equal(faces,data.triangles);
}
console.log('EF linkage, three CAD references, travel limits, landing, continuity and preview meshes passed.');
