import { inspectModel } from './inspect-model.mjs?v=9';
import * as T from './assets/vendor/three/three.module.min.js';
import { createRobotRig } from './robot.js?v=9';
import { chessPieces, createChessSet } from './chess-render.mjs?v=4';
import { piecePose, floatOffset } from './chess-motion.mjs?v=motion-3';
import { robotPose } from './robot-motion.mjs?v=motion-3';
import { legPose } from './leg-motion.mjs';
import { orbit } from './project-orbit.mjs?v=9';

import { packed } from './cad.mjs?v=9';

const PI = Math.PI;
const finish = (color, roughness = .42, metalness = .18) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });

function stage(height, width, eye, target = [0,0,0]) {
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, 2000);
  const centre = new T.Vector3(...target);
  const offset = new T.Vector3(...eye).sub(centre);
  // The key light sizes its shadow camera from this distance before first draw.
  camera.position.set(...eye);
  camera.lookAt(centre);
  let lastYaw = 0;
  const key = new T.DirectionalLight(0xfff4e3, 3.65);
  key.position.set(-5, 9, 6);
  const rim = new T.DirectionalLight(0xd8e7ff, 4.3);
  rim.position.set(5, 5, -6);
  const soft = new T.DirectionalLight(0xffd0ac, .72);
  soft.position.set(4, -1, 4);
  scene.add(key, rim, soft, new T.HemisphereLight(0xe0ecff, 0x62584c, 1.28));
  function fit(aspect, zoom, yaw = 0) {
    if (yaw !== lastYaw) {
      camera.position.copy(offset).applyAxisAngle(camera.up, yaw).add(centre);
      camera.lookAt(centre);
      lastYaw = yaw;
    }
    const h = Math.max(height, width / aspect) / zoom / 2;
    Object.assign(camera, { left: -h*aspect, right: h*aspect, top: h, bottom: -h });
    camera.updateProjectionMatrix();
  }
  return { scene, camera, fit, key };
}

function floorShadow(view, width, depth, y) {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(48,48,0,48,48,48);
  for (const [at,alpha] of [[0,1],[.22,.84],[.58,.26],[1,0]]) {
    gradient.addColorStop(at, 'rgba(0,0,0,' + alpha + ')');
  }
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,size,size);
  const material = new T.MeshBasicMaterial({
    transparent: true, depthWrite: false, map: new T.CanvasTexture(canvas), opacity: .73,
  });
  const patch = new T.Mesh(new T.PlaneGeometry(width, depth), material);
  patch.position.y = y;
  patch.rotation.x = -PI / 2;
  view.scene.add(patch);
  return patch;
}

function wavingArm(arm) {
  const rig = createRobotRig(T, arm.data, arm.geometryFor);
  rig.root.position.set(0,0,0);
  rig.root.updateMatrix();
  const view = stage(18.1, 13.5, [24, 11, 12], [0, 8.15, .2]);
  view.scene.add(rig.root);
  floorShadow(view, 7, 5, -.055);
  view.update = t => {
    const greeting = Math.sin(t * 5.2);
    // Keep the base stationary. Lift the forearm, then wave the open
    // gripper from the wrist while the elbow follows by a few degrees.
    const lift = Math.min(t / .6, 1);
    const up = 1 - (1-lift)**3;
    rig.pose([5 + 6*greeting, 28 + 9*up, -96 + 5*greeting,
      -5 - 30*up + 23*greeting, 13 + 9*Math.sin(t*5.2-.5), 46 + 10*Math.cos(t*5.2)]
      .map(degrees => degrees * PI / 180));
  };
  return view;
}

