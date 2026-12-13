export function swipeStep(dx, width) {
  const threshold = Math.min(32, Math.max(24, width * .08));
  return Math.abs(dx) >= threshold ? -Math.sign(dx) : 0;
}

// A slot moves along one side of the ellipse. The centre never spins
// with the gesture. Both previews and WebGL cameras use this projection.
export function orbitPose(d) {
  const edge = Math.min(1, Math.abs(d));
  // Fit each silhouette inside its half of the stage at the crossing.
  const scale = (1 - edge) * (1 - edge * .12);
  return {
    x: Math.sign(d) * .485 * (1 - scale),
    y: -.30 * edge * edge,
    scale,
    label: Math.min(1, Math.max(0, (0.5 - edge) * 5)),
  };
}

function createOrbit(stage) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const cards = [...stage.querySelectorAll('.project')];
  const controls = document.querySelector('.selector');
  const buttons = [...controls.querySelectorAll('.project-tabs button')];
  const requested = new URLSearchParams(location.search).get('project');
  const linked = cards.findIndex(card => card.getAttribute('href') === requested + '.html');
  const saved = history.state?.portfolioSlide;
  const count = cards.length;
  const wrap = i => (i % count + count) % count;
  let index = cards[saved] ? saved : Math.max(0, linked);
  let manual = linked >= 0 || saved != null;
  let position = index, target = index;
  let drag, timer, frame, hovering = false, inView = true, suppressClick = false;
  const orbit = { poses: new Map(), changed: null };

  function autoplay() {
    clearTimeout(timer);
    if (manual || drag || hovering || !inView || document.hidden || motion.matches ||
        document.body.matches('.splash-active, .modal-open')) return;
    timer = setTimeout(() => select(target + 1, true), 8500);
  }
  function remember() {
    manual = true;
    clearTimeout(timer);
    history.replaceState({ ...history.state, portfolioSlide: index }, '');
  }
  function mark() {
    const transfer = cards.includes(document.activeElement);
    cards.forEach((card, i) => {
      const active = i === index;
      card.inert = !active;
      card.classList.toggle('current', active);
      buttons[i].setAttribute('aria-pressed', String(active));
    });
    if (transfer) cards[index].focus({ preventScroll: true });
  }
  function draw(value) {
    position = value;
    cards.forEach((card, i) => {
      const d = i - value - Math.round((i - value) / count) * count;
      if (Math.abs(d) >= 1) {
        orbit.poses.delete(card);
        card.classList.remove('in-view');
        return;
      }
      const pose = orbitPose(d);
      orbit.poses.set(card, pose);
      card.classList.add('in-view');
      card.style.setProperty('--alpha', pose.label);
      card.style.setProperty('--shift', d * 26 + 'px');
      card.style.setProperty('--preview', 'translate3d(' + (100 * pose.x) + '%, ' + (100 * pose.y) + '%, 0) scale(' + pose.scale + ')');
    });
    orbit.changed?.();
  }
  function select(next, automatic = false, releaseSpeed = 0) {
    cancelAnimationFrame(frame);
    target = next;
    index = wrap(next);
    mark();
    if (!automatic) remember();
    const from = position;
    const distance = next - from;
    const duration = automatic ? 1000 : 210 + Math.min(Math.abs(distance), 1) * 405;
    const start = performance.now();
    const slope = distance ? Math.max(0, Math.min(2.5, releaseSpeed * duration / distance)) : 0;
    function finish() {
      frame = 0;
      target = index;
      draw(index);
      autoplay();
    }
    if (motion.matches || Math.abs(distance) < .001) return finish();
    function step(now) {
      const t = Math.max(0, (now - start) / duration);
      if (t >= 1) return finish();
      const p = automatic ? t*t*t*(10 + t*(-15 + 6*t)) : t*t*(3-2*t) + slope*t*(1-t)*(1-t);
      draw(from + p * distance);
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
  }
  function choose(i) {
    select(i + count * Math.round((position - i) / count));
  }
  buttons.forEach((button, i) => button.addEventListener('click', () => choose(i)));
  controls.querySelector('.previous').addEventListener('click', () => choose(wrap(index-1)));
  controls.querySelector('.next').addEventListener('click', () => choose(wrap(index+1)));
  const main = stage.parentElement;
  main.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    choose(wrap(index + (e.key === 'ArrowRight' ? 1 : -1)));
    if (buttons.includes(e.target)) buttons[index].focus({ preventScroll: true });
  });
  main.addEventListener('focusin', e => {
    if (e.target.matches(':focus-visible')) { manual = true; clearTimeout(timer); }
  });
  for (const element of [...stage.querySelectorAll('.project-copy'), controls]) {
    element.addEventListener('pointerenter', e => {
      if (e.pointerType === 'mouse') { hovering = true; clearTimeout(timer); }
    });
    element.addEventListener('pointerleave', e => {
      if (e.pointerType === 'mouse') { hovering = false; autoplay(); }
    });
  }

  stage.addEventListener('dragstart', e => e.preventDefault());
  stage.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || drag) return;
    clearTimeout(timer);
    suppressClick = false;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, width: cards[index].querySelector('.model').clientWidth };
  });
  stage.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = Math.abs(e.clientY - drag.y);
    if (!drag.horizontal) {
      if (Math.max(Math.abs(dx), dy) < 6) return;
      if (dy >= Math.abs(dx)) { drag = null; autoplay(); return; }
      stage.setPointerCapture(e.pointerId);
      drag.horizontal = suppressClick = true;
      cancelAnimationFrame(frame);
      drag.from = position;
      drag.base = Math.round(position);
      drag.time = e.timeStamp;
      drag.last = e.clientX;
      drag.speed = 0;
    }
    if (!motion.matches) {
      const dt = Math.max(8, e.timeStamp - drag.time);
      drag.speed = (drag.last - e.clientX) / (dt * drag.width * .78);
      drag.time = e.timeStamp;
      drag.last = e.clientX;
      const next = drag.from - dx / (drag.width * .78);
      draw(Math.min(drag.base + 1, Math.max(drag.base - 1, next)));
    }
  });
  function release(e) {
    if (drag?.id !== e.pointerId || (e.type === 'lostpointercapture' && e.target !== stage)) return;
    const { horizontal, base, x, width, time, speed } = drag;
    drag = null;
    if (!horizontal) return autoplay();
    const delta = e.type === 'pointerup' ? swipeStep(e.clientX - x, width) : 0;
    select(base + delta, false, e.timeStamp - time < 80 ? speed : 0);
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(name, release);
  stage.addEventListener('click', e => {
    if (suppressClick && e.detail) {
      e.preventDefault();
      suppressClick = false;
    } else if (e.target.closest('.project')) remember();
  }, true);
  motion.addEventListener('change', () => {
    if (motion.matches) select(target, true);
    autoplay();
  });
  for (const name of ['introend','profilechange','visibilitychange']) document.addEventListener(name, autoplay);
  window.addEventListener('pageshow', autoplay);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= .35;
      autoplay();
    }, { threshold: .35 }).observe(stage);
  }
  stage.classList.add('orbit');
  controls.hidden = false;
  mark();
  draw(index);
  autoplay();
  return orbit;
}
const stage = typeof document !== 'undefined' && document.querySelector('.projects');
export const orbit = stage && createOrbit(stage);
