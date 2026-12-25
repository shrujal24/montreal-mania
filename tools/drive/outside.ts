/**
 * Looks for parts of the cabins that stick out through the glass. From the driver's eyes a ray runs in every direction; where it leaves the body through a pane, nothing of the cabin may lie behind the pane.
 * bun tools/drive/outside.ts [kinds,|all]: prints for every vehicle how many directions are wrong, and where the worst places are.
 */
import { ALL, Mesh } from './gaps.ts';
const src = Bun.fileURLToPath(new URL('../../src/', import.meta.url)), { buildVehicle } = await import(src + 'models/vehicles/index.ts'), { CABINS } = await import(src + 'models/vehicles/kit/cabins.ts'), { cockpit } = await import(src + 'drive/cabins.ts'), { materialTable } = await import(src + 'core/materials.ts');
const list = !process.argv[2] || process.argv[2] === 'all' ? [...ALL] : process.argv[2].split(','), mats = materialTable(), STEP = 0.35, LEAST = 0.012; let wrong = 0;
for (const kind of list) {
  const g = buildVehicle(kind).lods[0]!, c = CABINS[kind]!, H = c.shell[3], eye = [-c.hip[0], Math.min(c.hip[1] + 0.665, H - 0.07), c.hip[2] + 0.02], clear = (t: number): boolean => !!mats[g.mat[g.idx[t]!]!]!.glass, panes = new Mesh(g, (t: number) => !clear(t)), metal = new Mesh(g, clear), room = new Mesh(cockpit(kind)), at = new Map<string, number>(); let n = 0;
  for (let p = -50; p <= 40; p += STEP) for (let y = -180; y < 180; y += STEP / Math.cos((p * Math.PI) / 180)) {
    const a = (y * Math.PI) / 180, b = (p * Math.PI) / 180, d = [-Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)]; if (panes.cast(eye, d, 0.05, false, 6) < 0) continue; const t = panes.t; if (room.cast(eye, d, 0.02, false, t + LEAST) >= 0) continue; if (room.cast(eye, d, t + LEAST, false, 6) < 0) continue;
    if (metal.cast(eye, d, t - 0.02, false, room.t) >= 0) continue; /* under the hood */ const q = eye.map((e, i) => e + d[i]! * room.t); if (q[1]! < 0.2) continue; n++; const k = q.map((v) => (Math.round(v / 0.1) * 0.1).toFixed(1)).join('/'); at.set(k, (at.get(k) ?? 0) + 1);
  }
  if (n) wrong++; console.log(kind.padEnd(11), n ? `${n} directions: ${[...at].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ×${v}`).join(', ')}` : 'nothing outside');
}
console.log(wrong ? `=== WRONG: ${wrong} vehicles` : '=== nothing wrong');
