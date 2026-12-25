/** A slow camera flight through the best views, for leaning back. */
import type * as pc from 'playcanvas';
import { DOWNTOWN, SHEET } from '../shared/sheets.ts';

type K = [x: number, y: number, z: number, lookX: number, lookY: number, lookZ: number];
interface Shot { s: number; k: K[] }
const SHOTS: Shot[] = DOWNTOWN ? [
  { s: 15, k: [[-640, 70, 1650, -300, 110, 200], [-330, 58, 1500, -250, 120, 100], [40, 48, 1360, -150, 130, 0]] }, // skyline over the harbour
  { s: 12, k: [[367, 2.2, -949, 318, 15, -1000], [348, 3, -940, 306, 19, -1008], [326, 5.4, -932, 300, 26, -1020]] }, // Yonge and Dundas
  { s: 14, k: [[-150, 2.4, 147, -40, 12, 168], [-128, 4, 147, -20, 13, 168], [-100, 10, 146, 5, 14, 168]] }, // Front Street between Union Station and the old railway hotel
  { s: 14, k: [[110.4, 7, -66, 107, 44, -570], [110, 9.5, -128, 107, 46, -570], [110, 24, -206, 106, 52, -575]] }, // up Bay Street, above the traffic, to the clock tower
  { s: 13, k: [[-222.5, 2.1, -538.5, -214, 6, -598], [-221.9, 5.9, -547.6, -214, 8, -598], [-220, 7.5, -558, -213, 9.5, -598]] }, // over the narrow gate of Osgoode Hall
  { s: 14, k: [[-420, 210, 520, -612, 330, 327], [-470, 330, 330, -612, 340, 327], [-590, 420, 190, -612, 350, 327]] }, // around the CN Tower
  { s: 14, k: [[-508, 3, 512, -580, 5, 525], [-512, 9, 500, -580, 4, 528], [-520, 24, 484, -582, 2, 530]] }, // turntable of the Roundhouse
  { s: 12, k: [[-15, 2.2, -583, -23, 26, -760], [-15, 3.6, -601, -23, 34, -760], [-17, 9, -640, -23, 42, -760]] }, // City Hall
  { s: 13, k: [[-775, 2.2, -1029, -700, 9, -1006], [-757, 3, -1029, -695, 10, -1005], [-735, 4.5, -1029, -690, 11, -1005]] }, // Art Gallery of Ontario
  { s: 13, k: [[-1137, 9, -890, -1140, 8, -985], [-1137.5, 11, -917, -1140, 8, -1000], [-1138, 14, -945, -1140, 8, -1010]] }, // Chinatown, up Spadina Avenue
  { s: 12, k: [[-418, 1.9, 940.5, -330, 3, 1010], [-384, 1.9, 945, -290, 3, 1020], [-344, 2, 950.5, -230, 4, 1050]] }, // boardwalk
  { s: 13, k: [[-496, 2, -149.5, -497, 7.5, -170], [-497, 2.5, -153.5, -498, 8, -170], [-498, 3.2, -157, -500, 8.5, -170]] }, // theatres of King Street West
  { s: 14, k: [[-311, 24, -470, -312, 18, -545], [-311, 27, -492, -313, 26, -600], [-311, 32, -522, -316, 42, -660]] }, // University Avenue: war memorial and weather beacon
  { s: 12, k: [[614, 4.8, 11.5, 556, 9, 8], [607, 7.5, 9.5, 554, 12, 8], [599, 15, 9, 552, 17, 8]] }, // Flatiron, from beyond the trees of the island
  { s: 13, k: [[731, 3, -7, 778, 9, 8], [738, 7, -14, 778, 10, 8], [748, 14, -22, 778, 11, 8]] }, // St. Lawrence Market
  { s: 12, k: [[330, 2.4, 124, 292, 9, 98], [324, 4, 121, 290, 10, 97], [316, 8, 118, 288, 11, 96]] }, // the old bank with the hockey trophies
  { s: 13, k: [[926, 2.6, 735, 700, 60, 400], [912, 8, 730, 650, 70, 380], [890, 18, 722, 600, 80, 360]] }, // Sugar Beach
  { s: 15, k: [[900, 330, 700, 150, 120, -200], [600, 300, 900, 0, 120, -200], [200, 280, 1050, -150, 120, -250]] }, // from the air
] : SHEET.id === 'montreal' ? [
  { s: 13, k: [[1500, 85, 1500, 300, 70, 100], [1250, 70, 1420, 250, 75, 50], [980, 62, 1350, 200, 80, 0]] }, // the skyline over the river and the Old Port
  { s: 11, k: [[770, 2.2, 548, 800, 26, 640], [780, 5, 556, 803, 28, 640], [792, 12, 568, 805, 32, 640]] }, // Notre-Dame, over Place d'Armes
  { s: 12, k: [[1240, 24, 850, 1262, 14, 600], [1246, 20, 800, 1268, 14, 580], [1252, 17, 750, 1280, 15, 560]] }, // up Place Jacques-Cartier to the city hall
  { s: 12, k: [[1380, 9, 830, 1497, 26, 923], [1400, 20, 815, 1497, 28, 923], [1425, 34, 805, 1497, 30, 923]] }, // the wheel in the Old Port
  { s: 12, k: [[-330, 5, -147, -100, 14, -152], [-300, 6, -147, -70, 14, -152], [-262, 8, -148, -30, 15, -153]] }, // Rue Sainte-Catherine, above the traffic
  { s: 13, k: [[-566, 9, -1330, -300, -30, -200], [-556, 14, -1290, -290, -30, -200], [-546, 22, -1240, -280, -30, -200]] }, // from the lookout over downtown
  { s: 12, k: [[-49, 6.5, -492, -40, 12, -772], [-45, 9, -550, -36, 14, -772], [-41, 14, -620, -36, 14, -772]] }, // through the gates of McGill
  { s: 13, k: [[-420, 120, 420, 0, 90, -60], [-250, 150, 330, 20, 95, -80], [-60, 170, 300, 40, 95, -100]] }, // between the towers
  { s: 11, k: [[-236, 5, 40, -201, 18, 140], [-235, 7, 50, -201, 18, 140], [-233, 10, 60, -201, 20, 140]] }, // Marie-Reine-du-Monde
  { s: 12, k: [[1530, 58, 905, 1430, 20, 700], [1490, 48, 860, 1420, 20, 700], [1440, 38, 815, 1410, 20, 700]] }, // Marché Bonsecours from the harbour
  { s: 13, k: [[-60, 60, -1560, -139, 22, -1671], [-90, 70, -1590, -139, 24, -1671], [-150, 74, -1600, -139, 24, -1671]] }, // round the cross
] : [{ s: 22, k: [[0, 130, 760, 0, 40, 0], [240, 95, 430, 0, 40, -120], [320, 60, 90, 0, 40, -260]] }];
const cr = (a: number, b: number, c: number, d: number, t: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

export class Tour {
  private i = 0; private t = 0;
  x = 0; y = 0; z = 0; yaw = 0; pitch = 0;
  start(): void { this.t = 0; } get count(): number { return SHOTS.length; } /** Seconds of a flight. */ lasts(i: number): number { return SHOTS[i]!.s; }
  /** Returns true when a new shot begins, so that temporal history can be dropped. */
  update(dt: number): boolean {
    let cut = false; this.t += dt; if (this.t >= SHOTS[this.i]!.s) { this.t = 0; this.i = (this.i + 1) % SHOTS.length; cut = true; }
    const S = SHOTS[this.i]!, n = S.k.length - 1, u = this.t / S.s, e = u * u * (3 - 2 * u) * 0.35 + u * 0.65, p = e * n, a = Math.min(n - 1, Math.floor(p)), f = p - a, q = (o: number) => cr(S.k[Math.max(0, a - 1)]![o]!, S.k[a]![o]!, S.k[a + 1]![o]!, S.k[Math.min(n, a + 2)]![o]!, f);
    this.x = q(0); this.y = q(1); this.z = q(2); const dx = q(3) - this.x, dy = q(4) - this.y, dz = q(5) - this.z; this.yaw = Math.atan2(-dx, -dz); this.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    return cut;
  }
  apply(cam: pc.Entity): void { cam.setPosition(this.x, this.y, this.z); cam.setEulerAngles((this.pitch * 180) / Math.PI, (this.yaw * 180) / Math.PI, 0); }
}
