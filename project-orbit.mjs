export function swipeStep(dx, width, velocity = 0) {
  const threshold = Math.min(32, Math.max(24, width * .08));
  const flick = Math.abs(dx) >= 14 && Math.sign(dx) * velocity > .38;
  return Math.abs(dx) >= threshold || flick ? -Math.sign(dx) : 0;
}

// Front projection of three equally spaced models on a tilted ring.
// Depth compresses the rear of the ring without changing the model cameras.
export function orbitPose(d, compact = false) {
  const angle = d * (2 * Math.PI / 3);
  const depth = (1 - Math.cos(angle)) / 2;
  const rear = Math.max(0, (depth - .75) / .25);
  return {
    x: Math.sin(angle) * (.205 + .333 * depth),
    y: compact ? -.49 * (depth - .15 * rear ** 2) / .75 : -.44 * depth,
    scale: .16 + .84 * (1 - depth) ** 2.8,
    opacity: Math.min(1, (1 - depth) * 2.45),
  };
}

// Read deltaMode before the deltas. Don't intercept pinch-to-zoom, or
// vertical wheels on pages where the visitor can scroll.
export function wheelPixels(e, width, canScroll) {
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? width : 1;
  if (e.ctrlKey || e.metaKey || e.altKey) return 0;
  if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return e.deltaX * unit;
  return (e.shiftKey || !canScroll) ? e.deltaY * unit : 0;
}

// WheelEvent has no device identifier. A mouse emits distinct, often
// equal-sized ticks. Trackpad momentum decays across many small events.
export function wheelStep(burst, dx, now, threshold = 26, tick = false) {
  const gap = now - burst.time;
  const magnitude = Math.abs(dx);
  const reverse = Math.sign(dx) !== Math.sign(burst.sum) && magnitude >= 5;
  const repeatedTick = tick && burst.tick && magnitude >= threshold &&
    ((gap >= 48 && magnitude >= burst.last * .95) ||
     (now - burst.started >= 220 && magnitude >= burst.peak * .95));
  // A second swipe can begin before the first swipe's inertia has ended.
  const renewed = gap >= 65 && magnitude >= Math.max(8, burst.last * 1.8);
  if (burst.time === undefined || gap > 155 || reverse || (burst.taken && (repeatedTick || renewed))) {
    burst.sum = 0;
    burst.taken = false;
    burst.started = now;
    burst.peak = 0;
  }
  burst.tick = tick;
  burst.time = now;
  burst.last = magnitude;
  burst.peak = Math.max(burst.peak, magnitude);
  if (burst.taken) return 0;
  burst.sum += dx;
  if (Math.abs(burst.sum) < threshold) return 0;
  burst.taken = true;
  return Math.sign(burst.sum);
}

