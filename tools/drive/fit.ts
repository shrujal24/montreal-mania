// measures the bodies from the inside and writes src/drive/cabins/works-fit.ts
const R = Bun.fileURLToPath(new URL('../../', import.meta.url)).replace(/.$/, ''); const { buildVehicle } = await import(R + '/src/models/vehicles/index.ts'); const { CABINS } = await import(R + '/src/models/vehicles/kit/cabins.ts');
const kinds = ['pickup','police','van','ambulance','boxtruck','fireengine','bus'], lines: string[] = [];
for (const k of kinds) { const g = buildVehicle(k).lods[0], c = CABINS[k], [hx, hy, hz, rear] = c.hip, [W,, sill, H] = c.shell, zs = c.screen[0], dy = c.screen[2], zt = c.tail[0], floor = c.hall?.[2] ?? Math.max(.12, hy - .34), ez = hz + .02;
  const T: number[][][] = []; for (let t = 0; t < g.idx.length; t += 3) T.push([0,1,2].map(i => [0,1,2].map(j => g.pos[g.idx[t+i]*3+j])));
  const N = T.map(([p,q,r]) => { const x=[0,1,2].map(j=>q[j]-p[j]),y=[0,1,2].map(j=>r[j]-p[j]),n=[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]],l=Math.hypot(...n)||1; return n.map(v=>v/l); });
  const ray = (o: number[], a: number, s: number): number | null => { const b = (a+1)%3, e = (a+2)%3; let best = 1e9; for (let t = 0; t < T.length; t++) { const [p,q,r] = T[t], n = N[t]; if (a === 0 ? Math.abs(n[0]) < .75 : a === 1 ? n[1] < .8 : false) continue; const d = (q[b]-p[b])*(r[e]-p[e])-(q[e]-p[e])*(r[b]-p[b]); if (d * s <= 1e-9) continue; const u = ((o[b]-p[b])*(r[e]-p[e])-(o[e]-p[e])*(r[b]-p[b]))/d, v = ((q[b]-p[b])*(o[e]-p[e])-(q[e]-p[e])*(o[b]-p[b]))/d; if (u < 0 || v < 0 || u+v > 1) continue; const h = (p[a]+(q[a]-p[a])*u+(r[a]-p[a])*v - o[a])*s; if (h > (a === 0 ? W * .62 : a === 1 ? 0.1 : 0.2) && h < best) best = h; } return best > 1e8 ? null : o[a] + s*best; };
  const mix = (a: number, b: number, t: number) => a+(b-a)*t, ys = [floor+.03, mix(floor,dy,.5), dy-.06, dy+.04, mix(dy,H,.25), mix(dy,H,.45), mix(dy,H,.62), mix(dy,H,.78), mix(dy,H,.9), H-.02, H+.06], xs = [0,.35,.6,.75,.86,.94,.985], z0 = zs-.45, z1 = k === 'ambulance' ? zt-.1 : zt+.02, zg = [-.12,.06,.2,.35,.55,.85].map(t => zs+t).concat([mix(zs+.85,z1,.35), z1]);
  /** the first face of the body that somebody in front of the vehicle sees there */
  const outer = (x: number, y: number): number | null => { let best = 1e9; for (const [p,q,r] of T) { const d = (q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]); if (d >= -1e-9) continue; const u = ((x-p[0])*(r[1]-p[1])-(y-p[1])*(r[0]-p[0]))/d, v = ((q[0]-p[0])*(y-p[1])-(q[1]-p[1])*(x-p[0]))/d; if (u < 0 || v < 0 || u+v > 1) continue; best = Math.min(best, p[2]+(q[2]-p[2])*u+(r[2]-p[2])*v); } return best > ez + .1 ? null : best; };
  /** the first face that somebody above sees there */
  const above = (x: number, z: number): number | null => { let best = -1e9; for (const [p,q,r] of T) { const d = (q[2]-p[2])*(r[0]-p[0])-(q[0]-p[0])*(r[2]-p[2]); if (d <= 1e-9) continue; const u = ((z-p[2])*(r[0]-p[0])-(x-p[0])*(r[2]-p[2]))/d, v = ((q[2]-p[2])*(x-p[0])-(q[0]-p[0])*(z-p[2]))/d; if (u < 0 || v < 0 || u+v > 1) continue; best = Math.max(best, p[1]+(q[1]-p[1])*u+(r[1]-p[1])*v); } return best < 0 ? null : best - .012; };
  const fill = (m: (number|null)[][], d: number): number[][] => { for (const r of m) { for (let i = 1; i < r.length; i++) if (r[i] === null && r[i-1] !== null) r[i] = r[i-1]; for (let i = r.length-2; i >= 0; i--) if (r[i] === null && r[i+1] !== null) r[i] = r[i+1]; } for (let j = 1; j < m.length; j++) if (m[j][0] === null) m[j] = [...m[j-1]]; for (let j = m.length-2; j >= 0; j--) if (m[j][0] === null) m[j] = [...m[j+1]]; return m.map(r => r.map(v => v ?? d)); };
  const both = (f: (s: number) => number | null, inner: (a: number, b: number) => number): number | null => { const a = f(1), b = f(-1); return a === null ? b : b === null ? a : inner(a, b); };
  const wide = ys.map(y => both(s => { const v = ray([s*.01,y,ez+.12],0,s); return v === null ? null : Math.abs(v); }, Math.min)); for (let j = 1; j < wide.length; j++) wide[j] ??= wide[j-1]; const W0 = wide as number[];
  const front = fill(ys.map((y, j) => xs.map(x => both(s => ray([s*x*W0[j]+.001,y,ez],2,-1)  , Math.max))), zs); for (let j = 0; j < 3; j++) for (let i = 0; i < 7; i++) front[j][i] = front[3][i] - .03; /* (below the glass lies a bonnet, or the nose) */ for (let j = 3; j < ys.length; j++) for (let i = 0; i < 7; i++) { const o = both(q => outer(q*xs[i]*W0[j]+.001, ys[j]), Math.max); if (o !== null) front[j][i] = Math.max(front[j][i], o + .012); } const back = rear && !c.hall ? fill(ys.map((y, j) => xs.map(x => both(s => ray([s*x*W0[j]+.001,y,ez],2,1), Math.min))), zt) : null, side = fill(ys.map(y => zg.map(z => both(s => { const v = ray([s*.01,y,z],0,s); return v === null ? null : Math.abs(v); }, Math.min))), W), top = fill(xs.map(x => zg.map(z => { const w = x*Math.min(...W0.slice(-3)); return both(s => ray([s*w+.001,H-.45,z],1,1), Math.min) ?? (z < zs + 1 ? both(s => above(s*w+.001, z), Math.min) : null); })), H);
  const n = (r: number[]) => '[' + r.map(v => Math.round(v*1000)).join(', ') + ']', m = (t: number[][]) => '[' + t.map(n).join(', ') + ']'; lines.push(`  ${k}: { y: ${n(ys)}, wide: ${n(W0)}, z: ${n(zg)}, front: ${m(front)}, ${back ? `back: ${m(back)}, ` : ''}side: ${m(side)}, top: ${m(top)} },`); console.log(k, '\n front', front.map(n).join('\n       '), '\n side ', side.map(n).join('\n       '), '\n top  ', top.map(n).join('\n       ')); }