async function chessView(arm, pieces) {
  const [{ data, geometryFor }, geometries] = await Promise.all([arm, pieces]);
  const rig = createRobotRig(T, data, geometryFor);
  const view = stage(13.45, 12.9, [10, 13.6, 18], [-.85, 2.75, -2.15]);
  const base = new T.Mesh(new T.BoxGeometry(8.42,.25,8.42), finish(0x282926, .6));
  base.position.y = -.18;
  view.scene.add(rig.root, base);
  floorShadow(view, 12, 12, -.34);
  const tile = new T.BoxGeometry(.993, .06, .993);
  const matrix = new T.Matrix4();
  [0x242823, 0x736f66].forEach((colour, i) => {
    const tiles = new T.InstancedMesh(tile, finish(colour,.63,.04),32);
    let at = 0;
    for (let x=0; x<8; x++) for (let z=0; z<8; z++) {
      if ((x+z+1)%2 === i) tiles.setMatrixAt(at++, matrix.makeTranslation(x-3.5, -.03, z-3.5));
    }
    view.scene.add(tiles);
  });
  const piece = colour => new T.MeshStandardMaterial({ color: colour, flatShading: true, roughness: .36, metalness: .21 });
  const set = createChessSet(T, geometries, piece(0xe3dfd2), piece(0xb4afa3), piece(0x343936));
  view.scene.add(set.root);
  view.update = t => {
    const p = (t / 13 + .025) % 1;
    // Return to the first arm pose with all pieces on their original squares.
    if (p < .97) rig.update(p);
    else {
      const blend = .5 - .5 * Math.cos(PI * (p - .97) / .03);
      const start = robotPose(0);
      rig.pose(robotPose(.97).map((a, i) => a + (start[i] - a)*blend));
    }
    set.heroes.forEach((mesh, i) => {
      const pose = piecePose(i, p);
      mesh.position.set(pose.x, pose.y + floatOffset(i, t, p), pose.z);
      mesh.rotation.y = pose.rotation;
    });
  };
  return view;
}

// Fine helical triangles shimmer when the pitch is smaller than a pixel.
// Filter one turn of the thread as relief around a smooth circular shaft.
function addThreads(links, threads) {
  const size = 64;
  const normals = new Uint8Array(size * 4);
  const surface = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) {
    const phase = (i + .5) * 2 * PI / size;
    const slope = .68 * Math.sin(phase);
    const value = Math.round(213 + 39 * Math.cos(phase));
    normals.set([128, Math.round(128 + 127 * slope),
      Math.round(128 + 127 * Math.sqrt(1 - slope*slope)), 255], i*4);
    surface.set([value, value, value, 255], i*4);
  }
  function texture(pixels) {
    const map = new T.DataTexture(pixels, 1, size);
    map.wrapT = T.RepeatWrapping;
    map.magFilter = T.LinearFilter;
    map.minFilter = T.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
  }
  const steel = new T.MeshStandardMaterial({
    color: 0xb5babe, metalness: .48, roughness: .4,
    map: texture(surface), normalMap: texture(normals),
  });
  const up = new T.Vector3(0,1,0);
  for (const { joint, center, axis, length } of threads) {
    const geometry = new T.CylinderGeometry(2.43, 2.43, length, 32);
    const { uv, normal } = geometry.attributes;
    for (let i = 0; i < uv.count; i++) {
      // M5 × 0.8. The end faces are flat.
      const turn = uv.getY(i) * length / .8 - uv.getX(i);
      uv.setY(i, Math.abs(normal.getY(i)) > .5 ? 0 : turn);
    }
    const shaft = new T.Mesh(geometry, steel);
    shaft.position.set(...center);
    shaft.quaternion.setFromUnitVectors(up, new T.Vector3(...axis).normalize());
    links.get(joint).add(shaft);
  }
}

async function legView() {
  const { data, geometryFor } = await packed('leg');
  const view = stage(316, 258, [-365, 113, 640], [-10,-81,-19]);
  const frame = new T.Group(), links = new Map(), materials = new Map();
  frame.rotation.z = -PI / 2;
  view.scene.add(frame);
  for (const part of data.groups) {
    const { joint, material } = part;
    if (!links.has(joint)) {
      const group = new T.Group();
      frame.add(group);
      links.set(joint, group);
    }
    if (!materials.has(material)) {
      const metal = ['dae0e6','c2964b','a0a0a0','a7b0b8'].includes(material);
      const rubber = material === '141516';
      const finishColor = material === 'dae0e6' ? 0xbfc4c7 : '#' + material;
      materials.set(material, finish(finishColor, metal ? .32 : rubber ? .78 : .44, metal ? .79 : .06));
    }
    links.get(joint).add(new T.Mesh(geometryFor(part), materials.get(material)));
  }
  addThreads(links, data.threads);
  // Project the contact patch onto the ground under the simulated foot.
  const contact = floorShadow(view, 112, 82, -216.5);
  contact.position.z = 14;
  view.update = t => {
    const pose = legPose(t / 2.65);
    const lift = (194 - pose.foot[0]) / 16;
    contact.position.x = pose.foot[1] + 2.5;
    contact.scale.setScalar(1 + .4 * lift);
    contact.material.opacity = .76 - .48 * lift;
    for (const [id, [origin, to, rotation]] of Object.entries(pose.transforms)) {
      const group = links.get(Number(id));
      const [x,y] = origin, c = Math.cos(rotation), s = Math.sin(rotation);
      group.rotation.z = rotation;
      group.position.set(to[0] - x*c + y*s, to[1] - x*s - y*c, 0);
    }
    return pose;
  };
  return view;
}

