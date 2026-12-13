import { inspectModel } from './inspect-model.mjs?v=9';
import { PIECES, piecePose, floatOffset, orbitPresence, ease, clamp, followScroll } from './chess-motion.mjs?v=motion-3';
import { PALETTES, paletteFromSearch, paletteURL } from './chess-palettes.mjs?v=studio-1';
import { chessPieces, createChessSet, pixelRatioFor, frameDelta } from './chess-render.mjs?v=4';

const section = document.querySelector('.chess-study');
const stage = section.querySelector('.chess-stage');
const progress = section.querySelector('.chess-progress');
const hint = section.querySelector('.chess-scroll-hint');
const viewport = section.querySelector('.chess-viewport');
const mount = section.querySelector('.chess-canvas');
const labelLayer = section.querySelector('.chess-labels');
const captionNumber = section.querySelector('.chess-caption-number');
const captionTitle = section.querySelector('.chess-caption-title');
const captionDetail = section.querySelector('.chess-caption-detail');
const motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = motionPreference.matches;
const paletteButtons = [...section.querySelectorAll('[data-palette]')];
let selectedPalette = paletteFromSearch(location.search);
let paletteMix = selectedPalette === 'original' ? 1 : 0;
let wakeScene = () => {};

function selectPalette(key, updateURL = true) {
  selectedPalette = key === 'original' ? 'original' : 'graphite';
  section.dataset.palette = selectedPalette;
  paletteButtons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.palette === selectedPalette)));
  if (!section.classList.contains('is-ready')) {
    section.querySelector('.chess-poster').src = `${PALETTES[selectedPalette].poster}?v=studio-2`;
  }
  if (updateURL) history.replaceState(null, '', paletteURL(location.href, selectedPalette));
  wakeScene();
}
paletteButtons.forEach(button => button.addEventListener('click', () => selectPalette(button.dataset.palette)));
addEventListener('popstate', () => selectPalette(paletteFromSearch(location.search), false));
selectPalette(selectedPalette, false);
// Reserve the native scroll distance before loading the CAD assets.
section.classList.toggle('is-scrollable', !reduced);
let started = false;

const captions = [
  ['01 — 03', 'The board', 'Eight ranks, eight files, 32 mm per square.'],
  ['02 — 03', 'The pieces', 'All six designs are 56 mm tall.'],
  ['03 — 03', 'Placement', 'Magnets help centre each piece on its square.'],
];

function fallback() {
  section.classList.remove('is-ready', 'is-scrollable');
  captionNumber.textContent = 'THE PHYSICAL PIECES';
  captionTitle.textContent = captions[0][1];
  captionDetail.textContent = captions[0][2];
  viewport.setAttribute('aria-label', 'The custom chess pieces on an eight-by-eight board, with the SO-101 robot arm behind it.');
  selectPalette(selectedPalette, false);
}

