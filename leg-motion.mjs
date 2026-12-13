// XY in the Fusion assembly plane, in mm. +X points down, +Y points forward.
// The measured EF assembly is at hip 41.3°, knee 70°. Roll stays at zero.
const rad = Math.PI / 180;
const O = [0, 0], A = [50, 55];
const add = ([x, y], [u, v]) => [x + u, y + v];
const sub = ([x, y], [u, v]) => [x - u, y - v];
const angle = ([x, y]) => Math.atan2(y, x);
const polar = (length, a) => [length * Math.cos(a), length * Math.sin(a)];
const rotate = (p, a) => polar(Math.hypot(...p), angle(p) + a);
const D0 = polar(130, -48.7 * rad);
const F0 = add(D0, polar(37, -158.7 * rad));
const E0 = [-41.33950, -19.93007], C0 = [-19.15613, 41.70377], B0 = [34.93394, 87.69577];

// Both links use the clockwise intersection of the two pivot circles.
function intersection(from, to, r, s) {
  const v = sub(to, from), d = Math.hypot(...v);
  const a = Math.acos((d*d + r*r - s*s) / (2*d*r));
  return add(from, polar(r, angle(v) - a));
}

export function legPose(phase, travel = 60) {
  // Both the reference step (60 mm) and the looping demo (70 mm) start
  // at -48 mm. The sinusoidal velocity joins at both ground contacts.
  const t = phase - Math.floor(phase);
  const swing = t < .42;
  const u = swing ? t / .42 : (t - .42) / .58;
  const stride = Math.cos(Math.PI * u);
  const foot = [194 - (swing ? 16 * (1 - stride*stride) : 0),
    -48 + travel / 2 * (1 + (swing ? -stride : stride))];
  const knee = Math.acos((foot[0]**2 + foot[1]**2 - 130**2 - 108**2) / (2 * 130 * 108));
  const thigh = angle(foot) - Math.atan2(108 * Math.sin(knee), 130 + 108 * Math.cos(knee));
  const shin = thigh + knee;
  const D = polar(130, thigh), F = add(D, polar(-37, shin));
  const E = intersection(O, F, Math.hypot(...E0), 130);
  const rocker = angle(sub(O, E)) - angle(sub(O, E0));
  const C = rotate(C0, rocker), B = intersection(A, C, 36, 71);
  // Rigid rotations around the exported pivots. Both rods retain their
  // full length, including their rod ends, nuts and threaded sections.
  const transforms = {
    10: [O, O, thigh - angle(D0)],
    20: [O, O, rocker],
    30: [D0, D, shin - 21.3 * rad],
    40: [A, A, angle(sub(B, A)) - angle(sub(B0, A))],
    41: [C0, C, angle(sub(B, C)) - angle(sub(B0, C0))],
    42: [E0, E, angle(sub(F, E)) - angle(sub(F0, E0))],
  };
  // CAD angles relative to the horizontal. The second servo turns AB,
  // while knee is the resulting joint flexion after both tie rods.
  const horn = angle(sub(B, A)) / rad - 90;
  return { hip: thigh / rad + 90, horn, knee: knee / rad, foot, transforms, A, B, C, D, E, F };
}