// A machined question mark with two bevelled plates, an orange spacer
// and recessed hex fasteners. Constructed entirely from local geometry.
function questionView() {
  const view = stage(9.4, 6.8, [0,1.3,14]);
  const mark = new T.Group();
  view.scene.add(mark);
  floorShadow(view, 4.6, 3.2, -4.25);
  const alloy = finish(0xc8c8c0,.31,.71);
  const dark = finish(0x313431,.28,.66);
  const orange = finish(0xff5917,.37,.22);
  const head = finish(0x787972,.25,.6);
  const recess = finish(0x121310,.65,.1);
  const shape = new T.Shape();
  shape.moveTo(-2.27,1.26);
  shape.bezierCurveTo(-2.23,2.65, -1.32,3.54, .08,3.54);
  shape.bezierCurveTo(1.52,3.54, 2.35,2.76, 2.35,1.54);
  shape.bezierCurveTo(2.35,.49, 1.82,.14, 1.12,-.38);
  shape.bezierCurveTo(.68,-.70, .52,-.88, .52,-1.34);
  shape.lineTo(-.78,-1.34);
  shape.bezierCurveTo(-.78,-.32,-.53,.04,.16,.56);
  shape.bezierCurveTo(.69,.95,.94,1.12,.94,1.57);
  shape.bezierCurveTo(.94,2.02,.58,2.31,.04,2.31);
  shape.bezierCurveTo(-.51,2.31,-.85,1.96,-.91,1.26);
  shape.closePath();
  const put = (geo, mat, x, y, z) => {
    const mesh = new T.Mesh(geo, mat);
    mesh.position.set(x,y,z);
    mark.add(mesh);
    return mesh;
  };
  for (const [z,depth,mat,bevel] of [[-.67,.54,dark,.07],[-.055,.16,orange,.018],[.18,.44,alloy,.06]]) {
    put(new T.ExtrudeGeometry(shape, { depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 24 }), mat,0,0,z);
  }
  function disk(x,y,z,r,depth,mat,sides=48) {
    const part = put(new T.CylinderGeometry(r,r,depth,sides),mat,x,y,z);
    part.rotation.x = PI/2;
  }
  for (const [x,y] of [[-1.6,1.77],[.02,2.94],[1.68,1.52],[-.13,-.86]]) {
    disk(x,y,.681,.148,.014,dark);
    disk(x,y,.694,.11,.015,head);
    disk(x,y,.704,.061,.01,recess,6);
  }
  disk(-.13,-2.76,-.34,.775,.71,dark);
  disk(-.13,-2.76,.31,.775,.58,orange);
  put(new T.TorusGeometry(.722,.052,12,64),orange,-.13,-2.76,.595);
  disk(-.13,-2.76,.62,.724,.054,orange);
  mark.rotation.order = 'YXZ';
  view.update = t => {
    mark.position.y = Math.sin(t*1.65) * .22;
    mark.rotation.y = -.54 + Math.sin(t*.85) * .25;
    mark.rotation.z = .055 * Math.sin(t*1.1) - .04;
    mark.rotation.x = .085 * Math.cos(t*1.25);
  };
  return view;
}

// Three softboxes produce continuous highlights along the servo housings
// and brushed parts. Prefilter the map once, then share it between scenes.
function studio(renderer) {
  const room = new T.Scene();
  room.background = new T.Color(0x444443);
  for (const [x,y,z,w,h,power] of [
    [-7,6,3,5,11,4.2], [6,4,-6,4,10,3.8], [1,10,1,7,5,2.4], [6,1,6,2,7,1.3],
  ]) {
    const panel = new T.Mesh(new T.PlaneGeometry(w,h),
      new T.MeshBasicMaterial({ color: new T.Color(power,power,power) }));
    panel.position.set(x,y,z);
    panel.lookAt(0,0,0);
    room.add(panel);
  }
  const generator = new T.PMREMGenerator(renderer);
  const target = generator.fromScene(room, .04);
  generator.dispose();
  for (const panel of room.children) { panel.geometry.dispose(); panel.material.dispose(); }
  return target.texture;
}

