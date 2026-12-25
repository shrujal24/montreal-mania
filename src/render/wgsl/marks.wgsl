//VERTEX
#include "frame"
struct Mark { p: vec2f, d: vec2f, len: f32, half_: f32, y: f32, kind: u32, on: f32, off_: f32, phase: f32, seed: f32 }
var<storage, read> marks: array<Mark>;
attribute aPos: vec2f;
uniform markFirst: f32; // the first of the square of the city that is drawn
varying vW: vec3f;
varying vL: vec2f;
varying @interpolate(flat, either) vI: u32;
@vertex
fn vertexMain(input: VertexInput) -> VertexOutput {
  var o: VertexOutput; let own = pcInstanceIndex + u32(uniform.markFirst); let m = marks[own]; let mid = m.p + m.d * m.len * 0.5; let dist = length(vec3f(mid.x, m.y, mid.y) - frame.camPos.xyz);
  let e = clamp(dist * frame.camFwd.w * frame.res.w * 3.0, 0.0, 0.35); let n = vec2f(-m.d.y, m.d.x);
  let l = vec2f(mix(-e, m.len + e, input.aPos.x), (input.aPos.y * 2.0 - 1.0) * (m.half_ + e)); let q = m.p + m.d * l.x + n * l.y; let w = vec3f(q.x, m.y + f32(bitcast<i32>(m.kind) >> 16u) / 4096.0 * l.x, q.y); // upper half of kind: rise of a ramp
  o.position = frame.viewProj * onLand(w); o.vW = w; o.vL = l; o.vI = own; return o;
}
//FRAGMENT
#include "frame"
#include "common"
#include "texinfo"
#include "facade"
#include "weather"
#include "gbuffer"
#include "road"
struct Mark { p: vec2f, d: vec2f, len: f32, half_: f32, y: f32, kind: u32, on: f32, off_: f32, phase: f32, seed: f32 }
var<storage, read> marks: array<Mark>;
varying vW: vec3f;
varying vL: vec2f;
varying @interpolate(flat, either) vI: u32;
fn box2(p: vec2f, c: vec2f, h: vec2f) -> f32 { let q = abs(p - c) - h; return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0); }
fn tri2(p: vec2f, w: f32, h: f32) -> f32 { let q = vec2f(abs(p.x), p.y); let n = normalize(vec2f(h, w)); return max(dot(q - vec2f(0.0, h), n), -q.y); } // apex up, base at y=0
fn arrow(p0: vec2f, kind: u32) -> f32 { // p0: x across (+right), y along travel, 3.2 m tall
  if (kind == 4u) { return min(box2(p0, vec2f(0.0, 1.0), vec2f(0.07, 1.0)), tri2(p0 - vec2f(0.0, 2.0), 0.30, 1.1)); }
  var p = p0; if (kind == 5u) { p.x = -p.x; }
  let stem = min(box2(p, vec2f(-0.25, 0.95), vec2f(0.07, 0.95)), box2(p, vec2f(0.0, 1.84), vec2f(0.32, 0.07))); return min(stem, tri2(vec2f(-(p.y - 1.84), p.x - 0.28), 0.42, 0.62));
}
/** Things set into the pavement. q = metres from the middle, along and across. Slopes come back in the same two directions. */
fn inlay(kind: u32, l: vec2f, len: f32, half_: f32, seed: f32, p: vec2f, dx: vec2f, dy: vec2f, fp: f32, slope: ptr<function, vec2f>) -> Surf {
  let q = vec2f(l.x - len * 0.5, l.y); let e = min(len * 0.5 - abs(q.x), half_ - abs(q.y)); let near = smoothstep(0.02, 0.006, fp); let h = fract(seed * 7.31);
  if (kind == 10u) { // plate of domes that a white cane finds, at every crossing
    let o = (fract(l / 0.06) - 0.5) * 0.06; let d = length(o); let dome = smoothstep(0.0175, 0.0120, d) * near; let gap = boxcov(fract(l.x / 0.61) * 0.61, 0.0, 0.008, fp, 0.61);
    var c = vec3f(0.128, 0.070, 0.045) * (0.65 + 0.75 * vnoise(p * 7.0)); if (seed > 0.6) { c = vec3f(0.155, 0.156, 0.158) * (0.8 + 0.4 * vnoise(p * 5.0)); } if (seed > 0.86) { c = vec3f(0.52, 0.31, 0.03) * (0.75 + 0.4 * vnoise(p * 5.0)); }
    *slope = o / 0.0175 * dome * (1.0 - smoothstep(0.0105, 0.0085, d)) * 1.1; return Surf(c * mix(1.0, 0.78 + 0.5 * dome, near) * (1.0 - 0.75 * gap), 0.56, vec3f(0.0, 0.0, 1.0), 0.25, vec3f(0.0), CLS_STD, 1.0, mix(1.0, 0.72 + 0.28 * dome, near));
  }
  if (kind == 11u) { // the bed a street tree stands in
    if (seed > 1.0) { // round, filled with broken stone up to the paving: along the harbour
      let r = half_ - length(q); let g = dig(T_ballast, p, 0.05, fp); let t = pbr(T_ballast, g.xy, dx, dy, 0.0); let weed = smoothstep(0.62, 0.78, vnoise(p * 2.7 + seed)) * smoothstep(0.45, 0.6, vnoise(p * 31.0)); let sunk = mix(0.5, 1.0, smoothstep(0.0, 0.05, r));
      return Surf(mix(vec3f(0.31, 0.305, 0.29) * t.tint, vec3f(0.075, 0.115, 0.035), weed * 0.8) * sunk, 0.92, vec3f(t.n * 1.7, 1.0), 0.0, vec3f(0.0), CLS_STD, g.z, t.ao * sunk);
    }
    let rim = 0.075; if (e < rim) { let g = pbr(T_granite, p, dx, dy, 0.8); let s = smoothstep(rim, rim - 0.015, e); *slope = select(vec2f(0.0, sign(q.y)), vec2f(sign(q.x), 0.0), len * 0.5 - abs(q.x) < half_ - abs(q.y)) * -0.6 * smoothstep(rim - 0.02, rim, e) * near; return Surf(select(vec3f(0.30, 0.292, 0.28), vec3f(0.085, 0.082, 0.08), h > 0.5) * g.tint * (0.75 + 0.25 * s), 0.6, vec3f(0.0, 0.0, 1.0), 0.0, vec3f(0.0), CLS_STD, 1.0, 0.7 + 0.3 * s); }
    let sunk = 1.0 - 0.62 * smoothstep(0.16, 0.0, e - rim); let r = length(q);
    if (seed > 0.8) { // iron grate
      let ring = fract(r / 0.052); let bar = smoothstep(0.34, 0.44, abs(ring - 0.5) * 2.0 * 0.5 + 0.22) * step(0.2, r); let ang = atan2(q.y, q.x) / TAU * 16.0; let spoke = f32(abs(fract(ang) - 0.5) * r * 0.39 > r * 0.195 - 0.012); let on = max(1.0 - bar, spoke) * step(0.2, r); let k = mix(0.62, on, near);
      return Surf(mix(vec3f(0.012), vec3f(0.085, 0.074, 0.066) * (0.7 + 0.6 * vnoise(p * 6.0)), k), 0.6, vec3f(0.0, 0.0, 1.0), 0.4 * k, vec3f(0.0), CLS_STD, 1.0, mix(0.35, 1.0, k));
    }
    let g = dig(select(T_soil, T_ballast, seed > 0.58), p, 0.05, fp); let t = pbr(select(T_soil, T_ballast, seed > 0.58), g.xy, dx, dy, 0.0); let mulch = vnoise(p * vec2f(61.0, 23.0)) * vnoise(p * vec2f(19.0, 53.0) + 7.0);
    let c = select(mix(vec3f(0.062, 0.043, 0.030), vec3f(0.135, 0.078, 0.047), smoothstep(0.1, 0.5, mulch)), vec3f(0.135, 0.130, 0.122), seed > 0.58); return Surf(c * t.tint * sunk, 0.93, vec3f(t.n * 1.7, 1.0), 0.0, vec3f(0.0), CLS_STD, g.z, t.ao * sunk);
  }
  if (kind == 12u) { // lids of water, power and telephone
    let gap = boxcov(e, 0.018, 0.030, fp, 100.0); let lid = f32(e > 0.03); let stone = seed < 0.45; let c = abs(fract((q.x + q.y) / 0.045) - 0.5) + abs(fract((q.x - q.y) / 0.045) - 0.5); let pat = smoothstep(0.42, 0.56, c) * near * lid; let hole = smoothstep(0.018, 0.013, length(abs(q) - vec2f(len * 0.5 - 0.09, 0.0))) * near;
    let t = pbr(T_concrete, p + seed * 9.0, dx, dy, 0.0); var s = Surf(vec3f(0.30, 0.292, 0.275) * t.tint * (0.7 + 0.5 * seed), t.rough, vec3f(t.n, 1.0), 0.0, vec3f(0.0), CLS_STD, 1.0, t.ao);
    if (!stone) { s = Surf(vec3f(0.10, 0.088, 0.078) * (0.8 + 0.5 * pat) * (0.7 + 0.6 * vnoise(p * 8.0)), mix(0.66, 0.45, pat), vec3f(0.0, 0.0, 1.0), 0.55, vec3f(0.0), CLS_STD, 1.0, mix(1.0, 0.75 + 0.25 * pat, near)); }
    s.albedo *= (1.0 - 0.85 * gap) * (1.0 - 0.9 * hole); s.ao *= 1.0 - 0.5 * gap; return s;
  }
  let t = pbr(T_concrete, p, dx, dy, 0.0); let c = select(select(select(vec3f(0.62, 0.17, 0.02), vec3f(0.03, 0.16, 0.50), h > 0.4), vec3f(0.60, 0.60, 0.56), h > 0.65), vec3f(0.60, 0.05, 0.22), h > 0.85); // spray paint of the utilities
  return Surf(c * mix(vec3f(1.0), t.tint, 0.7), 0.72, vec3f(t.n, 1.0), 0.0, vec3f(0.0), CLS_STD, 1.0, t.ao);
}
/** An arrow or a dash with letters nobody can read, sprayed by hand: 1 inside. */
fn spray(l: vec2f, len: f32, seed: f32, p: vec2f, fp: f32) -> f32 {
  let y = l.y + (vnoise(vec2f(l.x * 4.0, seed * 90.0)) - 0.5) * 0.05; var d = max(abs(y) - 0.016, abs(l.x - len * 0.5) - len * 0.42);
  if (seed > 0.35) { let u = l.x - len * 0.92; d = min(d, max(abs(abs(y) + u) - 0.02, abs(y) - 0.09)); } // head
  if (seed > 0.6) { let c = vec2f(abs(fract(l.x / 0.13) - 0.5) * 0.13 - 0.03, abs(l.y - 0.11) - 0.035); d = min(d, max(abs(max(c.x, c.y)) - 0.009, 0.25 * len - l.x)); }
  return smoothstep(0.012 + fp, -0.004 - 0.4 * fp, d + (vnoise(p * 90.0) - 0.5) * 0.02) * (0.55 + 0.45 * vnoise(p * 23.0));
}
fn bikeSym(p: vec2f) -> f32 { let a = abs(length(p - vec2f(-0.28, 0.35)) - 0.22) - 0.035; let b = abs(length(p - vec2f(0.28, 0.35)) - 0.22) - 0.035; let f = min(box2(p, vec2f(0.0, 0.62), vec2f(0.2, 0.03)), box2(p, vec2f(0.0, 0.47), vec2f(0.03, 0.17))); let ch = min(abs(abs(p.x) + p.y - 1.55) + abs(p.x) * 0.0 - 0.06, abs(abs(p.x) + p.y - 1.25) - 0.06); return min(min(min(a, b), f), max(ch, max(abs(p.x) - 0.35, 0.9 - p.y))); }
@fragment
fn fragmentMain(input: FragmentInput) -> FragmentOutput {
  let m = marks[input.vI]; let l = input.vL; let w = input.vW; let fx = dpdx(l) * finer(); let fy = dpdy(l) * finer(); let f = max(abs(fx) + abs(fy), vec2f(0.002)); let dx = dpdx(w) * finer(); let dy = dpdy(w) * finer(); let fp = length(abs(dx) + abs(dy)) * 0.7;
  let rnd = noise1(vec2u(input.position.xy), frame.count.x, 13u); let kind = m.kind & 15u;
  var cov = boxcov(l.x, 0.0, m.len, f.x, 1e5) * boxcov(l.y, -m.half_, m.half_, f.y, 1e5);
  if (m.off_ > 0.0) { let P = m.on + m.off_; cov *= boxcov(fract((l.x + m.phase) / P) * P, 0.0, m.on, f.x, P); }
  let aa = max(f.x, f.y);
  if (kind >= 4u && kind <= 6u) { cov = smoothstep(aa * 0.6, -aa * 0.6, arrow(vec2f(l.y, l.x), kind)); }
  if (kind == 7u) { cov = smoothstep(aa * 0.6, -aa * 0.6, bikeSym(vec2f(l.y, l.x))); }
  if (kind == 11u && m.seed > 1.0) { cov = smoothstep(aa * 0.6, -aa * 0.6, length(vec2f(l.x - m.len * 0.5, l.y)) - m.half_); }
  if (kind == 14u) { cov = spray(l, m.len, m.seed, w.xz, fp); }
  var s: Surf; gEye = normalize(frame.camPos.xyz - w);
  if (kind == 15u) { // a car park: oil where engines stood, and newer asphalt where it was cut and filled
    let q = vec2f(l.x - m.len * 0.5, l.y); let a = pbr(T_asphalt, w.xz, dx.xz, dy.xz, 0.0);
    if (m.half_ > 0.8) { let ragged = (vnoise(w.xz * 3.1) - 0.5) * 0.12; let e = min(m.len * 0.5 - abs(q.x), m.half_ - abs(q.y)) + ragged; cov = smoothstep(-0.01 - fp, 0.01 + fp, e) * 0.85; let seam = smoothstep(0.07, 0.03, e) * smoothstep(0.05, 0.01, fp); s = Surf(vec3f(0.028, 0.029, 0.031) * a.tint * (0.8 + 0.5 * a.h) * (1.0 - 0.5 * seam), mix(0.82, 0.45, seam), normalize(vec3f(a.n * 0.9, 1.0)), 0.0, vec3f(0.0), CLS_STD, 1.0, a.ao); }
    else { let r = length(q / vec2f(m.len * 0.5, m.half_)) + (fbm2(w.xz * 4.0 + m.seed * 40.0) - 0.5) * 1.1; cov = smoothstep(1.0, 0.35, r) * (0.55 + 0.35 * m.seed) * (0.6 + 0.6 * vnoise(w.xz * 13.0)); s = Surf(vec3f(0.012, 0.011, 0.010), mix(0.55, 0.3, smoothstep(0.7, 0.2, r)), normalize(vec3f(a.n * 0.6, 1.0)), 0.0, vec3f(0.0), CLS_STD, 1.0, a.ao); }
  }
  else if (kind >= 10u) { var slope = vec2f(0.0); s = inlay(kind, l, m.len, m.half_, m.seed, w.xz, dx.xz, dy.xz, fp, &slope); s.n = vec3f(s.n.xy + lean(m.d * slope.x + vec2f(-m.d.y, m.d.x) * slope.y), 1.0); s = fallen(s, w.xz, vec2f(0.3, 10.0), 0.8 * f32(kind == 11u), fp); }
  else if (kind == 8u || kind == 9u) { // iron covers and kerb drains
    let q = vec2f(l.x - m.len * 0.5, l.y); let rad = length(q);
    if (kind == 8u) { cov = smoothstep(aa * 0.6, -aa * 0.6, rad - m.half_); }
    let t = pbr(T_metal_brushed, w.xz, dx.xz, dy.xz, 0.4); var h = 0.0;
    if (kind == 8u) { let g = abs(fract(q * 9.0) - 0.5); h = smoothstep(0.16, 0.24, max(g.x, g.y)) * step(rad, m.half_ * 0.82) + step(m.half_ * 0.82, rad) * step(rad, m.half_ * 0.94); } else { h = step(0.42, fract(q.y * 14.0)); }
    let rim = smoothstep(m.half_ - 0.035, m.half_ - 0.005, rad) * f32(kind == 8u);
    s = Surf(mix(vec3f(0.10, 0.088, 0.078), vec3f(0.17, 0.155, 0.14), h) * t.tint * (1.0 - 0.7 * rim), mix(0.72, 0.42, h), vec3f(0.0, 0.0, 1.0), 0.7 * h, vec3f(0.0), CLS_STD, 1.0, mix(0.55, 1.0, h));
    if (kind == 9u) { s.albedo *= mix(0.12, 1.0, h); }
  } else {
    var r: RoadAt; let aloft = abs(w.y) > 0.6; if (aloft) { gDeck = deckAt(w.xz, w.y); r = gDeck.r; } else { r = roadAt(w.xz); } var wear = vec2f(0.0); if (r.half_ < 500.0 || !aloft) { wear = wheelWear(r); } let a = pbr(T_asphalt, w.xz, dx.xz, dy.xz, 0.0);
    // Painted street by street: here the lines are from this spring, there ten winters of ploughs and salt have gone over them; a ghost (seed above 1) is a line nobody renewed
    let ghost = f32(m.seed > 1.0); let tint = (m.kind >> 4u) & 3u; var year = max(smoothstep(0.36, 0.68, vnoise(w.xz * 0.0093 + 31.0) * 0.75 + 0.25 * hash1((r.seg & 0xffffu) + 41u, 3u)) * select(1.0, 0.25, tint > 0u), ghost); if (aloft) { year = max(mix(0.06, 0.42 + 0.42 * hash1(r.seg + 41u, 3u), smoothstep(0.3, 0.9, gDeck.old)), ghost); } /* tint: lines of the trail along the harbour, where no cars go. On the expressway they are renewed with the asphalt */ let near = smoothstep(0.022, 0.007, fp); let sd = fract(m.seed);
    // wheels wear it off from the top of the stones downwards, first in their tracks; what lies in the hollows stays longest
    let salted = select(0.0, (0.05 + 0.20 * hash1(r.seg + 43u, 3u)) * smoothstep(0.3, 0.9, gDeck.old), aloft); /* up there every plough of the winter passes, and the paint is thin */ let old = sat(salted + mix(0.02, 0.50, year) + 0.24 * sd * sd + 0.25 * ghost + (fbm2(w.xz * vec2f(0.55, 0.55)) - 0.5) * (0.25 + 0.5 * year) + wear.x * (0.20 + 0.50 * year) * (0.5 + 0.8 * vnoise(w.xz * 0.7))); let grain = a.h * 0.62 + vnoise(w.xz * 57.0) * 0.26 + vnoise(w.xz * 19.0) * 0.12;
    var chip = smoothstep(-0.05, 0.05, grain - mix(1.0, 0.36, old)); let broke = cracksAt(w.xz, r, fp);
    if (near > 0.0 && old > 0.12) { // ploughs drag stones along the street, frost lifts the thick paint off in flakes, and the rims crumble
      let scrape = smoothstep(0.60, 0.74, vnoise(vec2f(r.t * 0.33, r.s * 31.0)) * 0.65 + 0.35 * vnoise(vec2f(r.t * 1.7 + 5.0, r.s * 83.0))) * year; let flake = smoothstep(0.09, 0.03, cells(w.xz * 8.5 + 0.7 * vnoise(w.xz * 3.1))) * smoothstep(0.22, 0.55, old);
      chip = max(chip, max(scrape * 0.8, flake * 0.9) * near); if (kind < 4u) { let rim = min(m.half_ - abs(l.y), select(min(l.x, m.len - l.x), 9.0, kind < 2u)); cov *= mix(1.0, smoothstep(-0.003, 0.004, rim - 0.030 * old * vnoise(w.xz * 23.0)), near); }
    }
    var paint = vec3f(0.74, 0.74, 0.715); var pale = vec3f(0.44, 0.43, 0.405); if (kind == 1u) { paint = vec3f(0.66, 0.38, 0.03); pale = vec3f(0.43, 0.32, 0.13); } if (kind == 3u) { paint = vec3f(0.035, 0.23, 0.10); pale = vec3f(0.115, 0.20, 0.145); } if (tint == 1u) { paint = vec3f(0.083, 0.255, 0.068); pale = vec3f(0.13, 0.23, 0.11); } if (tint == 2u) { paint = vec3f(0.055, 0.165, 0.34); pale = vec3f(0.10, 0.18, 0.30); } paint = mix(paint, pale, smoothstep(0.1, 0.8, old)); // (tint: the lines of the trail along the harbour)
    let far_ = smoothstep(0.03, 0.12, fp); cov *= mix(1.0 - chip, 1.0 - 0.82 * smoothstep(0.1, 1.0, old), far_) * (1.0 - 0.85 * broke.x) * (1.0 - 0.9 * broke.y * step(0.5, sd));
    let tyre = wear.x * (0.35 + 0.65 * vnoise(vec2f(r.t * 0.5, r.s * 9.0))); s = Surf(paint * (0.80 + 0.26 * fbm2(w.xz * 1.9)) * (1.0 - 0.42 * tyre) * mix(1.0, 0.74, old) * mix(vec3f(1.0), a.tint, 0.4), 0.6, normalize(vec3f(a.n * 0.9, 1.0)), 0.0, vec3f(0.0), CLS_STD, 1.0, a.ao);
    let pud = puddleAt(w.xz, r, wear, select(0.1, 0.5, aloft)) * (1.0 - 0.9 * frame.wx1.x); if (pud > 0.0) { let rip = ringsAt(w.xz, frame.camPos.w, frame.wx0.x) * smoothstep(0.03, 0.006, fp) * 0.22; s.albedo *= mix(1.0, 0.6, pud); s.rough = mix(s.rough, 0.02, smoothstep(0.25, 0.7, pud)); s.n = normalize(mix(s.n, vec3f(rip.x, -rip.y, 1.0), smoothstep(0.2, 0.65, pud))); }
    var e = vec2f(10.0); if (aloft) { if (r.half_ < 500.0) { e.x = abs(r.s) - r.half_ - 0.25; } } else { e = edgeAt(w.xz); } cov *= 1.0 - snowAt(K_ROAD, w.xz, r, wear, e, fp).a; // under the snow
    if (aloft) { let J = jointAt(gDeck, w.xz, fp); cov *= 1.0 - max(J.x, J.z); }
  }
  if (kind >= 8u && frame.wx1.x > 0.005) { let r = roadAt(w.xz); let e = edgeAt(w.xz); cov *= 1.0 - snowAt(select(K_WALK, K_ROAD, e.x < 0.0), w.xz, r, wheelWear(r), e, fp).a; }
  gKeep = 0.0; if (rnd >= cov) { discard; }
  s.n = normalize(vec3f(s.n.x, s.n.z, -s.n.y)); s = applyWeather(s, w, s.n, 1.0, fp);
  return writeSurf(s, s.n, velocityOf(w, w));
}
