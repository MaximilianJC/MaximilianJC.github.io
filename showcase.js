import * as T from './assets/vendor/three/three.module.min.js';
import { createRobotRig } from './robot.js?v=6';
import { chessPieces, createChessSet } from './chess-render.mjs?v=4';
import { piecePose, floatOffset } from './chess-motion.mjs?v=motion-3';
import { robotPose } from './robot-motion.mjs?v=motion-3';
import { legPose } from './leg-motion.mjs';
import { orbit } from './project-orbit.mjs?v=8';

const PI = Math.PI;
const finish = (color, roughness = .42, metalness = .18) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });

// The small previews share a packed format. 0.01 mm positions, signed
// normalized byte normals, then triangle indices on a two-byte boundary.
async function packed(name) {
  const base = new URL('./assets/showcase/', import.meta.url);
  const [meta, payload] = await Promise.all(['.json', '.bin.gz'].map(suffix =>
    fetch(new URL(name + suffix + '?v=2', base)).then(response => {
      if (!response.ok) throw new Error('Missing ' + name + suffix);
      return response;
    })));
  const data = await meta.json();
  const bytes = await new Response(payload.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  if (bytes.byteLength !== data.bytes) throw new Error('Incomplete ' + name);
  function geometryFor({ vertices: n, offset, indices }) {
    const geometry = new T.BufferGeometry();
    const xyz = new Int16Array(bytes, offset, n * 3);
    const normals = new Int8Array(bytes, offset + n * 6, n * 3);
    const index = new Uint16Array(bytes, offset + n * 9 + n % 2, indices);
    geometry.setAttribute('position', new T.BufferAttribute(Float32Array.from(xyz, v => v / 100), 3));
    geometry.setAttribute('normal', new T.BufferAttribute(normals, 3, true));
    geometry.setIndex(new T.BufferAttribute(index, 1));
    return geometry;
  }
  return { data, geometryFor };
}

function stage(height, width, eye, target = [0,0,0]) {
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .01, 2000);
  const centre = new T.Vector3(...target);
  const offset = new T.Vector3(...eye).sub(centre);
  // The key light sizes its shadow camera from this distance before first draw.
  camera.position.set(...eye);
  camera.lookAt(centre);
  let lastYaw = 0;
  const key = new T.DirectionalLight(0xfff3e4, 3.15);
  key.position.set(-4, 7, 5);
  const rim = new T.DirectionalLight(0xe4eeff, 3.6);
  rim.position.set(4, 4, -5);
  const soft = new T.DirectionalLight(0xffe6d4, .58);
  soft.position.set(4, -1, 4);
  scene.add(key, rim, soft, new T.HemisphereLight(0xe6ecff, 0x837767, .94));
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

function wavingArm(arm) {
  const rig = createRobotRig(T, arm.data, arm.geometryFor);
  rig.root.position.set(0,0,0);
  rig.root.updateMatrix();
  const view = stage(18.1, 13.5, [24, 11, 12], [0, 8.15, .2]);
  view.scene.add(rig.root);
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
  const view = stage(14.2, 13.3, [11, 14, 18], [-.85, 2.75, -2.15]);
  const base = new T.Mesh(new T.BoxGeometry(8.42,.25,8.42), finish(0x282926, .6));
  base.position.y = -.18;
  view.scene.add(rig.root, base);
  const tile = new T.BoxGeometry(.993, .06, .993);
  const matrix = new T.Matrix4();
  [0x232723, 0x8c877c].forEach((colour, i) => {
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
  const view = stage(308, 257, [-302, 70, 650], [-15,-80,0]);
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
      materials.set(material, finish('#'+material, metal ? .28 : .48, metal ? .55 : .05));
    }
    links.get(joint).add(new T.Mesh(geometryFor(part), materials.get(material)));
  }
  addThreads(links, data.threads);
  view.update = t => {
    const pose = legPose(t / 2.65);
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

// Soft studio strips reflected in the metal. The six faces are generated
// once, so the previews need no remote environment map.
function studio() {
  const faces = Array.from({ length: 6 }, (_, index) => {
    const face = document.createElement('canvas');
    face.width = face.height = 128;
    const ctx = face.getContext('2d');
    const gradient = ctx.createLinearGradient(0,0,0,128);
    gradient.addColorStop(0, '#cccdd4');
    gradient.addColorStop(.52, '#323235');
    gradient.addColorStop(1, '#161514');
    ctx.fillStyle = index === 3 ? '#24201c' : gradient;
    ctx.fillRect(0,0,128,128);
    ctx.fillStyle = '#fffefa';
    if (index !== 3) {
      ctx.translate(64,64);
      ctx.rotate(index % 2 ? .18 : -.28);
      ctx.fillRect(-53,-55,19,70);
      ctx.fillRect(12,-54,36,100);
    }
    return face;
  });
  const cube = new T.CubeTexture(faces);
  cube.colorSpace = T.SRGBColorSpace;
  cube.needsUpdate = true;
  return cube;
}

function illuminate(view, environment) {
  const { scene, camera, key } = view;
  scene.environment = environment;
  scene.environmentIntensity = .46;
  const size = camera.position.length() * .32;
  key.position.normalize().multiplyScalar(3*size);
  key.castShadow = true;
  const shadow = key.shadow;
  const resolution = innerWidth <= 800 ? 512 : 768;
  shadow.mapSize.set(resolution, resolution);
  shadow.normalBias = size*.0018;
  shadow.bias = -.00022;
  Object.assign(shadow.camera, { left: -size, right: size, top: size, bottom: -size, near: .1, far: 6*size });
  shadow.camera.updateProjectionMatrix();
  scene.traverse(obj => {
    if (obj.isMesh) obj.receiveShadow = obj.castShadow = true;
  });
}

// A single transparent canvas spans the grid. Scissor rectangles keep the
// three cameras independent while sharing one WebGL context and frame loop.
function start() {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  const environment = studio();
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
    element, name: element.dataset.model, card: element.closest('.project'), zoom: 1,
  }));
  let host, raf = 0, last = 0, seconds = 0, paused = motion.matches;
  let height, visible = true, lost = false, sizing = true, lastOutput = -1;
  let quality = 1, cost = 16, samples = 0;
  let warming = false;

  function schedule() {
    if (!raf && visible && !lost && !document.hidden) raf = requestAnimationFrame(render);
  }
  function resize() {
    sizing = true;
    schedule();
  }
  function setHost() {
    if (host === wave && wave) {
      const intro = entries.find(slot => slot.name === 'wave');
      intro.view?.scene.traverse(item => {
        if (item.isMesh) { item.geometry.dispose(); item.material.dispose(); }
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
    const rect = host.getBoundingClientRect();
    const width = Math.round(rect.width);
    height = Math.round(rect.height);
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(1700000 / (width*height))) * quality;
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
      if (++samples > 100 && cost > 26 && quality > .65) {
        samples = 0;
        quality *= .84;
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
      const carousel = card && orbit?.enabled;
      if (carousel && card !== orbit.current) continue;
      const hover = !carousel && !paused && card?.matches(':hover, :focus-visible');
      slot.zoom += ((hover ? 1.055 : 1)-slot.zoom) * (1-Math.exp(-dt*7));
      view.fit(w/h, carousel ? 1 : slot.zoom, carousel ? orbit.yaw : 0);
      const pose = view.update(seconds);
      if (scrub && pose && (lastOutput<0 || paused || now-lastOutput>65)) {
        const progress = seconds/2.65 % 1;
        if (!paused) input.value = Math.round(progress*1000);
        input.setAttribute('aria-valuetext', Math.round(input.value/10) + '%');
        output.value = 'Hip ' + pose.hip.toFixed(1) + '° / Knee ' + pose.knee.toFixed(1) + '°';
        lastOutput = now;
      }
      renderer.setViewport(x,y,w,h);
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
  if (orbit) {
    orbit.changed = schedule;
    // Freeze just the outgoing frame for the dissolve. Never keep two
    // animated scenes running on a phone or read pixels on every drag.
    const still = document.createElement('canvas');
    still.className = 'renderer outgoing';
    still.setAttribute('aria-hidden', 'true');
    let fade;
    orbit.beforeChange = () => {
      if (host !== main || lost || canvas.hidden || !canvas.animate) return;
      const slot = entries.find(entry => entry.card === orbit.current);
      if (!slot?.view || !slot.box) return;
      const context = still.getContext('2d');
      if (!context) return;
      const [x,y,w,h] = slot.box;
      renderer.setScissor(x,y,w,h);
      renderer.setViewport(x,y,w,h);
      renderer.clear();
      renderer.render(slot.view.scene, slot.view.camera);
      still.width = canvas.width;
      still.height = canvas.height;
      context.drawImage(canvas, 0, 0);
      fade?.cancel();
      main.append(still);
      fade = still.animate([{ opacity: 1 }, { opacity: 0 }], 240);
      fade.onfinish = () => {
        still.remove();
        still.width = still.height = 0;
      };
      canvas.animate([{ opacity: 0 }, { opacity: 1 }], 240);
    };
    main.addEventListener('orbitlayout', resize);
  }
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
      if (scrub) scrub.hidden = false;
      resize();
    }).catch(error => console.warn('Static preview for ' + slot.name, error));
  }
}

if ('DecompressionStream' in window && 'ResizeObserver' in window && 'IntersectionObserver' in window) {
  try { start(); }
  catch (error) { console.warn('Using static previews.', error); }
}