await Bun.write(R + '/src/drive/cabins/works-fit.ts', `/**
 * How much room there is inside the bodies of the working vehicles. Windscreens are bent, noses get narrower and roofs are curved, while a cabin is made of straight rows: \`tuck\` brings every corner that would
 * stand out of the body back to its skin. Measured once on the bodies themselves, from the middle outwards, in millimetres.
 */
import type { Geo } from '../../core/geo.ts';

type Grid = readonly (readonly number[])[];
/** Heights and places along the vehicle at which was measured, and how wide it is at the driver; how far one gets to the front and to the back (rows: height, columns: shares of that width), to the side (rows: height, columns: z) and upwards (rows: shares of the width, columns: z). */
interface Fit { y: readonly number[]; wide: readonly number[]; z: readonly number[]; front: Grid; back?: Grid; side: Grid; top: Grid }
const FIT = {
${lines.join('\n')}
} as const satisfies Record<string, Fit>;

/** Shares of the half width. */ const SHARES = [0, 350, 600, 750, 860, 940, 985] as const;
/** Where v lies between the marks: index and share. */
const place = (a: readonly number[], v: number): [number, number] => { let i = 0; while (i < a.length - 2 && v > a[i + 1]!) i++; return [i, Math.max(0, Math.min(1, (v - a[i]!) / (a[i + 1]! - a[i]!)))]; };
const read = (g: Grid, [i, s]: [number, number], [j, t]: [number, number]): number => { const a = g[i]!, b = g[i + 1]!; return ((a[j]! * (1 - t) + a[j + 1]! * t) * (1 - s) + (b[j]! * (1 - t) + b[j + 1]! * t) * s) / 1000; };
/** Room to the front at a height and a distance from the middle, to the side at a height and a place along the vehicle, upwards at a distance from the middle and a place. */
export interface Skin { front(y: number, x: number): number; side(y: number, z: number): number; top(x: number, z: number): number }
export function skinOf(kind: keyof typeof FIT): Skin {
  const f: Fit = FIT[kind]; return { front: (y, x) => { const r = place(f.y, y * 1000), wide = f.wide[r[0]]! * (1 - r[1]) + f.wide[r[0] + 1]! * r[1]; return read(f.front, r, place(SHARES, (Math.abs(x) * 1e6) / wide)); }, side: (y, z) => read(f.side, place(f.y, y * 1000), place(f.z, z * 1000)), top: (x, z) => read(f.top, place(SHARES, (Math.abs(x) * 1e6) / f.wide[f.wide.length - 2]!), place(f.z, z * 1000)) };
}
export const measured = (kind: string): kind is keyof typeof FIT => kind in FIT;
/** Keeps a cabin \`skin\` metres inside of its body. */
export function tuck(g: Geo, kind: keyof typeof FIT, skin = 0.012): Geo {
  const f: Fit = FIT[kind], p = g.pos; for (let i = 0; i < p.length; i += 3) {
    const y = place(f.y, p[i + 1]! * 1000), wide = f.wide[y[0]]! * (1 - y[1]) + f.wide[y[0] + 1]! * y[1], side = (): void => { const w = read(f.side, y, place(f.z, p[i + 2]! * 1000)) - skin; p[i] = Math.max(-w, Math.min(w, p[i]!)); }; side();
    const x = place(SHARES, (Math.abs(p[i]!) * 1e6) / wide); p[i + 2] = Math.max(p[i + 2]!, read(f.front, y, x) + skin); if (f.back) p[i + 2] = Math.min(p[i + 2]!, read(f.back, y, x) - skin); side(); p[i + 1] = Math.min(p[i + 1]!, read(f.top, x, place(f.z, p[i + 2]! * 1000)) - skin);
  } return g;
}
`);
