// Distance alone decides the gesture, even if the visitor holds before lifting.
export function swipeStep(dx, width) {
  const threshold = Math.min(32, Math.max(24, width * .08));
  return Math.abs(dx) >= threshold ? -Math.sign(dx) : 0;
}

export function dragYaw(dx, width) {
  return -.62 * Math.tanh(dx / (width * .3));
}

function createOrbit(stage) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 700px), (max-width: 1024px) and (max-aspect-ratio: 4/5), (max-width: 960px) and (max-height: 540px)');
  const controls = stage.querySelector('.orbit-controls');
  const cards = [...stage.querySelectorAll('.project')];
  const orbit = { enabled: false, current: null, yaw: 0, changed: null, beforeChange: null };
  const requested = new URLSearchParams(location.search).get('project');
  const linked = cards.findIndex(card => card.getAttribute('href') === requested + '.html');
  const saved = history.state?.portfolioSlide;
  let selected = cards[saved] ? saved : Math.max(0, linked);
  let manual = linked >= 0 || saved != null;
  let drag, timer, frame, hovering = false, inView = true, suppressClick = false;

  const buttons = cards.map((card, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = card.querySelector('h2').textContent;
    button.addEventListener('click', () => select(i));
    controls.append(button);
    return button;
  });

  function autoplay() {
    clearTimeout(timer);
    if (!orbit.enabled || manual || drag || hovering || !inView || document.hidden ||
        motion.matches || document.body.classList.contains('splash-active')) return;
    timer = setTimeout(() => select(selected + 1, true), 6500);
  }
  function remember() {
    manual = true;
    clearTimeout(timer);
    history.replaceState({ ...history.state, portfolioSlide: selected }, '');
  }
  function turn(yaw) {
    orbit.yaw = yaw;
    // Keep the static version interactive on devices without WebGL.
    orbit.current.style.setProperty('--tilt', -yaw + 'rad');
    orbit.changed?.();
  }
  function settle(from) {
    cancelAnimationFrame(frame);
    if (motion.matches || !from) return turn(0);
    const start = performance.now();
    function animate(now) {
      const t = Math.max(0, Math.min(1, (now - start) / 420));
      turn(from * (1 - t) ** 3);
      if (t < 1) frame = requestAnimationFrame(animate);
    }
    turn(from);
    frame = requestAnimationFrame(animate);
  }
  function paint() {
    orbit.current = cards[selected];
    cards.forEach((card, i) => {
      const active = i === selected;
      card.inert = !active;
      card.setAttribute('aria-label', buttons[i].textContent + ', ' + card.querySelector('.project-open').textContent.trim());
      card.classList.toggle('current', active);
      buttons[i].setAttribute('aria-pressed', String(active));
    });
  }
  function select(index, automatic = false) {
    const next = (index + cards.length) % cards.length;
    const direction = (next - selected + cards.length) % cards.length === 1 ? 1 : -1;
    const transfer = orbit.current === document.activeElement;
    if (next !== selected) {
      if (!motion.matches) orbit.beforeChange?.();
      selected = next;
      paint();
      if (transfer) orbit.current.focus({ preventScroll: true });
      settle(-direction * .42);
    } else {
      settle(orbit.yaw);
    }
    if (automatic) autoplay();
    else remember();
  }

  stage.addEventListener('keydown', e => {
    if (!orbit.enabled || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    select(selected + (e.key === 'ArrowRight' ? 1 : -1));
    if (controls.contains(e.target)) buttons[selected].focus({ preventScroll: true });
  });
  stage.addEventListener('focusin', () => {
    if (orbit.enabled) { manual = true; clearTimeout(timer); }
  });
  stage.addEventListener('pointerenter', e => {
    if (e.pointerType === 'mouse') { hovering = true; clearTimeout(timer); }
  });
  stage.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse') { hovering = false; autoplay(); }
  });
  stage.addEventListener('dragstart', e => { if (orbit.enabled) e.preventDefault(); });
  stage.addEventListener('pointerdown', e => {
    if (!orbit.enabled || !e.isPrimary || e.button !== 0 || drag) return;
    clearTimeout(timer);
    suppressClick = false;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, width: stage.clientWidth };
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
    }
    if (!motion.matches) turn(dragYaw(dx, drag.width));
  });
  function release(e) {
    if (drag?.id !== e.pointerId) return;
    // The original link also loses implicit touch capture when the stage takes over.
    if (e.type === 'lostpointercapture' && e.target !== stage) return;
    const { horizontal, x, width } = drag;
    drag = null;
    if (horizontal) select(selected + (e.type === 'pointerup' ? swipeStep(e.clientX - x, width) : 0));
    else autoplay();
  }
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(name, release);
  stage.addEventListener('click', e => {
    if (!orbit.enabled) return;
    if (suppressClick && e.detail) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    } else if (e.target.closest('.project')) remember();
  }, true);

  function layout() {
    cancelAnimationFrame(frame);
    drag = null;
    orbit.enabled = compact.matches;
    stage.classList.toggle('orbit', orbit.enabled);
    controls.hidden = !orbit.enabled;
    if (orbit.enabled) {
      paint();
      turn(0);
    } else {
      for (const card of cards) {
        card.inert = false;
        card.removeAttribute('aria-label');
        card.classList.remove('current');
        card.style.removeProperty('--tilt');
      }
    }
    stage.dispatchEvent(new Event('orbitlayout'));
    autoplay();
  }
  motion.addEventListener('change', () => {
    if (orbit.enabled && motion.matches) settle(0);
    autoplay();
  });
  document.addEventListener('introend', autoplay);
  document.addEventListener('visibilitychange', autoplay);
  window.addEventListener('pageshow', autoplay);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.intersectionRatio >= .35;
      autoplay();
    }, { threshold: .35 }).observe(stage);
  }
  compact.addEventListener('change', layout);
  layout();
  return orbit;
}

const stage = typeof document !== 'undefined' && document.querySelector('.projects');
export const orbit = stage && createOrbit(stage);