function createOrbit(stage) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const cards = [...stage.querySelectorAll('.project')];
  const compact = matchMedia('(max-aspect-ratio: 8/5) and (min-height: 571px), (orientation: portrait)');
  const models = cards.map(card => card.querySelector('.model'));
  const titles = cards.map(card => card.querySelector('.project-copy'));
  const controls = document.querySelector('.selector');
  const arrows = stage.querySelector('.orbit-controls');
  const buttons = [...controls.querySelectorAll('.project-tabs button')];
  const requested = new URLSearchParams(location.search).get('project');
  const linked = cards.findIndex(card => card.getAttribute('href') === requested + '.html');
  const saved = history.state?.portfolioSlide;
  const count = cards.length;
  const wrap = i => (i % count + count) % count;
  const nearest = (i, from) => i + count * Math.round((from - i) / count);
  let index = cards[saved] ? saved : Math.max(0, linked);
  let manual = linked >= 0 || saved != null;
  let position = index, target = index;
  let drag, timer, frame, hovering = false, inView = true, suppressClick = false;
  const orbit = { current: models[index], moving: false, changed: null };

  function autoplay() {
    clearTimeout(timer);
    if (manual || drag || orbit.moving || hovering || !inView || document.hidden ||
        motion.matches || document.body.matches('.splash-active, .modal-open')) return;
    timer = setTimeout(() => select(target + 1, true), 8500);
  }
  function remember() {
    manual = true;
    clearTimeout(timer);
    if (history.state?.portfolioSlide !== index) {
      history.replaceState({ ...history.state, portfolioSlide: index }, '');
    }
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
  function setMoving(moving) {
    if (moving === orbit.moving && orbit.current === models[index]) return;
    orbit.moving = moving;
    if (!moving) orbit.current = models[index];
    stage.classList.toggle('moving', moving);
    orbit.changed?.();
  }
  let featured;
  function draw(value) {
    position = value;
    // Keep a readable title even if the user holds halfway between models.
    const closest = wrap(Math.round(value));
    if (featured !== closest) {
      featured = closest;
      titles.forEach((title, i) => title.classList.toggle('featured', i === closest));
    }
    models.forEach((model, i) => {
      const d = nearest(i, value) - value;
      const pose = orbitPose(d, compact.matches);
      model.style.transform = 'translate3d(' + (100 * pose.x) + '%, ' + (100 * pose.y) + '%, 0) scale(' + pose.scale + ')';
      model.style.opacity = pose.opacity;
      model.style.zIndex = Math.abs(d) <= .5 ? 2 : Math.abs(d) <= 1 ? 1 : 0;
    });
  }

  const burst = {};
  let wheelRelease;
  function select(next, automatic = false, velocity = 0) {
    clearTimeout(wheelRelease);
    cancelAnimationFrame(frame);
    target = next;
    index = wrap(next);
    mark();
    if (!automatic) remember();
    const from = position;
    const distance = next - from;
    const start = performance.now();
    function finish() {
      frame = 0;
      target = index;
      draw(index);
      setMoving(false);
      autoplay();
    }
    if (motion.matches || Math.abs(distance) < .001) return finish();
    setMoving(true);
    // Critically damped release. Continue from the finger velocity and
    // evaluate real elapsed time, independent of the screen refresh rate.
    const rate = automatic ? 9 : 22;
    const slope = Math.max(0, Math.min(rate, velocity / distance));
    function step(now) {
      const t = Math.max(0, now - start) / 1000;
      const remaining = (1 + (rate - slope) * t) * Math.exp(-rate * t);
      if (remaining * Math.abs(distance) < .0015) return finish();
      draw(next - remaining * distance);
      frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
  }
  function choose(i) {
    if (drag) return;
    burst.taken = true;
    select(nearest(i, position));
  }
  // Continue in the requested direction even when a previous transition
  // is still in flight, including the seam between the last and first card.
  function advance(direction) {
    if (drag) return;
    burst.taken = true;
    select(target + direction);
  }
  buttons.forEach((button, i) => button.addEventListener('click', () => choose(i)));
  arrows.querySelector('.previous').addEventListener('click', () => advance(-1));
  arrows.querySelector('.next').addEventListener('click', () => advance(1));
  const main = stage.parentElement;
  main.addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.altKey || e.metaKey || e.ctrlKey ||
        !(stage.contains(e.target) || controls.contains(e.target))) return;
    e.preventDefault();
    advance(e.key === 'ArrowRight' ? 1 : -1);
    if (buttons.includes(e.target)) buttons[index].focus({ preventScroll: true });
  });
  main.addEventListener('focusin', e => {
    if (e.target.matches(':focus-visible')) { manual = true; clearTimeout(timer); }
  });
  for (const element of [stage, controls]) {
    element.addEventListener('pointerenter', e => {
      if (e.pointerType === 'mouse') { hovering = true; clearTimeout(timer); }
    });
    element.addEventListener('pointerleave', e => {
      if (e.pointerType === 'mouse') { hovering = false; autoplay(); }
    });
  }

  let wheelBase, wheelPosition;
  function paintWheel() {
    frame = 0;
    draw(wheelPosition);
  }
  function finishWheel() {
    burst.taken = true;
    const step = Math.abs(burst.sum) >= 26 ? Math.sign(burst.sum) : 0;
    select(wheelBase + step);
  }
  function onWheel(e) {
    if (drag || document.body.matches('.splash-active, .modal-open') || window.visualViewport?.scale > 1) return;
    const scrollable = document.documentElement.scrollHeight > innerHeight + 1;
    const dx = wheelPixels(e, stage.clientWidth, scrollable);
    if (!dx) return;
    if (e.cancelable) e.preventDefault();
    // Discrete mouse notches step immediately. Continuous horizontal input
    // tracks the fingers until release or the point of commitment.
    const continuous = e.deltaMode === 0 && Math.abs(e.deltaX) > Math.abs(e.deltaY) && !motion.matches;
    const travel = Math.min(420, models[index].clientWidth * .65);
    const tick = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 26);
    const threshold = continuous ? travel * .35 : e.deltaMode === 1 ? 16 : 26;
    const step = wheelStep(burst, dx, e.timeStamp, threshold, tick);
    if (step) return advance(step);
    if (!continuous || burst.taken || Math.abs(burst.sum) < 3) return;
    clearTimeout(wheelRelease);
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    wheelBase = nearest(index, position);
    wheelPosition = wheelBase + burst.sum / travel;
    setMoving(true);
    frame = requestAnimationFrame(paintWheel);
    wheelRelease = setTimeout(finishWheel, 78);
  }
  stage.addEventListener('wheel', onWheel, { passive: false });
  controls.addEventListener('wheel', onWheel, { passive: false });

  stage.addEventListener('dragstart', e => e.preventDefault());
  stage.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || drag || window.visualViewport?.scale > 1) return;
    clearTimeout(timer);
    if (orbit.moving) select(Math.round(position));
    suppressClick = false;
    drag = {
      id: e.pointerId, x: e.clientX, y: e.clientY, width: models[index].clientWidth,
      time: e.timeStamp, last: e.clientX, speed: 0,
    };
  });
  function paintDrag() {
    frame = 0;
    draw(drag.pending);
  }
  function move(e) {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = Math.abs(e.clientY - drag.y);
    if (!drag.horizontal) {
      if (Math.max(Math.abs(dx), dy) < 5) return;
      if (dy >= Math.abs(dx)) { drag = null; autoplay(); return; }
      stage.setPointerCapture(e.pointerId);
      drag.horizontal = suppressClick = true;
      cancelAnimationFrame(frame);
      frame = 0;
      drag.from = position;
      drag.base = Math.round(position);
      drag.travel = Math.min(490, drag.width * .61);
      setMoving(true);
    }
    const dt = Math.max(4, e.timeStamp - drag.time);
    drag.speed = (e.clientX - drag.last) / dt;
    drag.time = e.timeStamp;
    drag.last = e.clientX;
    const next = drag.from - dx / drag.travel;
    drag.pending = Math.min(drag.base + 1, Math.max(drag.base - 1, next));
    if (!motion.matches && !frame) frame = requestAnimationFrame(paintDrag);
  }
  // Keep tracking even if a mouse leaves the stage before crossing the slop.
  window.addEventListener('pointermove', move, { passive: true });
  // A fast horizontal fling can consume the *next* tap in Chromium. Only
  // cancel a one-finger move after direction lock, never scroll or pinch.
  stage.addEventListener('touchmove', e => {
    if (drag?.horizontal && e.touches.length === 1 && e.cancelable) e.preventDefault();
  }, { passive: false });
  function release(e) {
    if (drag?.id !== e.pointerId || (e.type === 'lostpointercapture' && e.target !== stage)) return;
    const { horizontal, base, x, width, time, speed, travel } = drag;
    drag = null;
    if (!horizontal) return autoplay();
    const velocity = e.timeStamp - time < 70 ? speed : 0;
    const delta = e.type === 'pointerup' ? swipeStep(e.clientX - x, width, velocity) : 0;
    select(base + delta, false, -velocity * 1000 / travel);
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) window.addEventListener(name, release);
  stage.addEventListener('click', e => {
    if (suppressClick && e.detail) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    } else if (e.target.closest('.project')) remember();
  }, true);
  motion.addEventListener('change', () => {
    if (motion.matches && !drag) select(target, true);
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
  compact.addEventListener('change', () => draw(position));
  // Native two-axis panning should win while the page is zoomed in.
  const followZoom = () => stage.classList.toggle('zoomed', window.visualViewport?.scale > 1);
  window.visualViewport?.addEventListener('resize', followZoom);
  followZoom();
  stage.classList.add('orbit');
  controls.hidden = arrows.hidden = false;
  mark();
  draw(index);
  autoplay();
  return orbit;
}
const stage = typeof document !== 'undefined' && document.querySelector('.projects');
export const orbit = stage && createOrbit(stage);
