import { legPose } from './leg-motion.mjs?v=12';

// The test leg's continuous demo travels 70 mm in 1.8 s per step.
// Keep the two controls on that path, including during manual inspection.
const period = 1.8;
const poseAt = phase => legPose(phase, 70);
const wrap = n => n - Math.floor(n);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export function createWalk() {
  // A servo crosses most angles twice. Split each trace at its own turning
  // points so dragging never jumps from swing to stance or vice versa.
  const count = 512;
  const samples = Array.from({ length: count }, (_, i) => poseAt(i / count));
  const trace = key => {
    const values = samples.map(p => p[key]);
    const min = Math.min(...values), max = Math.max(...values);
    const low = values.indexOf(min), high = values.indexOf(max);
    const rise = (high - low + count) % count;
    return {
      min, max,
      seek(angle, start) {
        const ascending = wrap(start - low / count) < rise / count;
        let left = ascending ? low : high;
        let right = left + (ascending ? rise : count - rise);
        const value = i => values[i % count];
        while (right - left > 1) {
          const mid = (left + right) >> 1;
          if ((value(mid) < angle) === ascending) left = mid;
          else right = mid;
        }
        const u = clamp((angle - value(left)) / (value(right) - value(left)), 0, 1);
        return wrap((left + u) / count);
      },
    };
  };
  return { hip: trace('hip'), horn: trace('horn') };
}

export function legControls(panel, motion, wake) {
  const traces = createWalk();
  const sliders = [...panel.querySelectorAll('input')].map(input => {
    const key = input.dataset.axis;
    const { min, max } = traces[key];
    input.min = min.toFixed(1);
    input.max = max.toFixed(1);
    return { input, key, min, max, output: input.parentElement.querySelector('output') };
  });
  const enable = panel.querySelector('button');
  let phase = 0, start, active, pointer, timer;
  let autoplay = !motion.matches;

  function hold(input) {
    clearTimeout(timer);
    if (active !== input) start = phase;
    active = input;
  }
  function release() {
    if (!active) return;
    clearTimeout(timer);
    active = pointer = null;
    wake();
  }
  for (const { input, key } of sliders) {
    input.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      hold(input);
      pointer = e.pointerId;
    });
    input.addEventListener('input', () => {
      hold(input);
      phase = traces[key].seek(input.valueAsNumber, start);
      wake();
      // Keyboard, voice control and assistive inputs need no pointerup.
      if (pointer == null) timer = setTimeout(release, 650);
    });
    // On a switch, the new slider receives pointerdown before the old
    // slider blurs. Only the currently held slider may resume the walk.
    input.addEventListener('blur', () => { if (active === input) release(); });
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    window.addEventListener(type, e => {
      if (e.pointerId === pointer) release();
    }, true);
  }
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', release);
  function setPlayback(on) {
    autoplay = on;
    enable.hidden = !motion.matches;
    enable.textContent = on ? 'Stop loop' : 'Run loop';
    wake();
  }
  enable.addEventListener('click', () => setPlayback(!autoplay));
  motion.addEventListener('change', () => setPlayback(!motion.matches));
  enable.hidden = autoplay;

  return {
    get playing() { return autoplay && !active; },
    update(dt) {
      if (this.playing) phase = wrap(phase + dt / period);
      const pose = poseAt(phase);
      for (const { input, key, output, min, max } of sliders) {
        const angle = pose[key], display = angle.toFixed(1);
        const label = display + '°';
        if (output.value !== label) {
          output.value = label;
          if (input !== active) input.value = display;
          input.setAttribute('aria-valuetext', label);
        }
        input.style.setProperty('--fill', (100 * clamp((angle - min) / (max - min), 0, 1)).toFixed(2) + '%');
      }
      return pose;
    },
  };
}
