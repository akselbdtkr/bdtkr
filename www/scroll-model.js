// Scroll model: how vertical scrolling turns into horizontal movement inside each section,
// and when fast scrolling jumps to the next section.
// Shared by the portfolio and the illustration. Change the numbers in PROFILE and both follow.
//
// Inside a section the frame (the horizontal track) moves at a speed v relative to the scroll:
// v = 1 means it moves sideways exactly as far as you scroll down.
//
// The speed curve has three parts:
//   ramp in:  the first rampIn screen heights of scrolling, speeding up from vEdge to vMid
//   middle:   vMid (normally 1 = one to one with the scroll) for as long as the content needs
//   ramp out: the last rampOut screen heights, slowing down from vMid to vEdge
// The ramps are S-curves (smooth = 1); smooth = 0 makes them straight.
// The ramps are measured in screen heights, so they feel the same in short and long sections.
// A section too short for both ramps gets shorter ramps and no middle part.
//
// Length of a section = ramp in + middle + ramp out, where the middle is whatever is needed for
// the frame to cover the rest of its travel at vMid. Slow ramps therefore make sections longer.

export const PROFILE = {
  vEdge: 0,          // speed at the very start and end of a section (0 = standing still)
  vMid: 1,           // speed in the middle (1 = one to one with the scroll)
  rampIn: 0.6,       // speeding up takes this many screen heights of scrolling
  rampOut: 0.6,      // slowing down takes this many screen heights of scrolling
  smooth: 1,         // 1 = S-shaped ramps, 0 = straight ramps
  jumpDown: 3.4,     // scrolling down faster than this (px per ms) starts a jump to the next section
  jumpUp: 3.4,       // scrolling up faster than this starts a jump back
  holdMs: 1000,      // a fast gesture that is over within this many ms jumps; a longer one is ordinary scrolling
  jumpMs: 720,       // duration of a jump, ms
};

const clamp01 = u => (u < 0 ? 0 : u > 1 ? 1 : u);
// ramp shape f(t) for t in 0..1, and its integral F(t)
const f = (t, s) => (1 - s) * t + s * t * t * (3 - 2 * t);
const F = (t, s) => (1 - s) * t * t / 2 + s * (t * t * t - t * t * t * t / 2);

/**
 * The scroll shape of one section.
 * travel: how far the frame must move sideways; screen: one screen height. Same unit for both.
 * Returns { length, ri, ro, speedAt(u), progressAt(u), uAtProgress(e) } with u and e from 0 to 1.
 */
export function section(travel, screen, p = PROFILE) {
  const avg = (p.vEdge + p.vMid) / 2;
  let Ri = Math.max(0, p.rampIn) * screen, Ro = Math.max(0, p.rampOut) * screen, M = 0;
  const rampTravel = (Ri + Ro) * avg;
  if (travel <= 0) { Ri = Ro = 0; }
  else if (rampTravel >= travel && rampTravel > 0) { const k = travel / rampTravel; Ri *= k; Ro *= k; }
  else M = (travel - rampTravel) / p.vMid;
  const length = Ri + M + Ro;
  const ri = length ? Ri / length : 0, ro = length ? Ro / length : 0;
  const d = p.vMid - p.vEdge, s = p.smooth;
  const mean = length ? travel / length : 0;

  const speedAt = u => {
    u = clamp01(u);
    if (ri > 0 && u < ri) return p.vEdge + d * f(u / ri, s);
    if (ro > 0 && u > 1 - ro) return p.vEdge + d * f((1 - u) / ro, s);
    return p.vMid;
  };
  const seg = (len, t) => len * (p.vEdge * t + d * F(t, s));   // distance over part t of a ramp (in units of length)
  const progressAt = u => {
    u = clamp01(u);
    if (!mean) return u;
    let G;
    if (ri > 0 && u < ri) G = seg(ri, u / ri);
    else if (ro > 0 && u > 1 - ro) G = mean - seg(ro, (1 - u) / ro);
    else G = seg(ri, 1) + p.vMid * (u - ri);
    return Math.min(1, G / mean);
  };
  const uAtProgress = e => {
    e = clamp01(e);
    let lo = 0, hi = 1;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (progressAt(mid) < e) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
  return { length, ri, ro, mean, speedAt, progressAt, uAtProgress };
}

/** Scroll length a section needs (same unit as travel and screen). */
export const sectionLength = (travel, screen, p = PROFILE) => section(travel, screen, p).length;