async function init() {
  if (started) return;
  started = true;
  let renderer;
  try {
    const [THREE, { createRobot, createRobotRig }, { packed }] = await Promise.all([
      import('./assets/vendor/three/three.module.min.js'),
      import('./robot.js?v=9'),
      import('./cad.mjs?v=9'),
    ]);
    const narrow = () => viewport.clientWidth < 800;
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0x111110, 0);
    renderer.setPixelRatio(pixelRatioFor(viewport.clientWidth, viewport.clientHeight, devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.matrixAutoUpdate = false;
    // Load in parallel with the chess pieces; a robot asset failure still leaves
    // the existing chess experience usable.
    const robotPromise = ('DecompressionStream' in window
      ? packed('arm').then(({data, geometryFor}) => createRobotRig(THREE, data, geometryFor))
      : createRobot(THREE)).catch(error => {
      console.warn('The robot could not be loaded; keeping the chess study.', error);
      return null;
    });
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    const viewTarget = new THREE.Vector3();
    const projected = new THREE.Vector3();
    const light = new THREE.DirectionalLight(0xfff3df, 4.2);
    light.position.set(-4, 12, 6);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    Object.assign(light.shadow.camera, { left: -11, right: 11, top: 13, bottom: -9, near: 1, far: 45 });
    light.shadow.normalBias = 0.025;
    light.shadow.bias = -0.0003;
    light.shadow.radius = 3;
    scene.add(light, new THREE.HemisphereLight(0xdce7ed, 0x48402e, 2.1));
    const rim = new THREE.DirectionalLight(0xe1ebff, 3.4);
    rim.position.set(4, 7, -7);
    const fill = new THREE.DirectionalLight(0xffa06a, 0.8);
    fill.position.set(7, 3, 4);
    scene.add(rim, fill);

    // Local studio reflections: no external HDR texture or network dependency.
    const studio = new THREE.Scene();
    studio.background = new THREE.Color(0x444440);
    const panels = [];
    for (const [x, y, z, w, h, intensity] of [
      [-7, 7, 2, 5, 10, 4], [5, 6, -6, 4, 9, 3], [1, 10, 0, 7, 5, 2],
    ]) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(intensity, intensity, intensity) }));
      panel.position.set(x, y, z);
      panel.lookAt(0, 1, 0);
      studio.add(panel);
      panels.push(panel);
    }
    const pmrem = new THREE.PMREMGenerator(renderer);
    const environment = pmrem.fromScene(studio, 0.04);
    scene.environment = environment.texture;
    scene.environmentIntensity = 0.5;
    pmrem.dispose();
    panels.forEach(panel => { panel.geometry.dispose(); panel.material.dispose(); });

    // The STLs have face normals, exactly reproduced with flat shading. Shared
    // positions replace six duplicate vertices per pair of adjacent triangles.
    const ivory = new THREE.MeshStandardMaterial({ color: 0xe3dfd2, roughness: 0.31, metalness: 0.16, flatShading: true });
    const charcoal = new THREE.MeshStandardMaterial({ color: 0x323835, roughness: 0.36, metalness: 0.23, flatShading: true });
    const quietIvory = ivory.clone();
    const quietCharcoal = charcoal.clone();
    const board = new THREE.Group();
    scene.add(board);
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(8.45, 0.22, 8.45),
      new THREE.MeshStandardMaterial({ color: 0x1b1c1a, roughness: 0.38, metalness: 0.35 }),
    );
    base.position.y = -0.16;
    base.receiveShadow = true;
    base.castShadow = true;
    board.add(base);
    const tileGeometry = new THREE.BoxGeometry(0.996, 0.055, 0.996);
    const matrix = new THREE.Matrix4();
    const tileMaterials = [];
    for (let colour = 0; colour < 2; colour++) {
      const tiles = new THREE.InstancedMesh(tileGeometry, new THREE.MeshStandardMaterial({
        color: colour ? 0x68685f : 0x222724, roughness: 0.65, metalness: 0.08,
      }), 32);
      tileMaterials.push(tiles.material);
      let index = 0;
      for (let z = 0; z < 8; z++) for (let x = 0; x < 8; x++) {
        // A1 is dark and each queen starts on its own colour, also after the
        // complete arrangement and coordinate engraving rotate by 180°.
        if ((x + z + 1) % 2 === colour) {
          matrix.makeTranslation(x - 3.5, -0.028, z - 3.5);
          tiles.setMatrixAt(index++, matrix);
        }
      }
      tiles.receiveShadow = true;
      board.add(tiles);
    }

    // Small engraved coordinates keep the board rooted in the site's drawing language.
    const coordinateCanvas = document.createElement('canvas');
    coordinateCanvas.width = coordinateCanvas.height = 1024;
    const ctx = coordinateCanvas.getContext('2d');
    ctx.font = '17px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#a6a194';
    for (let i = 0; i < 8; i++) {
      const c = 88 + i * 121;
      ctx.fillText('abcdefgh'[i], c, 1010);
      ctx.fillText(String(8 - i), 14, c);
    }
    const coordinateTexture = new THREE.CanvasTexture(coordinateCanvas);
    coordinateTexture.colorSpace = THREE.SRGBColorSpace;
    const coordinates = new THREE.Mesh(new THREE.PlaneGeometry(8.45, 8.45), new THREE.MeshBasicMaterial({ map: coordinateTexture, transparent: true, depthWrite: false, opacity: 0.65 }));
    coordinates.rotation.x = -Math.PI / 2;
    coordinates.rotation.z = Math.PI;
    coordinates.position.y = 0.006;
    board.add(coordinates);
    board.traverse(object => { object.updateMatrix(); object.matrixAutoUpdate = false; });

    // Keep source triangles and dimensions; only convert CAD's Z-up to Three's Y-up.
    const geometries = await chessPieces(THREE);
    const chessSet = createChessSet(THREE, geometries, ivory, quietIvory, quietCharcoal);
    const heroes = chessSet.heroes;
    scene.add(chessSet.root);
    const labels = [];
    PIECES.forEach((piece, i) => {
      const label = document.createElement('span');
      label.className = 'chess-piece-label';
      label.textContent = piece.name;
      labelLayer.appendChild(label);
      labels[i] = label;
    });

    const robot = await robotPromise;
    if (robot) {
      scene.add(robot.root);
      section.classList.add('has-robot');
    }

    let raf = 0, active = false, current = 0, lastTime = 0, caption = -1;
    let lastShadowAt = -Infinity, frameCost = 16, frameSamples = 0, quality = 1;
    let lastQualityAt = 0, goodFrames = 0, warming = true;
    let lastPose = -1, cameraDirty = true, lastPickAt = 0, pointerDirty = false;
    let lastPaletteMix = -1, lastLabelsOpacity = -1;
    const poses = PIECES.map((_, i) => piecePose(i, 0));
    let width = 1, height = 1, start = 0, travel = 1;
    let target = 0, velocity = 0;
    let stopped = false;
    let floatClock = 0, idleBlend = 0, hoverChanging = false;
    let pointerInside = false, hovered = -1;
    let pointerX = 0, pointerY = 0, viewportRect;
    let covered = document.body.classList.contains('modal-open');
    const hoverLevels = new Float32Array(PIECES.length);
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const signalColour = new THREE.Color(0xff5a1f);
    const ivoryColour = new THREE.Color(0xe3dfd2);
    const ivoryDim = new THREE.Color(0x69695f);
    const blackColour = new THREE.Color(0x323835);
    const blackDim = new THREE.Color(0x202622);
    const colours = Object.fromEntries(Object.entries(PALETTES).map(([key, palette]) => [key, {
      // Compensate for the bright studio rig so pale PLA doesn't clip to white.
      // The palette retains the reference sRGB values; this is scene exposure.
      tiles: palette.tiles.map(hex => new THREE.Color(hex).multiplyScalar(key === 'original' ? .32 : 1)),
      opponent: new THREE.Color(palette.opponent).multiplyScalar(key === 'original' ? .55 : 1),
      opponentDim: new THREE.Color(palette.opponentDim).multiplyScalar(key === 'original' ? .55 : 1),
    }]));
    let inspection = 0;
    wakeScene = () => { requestFrame(); };

    function setHovered(index) {
      if (hovered === index) return;
      hovered = index;
      mount.classList.toggle('is-hovering', index !== -1);
      labels.forEach((label, i) => label.classList.toggle('is-selected', i === index));
    }
    function clearPointer() {
      pointerInside = pointerDirty = false;
      setHovered(-1);
      requestFrame();
    }
    viewport.addEventListener('pointermove', event => {
      if (event.buttons || (event.pointerType !== 'mouse' && event.pointerType !== 'pen')) return;
      pointerInside = true;
      pointerDirty = true;
      pointerX = event.clientX;
      pointerY = event.clientY;
      viewportRect = viewport.getBoundingClientRect();
      requestFrame();
    }, { passive: true });
    viewport.addEventListener('pointerleave', clearPointer);
    viewport.addEventListener('pointerdown', clearPointer);
    viewport.addEventListener('pointercancel', clearPointer);
    addEventListener('blur', clearPointer);

    function readProgress(snap = false) {
      target = reduced ? 0 : clamp((scrollY - start) / travel);
      if (snap) {
        current = target;
        velocity = 0;
        lastTime = 0;
      }
    }
    function onScroll() {
      // Scrolling always wins, even with a stationary pointer over a piece.
      const previous = target;
      readProgress();
      if (pointerInside) clearPointer();
      else if (target !== previous) requestFrame();
    }
    function requestFrame() {
      if (!raf && active && !document.hidden && !stopped && !covered && !warming) raf = requestAnimationFrame(frame);
    }
    function resize() {
      const nextWidth = viewport.clientWidth, nextHeight = viewport.clientHeight;
      viewportRect = viewport.getBoundingClientRect();
      const top = parseFloat(getComputedStyle(stage).top) || 0;
      start = Math.round(section.getBoundingClientRect().top + scrollY - top);
      travel = Math.max(1, section.clientHeight - stage.offsetHeight);
      readProgress(warming);
      if (nextWidth !== width || nextHeight !== height || cameraDirty) {
        width = nextWidth; height = nextHeight;
        renderer.setPixelRatio(pixelRatioFor(width, height, devicePixelRatio, quality));
        renderer.setSize(width, height);
        camera.aspect = width / height;
        camera.fov = narrow() ? 34 : 32;
        camera.updateProjectionMatrix();
        cameraDirty = true;
        renderer.shadowMap.needsUpdate = true;
      }
      requestFrame();
    }
    function draw(p, dt = 0, time = performance.now(), render = true) {
      const poseChanged = p !== lastPose;
      const paletteTarget = selectedPalette === 'original' ? 1 : 0;
      paletteMix = reduced ? paletteTarget : paletteMix + (paletteTarget - paletteMix) * (1 - Math.exp(-dt / 135));
      if (Math.abs(paletteMix - paletteTarget) < .0001) paletteMix = paletteTarget;
      if (paletteMix !== lastPaletteMix) {
        tileMaterials.forEach((material, i) => {
          material.color.lerpColors(colours.graphite.tiles[i], colours.original.tiles[i], paletteMix);
          material.roughness = .65 - paletteMix * .07;
          material.metalness = .08 * (1 - paletteMix);
        });
        blackColour.lerpColors(colours.graphite.opponent, colours.original.opponent, paletteMix);
        blackDim.lerpColors(colours.graphite.opponentDim, colours.original.opponentDim, paletteMix);
        quietCharcoal.roughness = .36 + paletteMix * .42;
        quietCharcoal.metalness = .23 - paletteMix * .19;
        lastPaletteMix = paletteMix;
      }
      const flight = ease(0.08, 0.32, p) * (1 - ease(0.83, 0.99, p));
      const fit = Math.max(1, (robot ? 0.98 : 1.12) / camera.aspect);
      const centerX = robot && camera.aspect < 1 ? -1.7 : 0;
      // Gentle dolly: the board stays anchored while the pieces take the foreground.
      if (poseChanged || cameraDirty) {
        camera.position.set((robot ? 11.2 : 10.5) * fit + centerX, ((robot ? 12.6 : 11.5) + flight * 0.5) * fit, (robot ? 19 : 16.5) * fit);
        viewTarget.set(centerX, (robot ? 2.05 : 1.05) + flight * (robot ? 0.55 : 1.25), robot ? -2.15 : 0);
        if (inspection) {
          const extraRoom = .12 * (1 - Math.cos(inspection));
          camera.position.sub(viewTarget).applyAxisAngle(camera.up, inspection)
            .multiplyScalar(1 + extraRoom).add(viewTarget);
        }
        camera.lookAt(viewTarget);
        camera.updateMatrixWorld();
        cameraDirty = false;
      }
      quietIvory.color.copy(ivoryColour).lerp(ivoryDim, flight * 0.8);
      quietCharcoal.color.copy(blackColour).lerp(blackDim, flight * 0.6);
      const labelsOpacity = ease(0.28, 0.37, p) * (1 - ease(0.77, 0.84, p));
      const orbit = reduced ? 0 : orbitPresence(p);
      if (!orbit) idleBlend = 0;
      else if (hovered === -1) {
        floatClock += dt / 1000;
        const resting = Math.abs(target - p) < .001;
        idleBlend += ((resting ? 1 : 0) - idleBlend) * (1 - Math.exp(-dt / 210));
      }
      heroes.forEach((mesh, i) => {
        if (poseChanged) Object.assign(poses[i], piecePose(i, p));
        const pose = poses[i];
        mesh.position.set(pose.x, pose.y + floatOffset(i, floatClock, p, idleBlend), pose.z);
        mesh.rotation.y = pose.rotation;
      });
      robot?.update(p, paletteMix);

      // Pick the real STL surface. Empty space between pieces does not activate a hover.
      let picked = hovered;
      if (pointerInside && orbit > 0.9) {
        if (pointerDirty || poseChanged || time - lastPickAt > 100) {
          pointer.set((pointerX - viewportRect.left) / width * 2 - 1, -(pointerY - viewportRect.top) / height * 2 + 1);
          heroes.forEach(mesh => mesh.updateWorldMatrix(true, false));
          raycaster.setFromCamera(pointer, camera);
          const hit = raycaster.intersectObjects(heroes, false)[0];
          picked = hit ? heroes.indexOf(hit.object) : -1;
          pointerDirty = false; lastPickAt = time;
        }
      } else picked = -1;
      setHovered(picked);
      const hoverEase = 1 - Math.exp(-dt / 115);
      hoverChanging = false;
      heroes.forEach((mesh, i) => {
        const goal = i === hovered ? 1 : 0;
        hoverLevels[i] += (goal - hoverLevels[i]) * hoverEase;
        if (Math.abs(goal - hoverLevels[i]) < .002) hoverLevels[i] = goal;
        else hoverChanging = true;
        // The orbit gate guarantees the original scale and colour before landing.
        const highlight = hoverLevels[i] * orbit;
        mesh.scale.setScalar(1 + highlight * 0.06);
        mesh.material.color.copy(ivoryColour).lerp(signalColour, highlight * 0.18);
        mesh.material.emissiveIntensity = highlight * 0.12;
        if (innerWidth > 700 && innerHeight > 560 && labelsOpacity > 0) {
          projected.set(mesh.position.x, mesh.position.y - 0.16, mesh.position.z).project(camera);
          labels[i].style.transform = `translate(${((projected.x * 0.5 + 0.5) * width).toFixed(2)}px, ${((-projected.y * 0.5 + 0.5) * height).toFixed(2)}px) translateX(-50%)`;
        }
        if (labelsOpacity !== lastLabelsOpacity) labels[i].style.opacity = String(labelsOpacity);
      });
      lastLabelsOpacity = labelsOpacity;
      const nextCaption = p < 0.26 ? 0 : p < 0.84 ? 1 : 2;
      if (nextCaption !== caption) {
        caption = nextCaption;
        [captionNumber.textContent, captionTitle.textContent, captionDetail.textContent] = captions[caption];
      }
      if (poseChanged) {
        progress.style.transform = `scaleX(${p})`;
        hint.style.opacity = String(1 - ease(0, .1, p));
      }
      if (poseChanged || hoverChanging || time - lastShadowAt > 120) {
        renderer.shadowMap.needsUpdate = true;
        lastShadowAt = time;
      }
      lastPose = p;
      if (render) renderer.render(scene, camera);
    }
    function frame(time) {
      raf = 0;
      const elapsed = time - (lastTime || time - 16);
      const dt = frameDelta(elapsed);
      // Keep smooth display-rate motion on phones. If sustained GPU load is
      // high, lower pixel density instead of dropping the idle loop to 30 fps.
      if (lastTime && elapsed < 100) {
        frameCost += (elapsed - frameCost) * 0.04;
        goodFrames = frameCost < 18 ? goodFrames + 1 : 0;
        if (++frameSamples >= 90 && time - lastQualityAt > 2500 && frameCost > 23 && quality > .5) {
          quality = Math.max(.5, quality * .8);
          lastQualityAt = time;
          renderer.setPixelRatio(pixelRatioFor(width, height, devicePixelRatio, quality));
          renderer.setSize(width, height);
        } else if (goodFrames > 360 && quality < 1 && time - lastQualityAt > 10000) {
          quality = Math.min(1, quality / .8);
          lastQualityAt = time; goodFrames = 0;
          renderer.setPixelRatio(pixelRatioFor(width, height, devicePixelRatio, quality));
          renderer.setSize(width, height);
        }
        if (frameSamples >= 90) frameSamples = 0;
      }
      lastTime = time;
      if (hovered === -1 && (current !== target || velocity)) {
        const next = followScroll(current, velocity, target, dt);
        current = next.position;
        velocity = next.velocity;
      }
      draw(current, dt, time);
      // Once the highlight settles, a hovered scene needs no render loop.
      const moving = hovered === -1 && (current !== target || velocity || orbitPresence(current));
      if (moving || hoverChanging || paletteMix !== (selectedPalette === 'original' ? 1 : 0)) requestFrame();
    }
    function setMotion() {
      reduced = motionPreference.matches;
      section.classList.toggle('is-scrollable', !reduced && !stopped);
      clearPointer();
      viewport.setAttribute('aria-label', 'Custom chessboard and pieces' +
        (robot ? ' with the SO-101 arm' : '') +
        (reduced ? '.' : '. Scroll to lift, rotate and return six pieces. Hover over a floating piece to hold the scene.'));
      resize();
      readProgress(true);
    }
    const visibility = new IntersectionObserver(entries => {
      active = entries[0].isIntersecting;
      if (active) { readProgress(true); requestFrame(); }
      else { cancelAnimationFrame(raf); raf = 0; clearPointer(); }
    });
    visibility.observe(viewport);
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(viewport);
    sizeObserver.observe(section);
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; clearPointer(); }
      else { readProgress(true); requestFrame(); }
    });
    new MutationObserver(() => {
      covered = document.body.classList.contains('modal-open');
      if (covered) { cancelAnimationFrame(raf); raf = 0; clearPointer(); }
      else { lastTime = 0; requestFrame(); }
    }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    motionPreference.addEventListener('change', setMotion);
    renderer.domElement.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      stopped = true;
      cancelAnimationFrame(raf);
      raf = 0;
      clearPointer();
      fallback();
    });
    renderer.domElement.addEventListener('webglcontextrestored', () => {
      stopped = false;
      section.classList.add('is-ready');
      setMotion();
      requestFrame();
    });
    setMotion();
    paletteMix = selectedPalette === 'original' ? 1 : 0;
    draw(current, 0, performance.now(), false);
    await renderer.compileAsync(scene, camera);
    inspectModel(viewport, angle => {
      inspection = angle;
      cameraDirty = true;
      clearPointer();
    });
    warming = false;
    draw(current);
    section.classList.add('is-ready');
    requestFrame();
  } catch (error) {
    renderer?.dispose();
    mount.replaceChildren();
    console.warn('The chess study is using its static preview.', error);
    fallback();
  }
}

