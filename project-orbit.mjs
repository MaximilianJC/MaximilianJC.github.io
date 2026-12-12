// Positions are in project widths. Only the two neighbours on the front
// of the orbit can enter the viewport. The same pose drives WebGL and posters.
export function orbitPose(index, position, count = 3) {
  const delta = index - position;
  const d = delta - Math.round(delta / count) * count;
  if (Math.abs(d) >= 1) return null;
  const angle = d * Math.PI / 2;
  const depth = Math.cos(angle);
  return {
    x: .36 * Math.sin(angle) + .23 * d ** 3,
    y: -.2 * (1 - depth),
    scale: depth ** 1.95,
    yaw: -.78 * angle,
    label: Math.abs(d) <= .5 ? 1 - .55 * (2*d)**4 : 0,
  };
}

export function destination(position, velocity) {
  const direction = Math.sign(velocity);
  const lead = Math.min(.38, Math.abs(velocity) * .16);
  return Math.round(position + direction * lead);
}

function createOrbit(stage) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 700px), (max-width: 1024px) and (max-aspect-ratio: 4/5), (max-width: 960px) and (max-height: 540px)');
  const controls = stage.querySelector('.orbit-controls');
  const steps = controls.querySelector('.orbit-steps');
  const status = controls.querySelector('.orbit-status');
  const cards = [...stage.querySelectorAll('.project')];
  const count = cards.length;
  const wrap = n => ((n % count) + count) % count;
  const names = cards.map(card => card.querySelector('h2').textContent);
  const orbit = { enabled: false, poses: new Map(), changed: null };
  const requested = new URLSearchParams(location.search).get('project');
  const linked = cards.findIndex(card => card.getAttribute('href') === requested + '.html');
  let position = history.state?.portfolioSlide ?? Math.max(0, linked);
  let selected = -1, target = position;
  let drag = null, suppressClick = false, autoTimer, raf;
  let onScreen = true, focused = false;

  const buttons = names.map((name, i) => {
    const step = document.createElement('button');
    step.type = 'button';
    step.setAttribute('aria-label', 'Show ' + name);
    step.addEventListener('click', () => {
      move(i - Math.round((i - position) / count) * count);
    });
    steps.append(step);
    return step;
  });

  function restart(delay = 5200) {
    clearTimeout(autoTimer);
    if (!orbit.enabled || drag || raf || !onScreen || focused || document.hidden ||
        motion.matches || document.body.classList.contains('splash-active')) return;
    autoTimer = setTimeout(() => move(target + 1, true), delay);
  }
  function draw(value) {
    position = value;
    const active = wrap(Math.round(value));
    const transfer = selected !== active && cards[selected] === document.activeElement && focused;
    cards.forEach((card, i) => {
      const pose = orbitPose(i, value, count);
      orbit.poses.set(card, pose);
      if (selected !== active) {
        card.inert = i !== active;
        card.classList.toggle('current', i === active);
        buttons[i].setAttribute('aria-current', String(i === active));
      }
      card.style.visibility = pose ? 'visible' : 'hidden';
      if (!pose) return;
      card.style.setProperty('--label', i === active ? pose.label : 0);
      card.style.setProperty('--offset', (1 - pose.label) * 7 + 'px');
      card.style.setProperty('--pose', 'translate3d(' + (100*pose.x) + '%, ' + (100*pose.y) + '%, 0) scale(' + pose.scale + ')');
    });
    selected = active;
    if (transfer) cards[active].focus({ preventScroll: true });
    orbit.changed?.();
  }
  function stop() {
    clearTimeout(autoTimer);
    cancelAnimationFrame(raf);
    raf = 0;
  }
  function move(to, automatic = false, velocity = 0) {
    stop();
    target = to;
    const from = position, distance = to - from;
    const duration = automatic ? 930 : Math.min(570, 220 + Math.abs(distance) * 340);
    const started = performance.now();
    function finish() {
      raf = 0;
      target = wrap(to);
      draw(target);
      if (!automatic) status.textContent = names[target] + ', ' + (target+1) + ' of ' + count;
      restart(automatic ? 5200 : 9000);
    }
    if (Math.abs(distance) < .001 || motion.matches) return finish();
    // A Hermite curve matches the finger's release speed and settles at rest.
    const slope = Math.max(0, Math.min(2.6, velocity * duration / 1000 / distance));
    function frame(now) {
      const t = Math.max(0, (now - started) / duration);
      if (t >= 1) return finish();
      const ease = t*t*(3 - 2*t) + slope*t*(1-t)*(1-t);
      draw(from + distance * ease);
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
  }
  controls.querySelector('.previous').addEventListener('click', () => move(Math.round(position) - 1));
  controls.querySelector('.next').addEventListener('click', () => move(Math.round(position) + 1));
  stage.addEventListener('keydown', event => {
    if (!orbit.enabled || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    move(Math.round(position) + (event.key === 'ArrowRight' ? 1 : -1));
  });
  stage.addEventListener('pointerenter', e => {
    if (orbit.enabled && e.pointerType === 'mouse') clearTimeout(autoTimer);
  });
  stage.addEventListener('pointerleave', e => {
    if (e.pointerType === 'mouse') restart();
  });
  stage.addEventListener('focusin', e => {
    if (e.target.matches(':focus-visible')) {
      focused = true;
      clearTimeout(autoTimer);
    }
  });
  stage.addEventListener('focusout', e => {
    if (!stage.contains(e.relatedTarget)) { focused = false; restart(9000); }
  });
  stage.addEventListener('dragstart', e => { if (orbit.enabled) e.preventDefault(); });
  stage.addEventListener('pointerdown', e => {
    if (!orbit.enabled || !e.isPrimary || e.button !== 0 || drag) return;
    suppressClick = false;
    if (controls.contains(e.target)) { restart(9000); return; }
    stop();
    drag = {
      id: e.pointerId, x: e.clientX, y: e.clientY, start: position,
      width: Math.min(stage.clientWidth * .78, 440), time: e.timeStamp, velocity: 0,
    };
  });
  stage.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const dx = drag.x - e.clientX, dy = Math.abs(e.clientY - drag.y);
    if (!drag.horizontal) {
      if (Math.max(Math.abs(dx), dy) < 6) return;
      if (dy > Math.abs(dx)) { release(e); return; }
      stage.setPointerCapture(e.pointerId);
      drag.horizontal = suppressClick = true;
    }
    const next = drag.start + dx / drag.width;
    const dt = Math.max(8, e.timeStamp - drag.time);
    drag.velocity = (next - position) * 1000 / dt;
    drag.time = e.timeStamp;
    draw(next);
  });
  function release(e) {
    if (drag?.id !== e.pointerId) return;
    // Touch starts with implicit capture on the link. Transferring that
    // capture to the stage also fires a bubbling loss on the old target.
    if (e.type === 'lostpointercapture' && e.target !== stage) return;
    const velocity = e.type === 'pointerup' && e.timeStamp - drag.time < 90 ? drag.velocity : 0;
    const moved = drag.horizontal;
    drag = null;
    if (moved || position !== Math.round(position)) move(destination(position, velocity), false, velocity);
    else restart(9000);
  }
  for (const name of ['pointerup','pointercancel','lostpointercapture']) stage.addEventListener(name, release);
  stage.addEventListener('click', e => {
    if (!orbit.enabled || controls.contains(e.target)) return;
    if (suppressClick && e.detail) {
      e.preventDefault();
      suppressClick = false;
    } else if (e.target.closest('.project')) {
      history.replaceState({ ...history.state, portfolioSlide: selected }, '');
    }
  }, true);

  function layout() {
    stop();
    drag = null;
    focused = false;
    orbit.enabled = compact.matches;
    stage.classList.toggle('orbit', orbit.enabled);
    controls.hidden = !orbit.enabled;
    selected = -1;
    if (orbit.enabled) {
      stage.setAttribute('aria-roledescription', 'carousel');
      target = wrap(Math.round(position));
      draw(target);
      restart();
    } else {
      stage.removeAttribute('aria-roledescription');
      for (const card of cards) {
        card.inert = false;
        card.classList.remove('current');
        for (const property of ['visibility','--pose','--label','--offset']) card.style.removeProperty(property);
      }
      orbit.changed?.();
    }
    stage.dispatchEvent(new Event('orbitlayout'));
  }
  motion.addEventListener('change', () => {
    if (orbit.enabled && motion.matches && raf) move(Math.round(position));
    restart();
  });
  document.addEventListener('introend', () => restart(5700));
  document.addEventListener('visibilitychange', () => restart());
  window.addEventListener('pageshow', () => restart());
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      restart();
    }, { threshold: .35 }).observe(stage);
  }
  compact.addEventListener('change', layout);
  layout();
  return orbit;
}

const stage = typeof document !== 'undefined' && document.querySelector('.projects');
export const orbit = stage && createOrbit(stage);