function illuminate(view, environment) {
  const { scene, camera, key } = view;
  scene.environment = environment;
  scene.environmentIntensity = .55;
  const size = camera.position.length() * .32;
  key.position.normalize().multiplyScalar(3*size);
  key.castShadow = true;
  const shadow = key.shadow;
  const resolution = innerWidth <= 800 ? 768 : 1024;
  shadow.mapSize.set(resolution, resolution);
  shadow.normalBias = size*.0011;
  shadow.bias = -.00014;
  Object.assign(shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: .1, far: 6*size });
  shadow.camera.updateProjectionMatrix();
  scene.traverse(obj => {
    if (obj.isMesh && !obj.material.transparent) obj.receiveShadow = obj.castShadow = true;
  });
}

// A single transparent canvas spans the grid. Scissor rectangles keep the
// three cameras independent while sharing one WebGL context and frame loop.
function start() {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'default' });
  const environment = studio(renderer);
  renderer.setClearColor(0x111110, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.autoClear = false;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.className = 'renderer';
  canvas.setAttribute('aria-hidden', 'true');
  const main = document.querySelector('.projects, .demo, .research');
  const wave = document.querySelector('.splash .wave');
  const playingIntro = () => document.body.classList.contains('splash-active');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const scrub = document.querySelector('.scrub');
  const entries = Array.from(document.querySelectorAll('[data-model]'), element => ({
    element, name: element.dataset.model, card: element.closest('.project'),
  }));
  let host, raf = 0, last = 0, seconds = 0, paused = motion.matches;
  let height, visible = true, lost = false, sizing = true, lastOutput = -1;
  let quality = 1, cost = 16, samples = 0;
  let warming = false, inspection = 0;

  function schedule() {
    if (!raf && visible && !lost && !document.hidden && !document.body.classList.contains('modal-open')) raf = requestAnimationFrame(render);
  }
  function resize() {
    sizing = true;
    schedule();
  }
  function setHost() {
    if (host === wave && wave) {
      const intro = entries.find(slot => slot.name === 'wave');
      intro.view?.scene.traverse(item => {
        if (item.isMesh) {
          if (!item.userData.cadMaterial) item.geometry.dispose();
          item.material.map?.dispose();
          item.material.dispose();
        }
        if (item.shadow) item.shadow.dispose();
      });
      intro.view = null;
    }
    host = playingIntro() ? wave : main;
    // A reparented canvas can still contain the last intro frame.
    canvas.hidden = true;
    warming = host === wave;
    host.appendChild(canvas);
    last = seconds = 0;
    visible = true;
    resize();
  }
  function measure() {
    // The title and controls don't need a full-resolution WebGL buffer.
    const hostRect = host.getBoundingClientRect();
    let rect = hostRect;
    if (orbit && host === main) {
      rect = main.querySelector('.model').getBoundingClientRect();
      canvas.style.left = rect.left - hostRect.left + 'px';
      canvas.style.top = rect.top - hostRect.top + 'px';
      canvas.style.width = rect.width + 'px';
      canvas.style.height = rect.height + 'px';
    }
    const width = Math.round(rect.width);
    height = Math.round(rect.height);
    if (!width || !height) return;
    const ratio = Math.min(Math.max(1.25,devicePixelRatio), 2, Math.sqrt(2050000 / (width*height))) * quality;
    if (canvas.width !== Math.floor(width*ratio) || canvas.height !== Math.floor(height*ratio)
        || renderer.getPixelRatio() !== ratio) {
      renderer.setDrawingBufferSize(width, height, ratio);
    }
    for (const slot of entries) {
      if (!host.contains(slot.element)) continue;
      const r = slot.element.getBoundingClientRect();
      slot.box = [Math.round(r.left-rect.left), height-Math.round(r.bottom-rect.top),
        Math.round(r.width), Math.round(r.height)];
    }
    sizing = false;
  }
  const input = scrub?.querySelector('input');
  const output = scrub?.querySelector('output');
  function render(now) {
    raf = 0;
    if (sizing) measure();
    if (sizing) return;
    const dt = last ? Math.min((now-last)/1000, .12) : 0;
    if (!paused && last && now-last < 125) {
      cost += (now-last-cost)*.06;
      if (++samples > 100 && cost > 26 && quality > .78) {
        samples = 0;
        quality *= .89;
        sizing = true;
      }
    }
    last = now;
    if (!paused && !canvas.hidden) seconds += dt;
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    let running = false;
    for (const slot of entries) {
      const { view, element, card, box } = slot;
      if (!view || !box || !host.contains(element)) continue;
      const [x,y,w,h] = box;
      if (w<1 || h<1) continue;
      const arc = card && orbit?.poses.get(card);
      if (card && (!arc || arc.scale < .012)) continue;
      const yaw = arc && !paused ? Math.sin(seconds * .36) * .08 : inspection;
      // Do not redraw two shadow maps while a model is receding.
      view.key.shadow.autoUpdate = !arc || arc.scale > .8 || !view.key.shadow.map;
      view.fit(w/h, arc?.scale ?? 1, yaw);
      const pose = view.update(seconds);
      if (scrub && pose && (lastOutput<0 || paused || now-lastOutput>65)) {
        const progress = seconds/2.65 % 1;
        if (!paused) input.value = Math.round(progress*1000);
        input.setAttribute('aria-valuetext', Math.round(input.value/10) + '%');
        output.value = 'Hip ' + pose.hip.toFixed(1) + '° / Knee ' + pose.knee.toFixed(1) + '°';
        lastOutput = now;
      }
      renderer.setViewport(arc ? x+arc.x*w : x, arc ? y-arc.y*h : y,w,h);
      renderer.setScissor(x,y,w,h);
      renderer.render(view.scene, view.camera);
      running = true;
      if (!warming && !lost) {
        canvas.hidden = false;
        if (!element.classList.contains('live')) element.classList.add('live');
      }
    }
    // Keep the matching first-pose poster on screen while the GPU builds
    // the environment and shadow maps. Present frame zero on the next paint.
    if (running && warming) {
      warming = false;
      schedule();
      return;
    }
    if (running && !paused) schedule();
  }
  setHost();
  if (orbit) orbit.changed = schedule;
  document.addEventListener('profilechange', () => {
    last = 0;
    if (document.body.classList.contains('modal-open')) { cancelAnimationFrame(raf); raf = 0; }
    else schedule();
  });
  let resume;
  function followPreference() {
    paused = motion.matches;
    last = 0;
    schedule();
  }
  motion.addEventListener('change', followPreference);
  input?.addEventListener('input', () => {
    clearTimeout(resume);
    seconds = Number(input.value) * 2.65 / 1000;
    paused = true;
    schedule();
  });
  input?.addEventListener('change', () => {
    clearTimeout(resume);
    resume = setTimeout(followPreference, 1800);
  });
  // Keep the arm moving while the intro fades. The cards already have
  // rendered posters underneath, so the canvas can move after the fade.
  document.addEventListener('introend', () => setTimeout(setHost, 500), { once: true });
  const sizes = new ResizeObserver(resize);
  sizes.observe(main);
  entries.forEach(slot => sizes.observe(slot.element));
  const observer = new IntersectionObserver(([entry]) => {
    visible = playingIntro() || entry.isIntersecting;
    last = 0;
    if (visible) schedule();
    else { cancelAnimationFrame(raf); raf = 0; }
  });
  observer.observe(main);
  document.addEventListener('visibilitychange', () => {
    last = 0;
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else schedule();
  });
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    lost = true;
    canvas.hidden = true;
    cancelAnimationFrame(raf);
    raf = 0;
    for (const { element } of entries) element.classList.remove('live');
    if (scrub) scrub.hidden = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    warming = host === wave;
    if (scrub) scrub.hidden = false;
    resize();
  });
  const arm = wave && packed('arm');
  const models = {
    wave: () => arm.then(wavingArm),
    chess: () => chessView(arm, chessPieces(T)),
    leg: legView,
    question: questionView,
  };
  for (const slot of entries) {
    if (slot.name === 'wave' && !playingIntro()) continue;
    Promise.resolve().then(models[slot.name]).then(view => {
      if (slot.name === 'wave' && host === main) return;
      illuminate(view, environment);
      slot.view = view;
      if (!slot.card && slot.name !== 'wave') {
        slot.element.setAttribute('role', 'img');
        slot.element.setAttribute('aria-label', slot.element.querySelector('img').alt || 'Sim-to-Real');
        inspectModel(slot.element, angle => { inspection = angle; schedule(); });
      }
      if (scrub) scrub.hidden = false;
      resize();
    }).catch(error => console.warn('Static preview for ' + slot.name, error));
  }
}

if ('DecompressionStream' in window && 'ResizeObserver' in window && 'IntersectionObserver' in window) {
  try { start(); }
  catch (error) { console.warn('Using static previews.', error); }
}