section.querySelector('.chess-skip').addEventListener('click', event => {
  event.preventDefault();
  const work = document.getElementById('work');
  work.tabIndex = -1;
  work.focus({ preventScroll: true });
  work.scrollIntoView({ behavior: 'instant' });
});

// Visitors opening a deep link to an older entry can skip the heavy scene.
const preload = new IntersectionObserver(entries => {
  if (!entries.some(entry => entry.isIntersecting)) return;
  preload.disconnect();
  init();
}, { rootMargin: '120px 0px' });
preload.observe(section);

// The link also works without scripting. No video source is assigned
// until a visitor opens the player. The existing scene pauses underneath.
function setupComparison() {
  const dialog = document.querySelector('.act-player');
  const video = dialog.querySelector('video');
  if (!dialog.showModal) return;
  for (const link of document.querySelectorAll('[data-preview]')) {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button) return;
      event.preventDefault();
      if (!video.hasAttribute('src')) video.src = link.href;
      document.body.classList.add('modal-open');
      dialog.showModal();
      video.currentTime = 0;
      video.play().catch(() => { /* Native controls remain usable if playback needs a second tap. */ });
    });
  }
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    video.pause();
    document.body.classList.remove('modal-open');
  });
  window.addEventListener('pagehide', () => {
    if (dialog.open) dialog.close();
  });
}
setupComparison();
