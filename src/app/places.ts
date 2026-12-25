/** Where am I? Street names, nearby buildings and the list of places worth a visit. */
import type { BuildingsFile, RoadEdge, StreetsFile } from '../shared/city-types.ts';
import { SHEET, SHEETS } from '../shared/sheets.ts';
import type { Place } from '../ui/api.ts';
import { AREAS } from '../ui/areas.ts';
import { MONTREAL } from './places-montreal.ts';

const P = Math.PI;
/** `y` starts in the air, `level` on a floor below the street, or on the ground below a deck, where the search for a free spot would lead out from under it. */
export interface Spot extends Place { pitch?: number; y?: number; level?: number; /** up on the observation level */ deck?: boolean; /** see Stand */ fair?: boolean }
const ALL: Spot[] = [
  { id: 'cityhall', name: 'City Hall', blurb: 'Two curved towers around a saucer, and the pool on Nathan Phillips Square.', x: -15, z: -592.4, yaw: 0.05, pitch: 0.13, pin: [-32, -745] },
  { id: 'union', name: 'Union Station', first: true, blurb: 'The limestone colonnade on Front Street, front door of the city.', x: -93, z: 148.6, yaw: -2.3, pitch: 0.13, pin: [-23, 190] },
  { id: 'dundas', name: 'Yonge and Dundas', first: true, also: ['Yonge-Dundas Square', 'Sankofa Square'], blurb: 'Screens on every wall and four crowds crossing at once.', x: 350, z: -927, yaw: 0.62, pitch: 0.2 },
  { id: 'cntower', name: 'CN Tower', first: true, blurb: 'All 553 metres of it, with the dome of the ballpark at its foot.', x: -740, z: 720, yaw: -0.33, pitch: 0.42, pin: [-612, 327] },
  { id: 'harbour', name: 'Harbourfront', first: true, also: ['Harbourfront Centre', 'Waterfront', 'Boardwalk'], blurb: 'Boardwalk, sails and the islands across the water.', x: -318, z: 948, yaw: 2.35, pitch: 0.01 },
  { id: 'kingbay', name: 'King and Bay', also: ['Financial District'], blurb: 'The bank towers, black steel, gold glass and red granite.', x: 97, z: -147.5, yaw: 0.75, pitch: 0.38 },
  { id: 'flatiron', name: 'Gooderham Building', also: ['Flatiron Building'], blurb: 'The red brick flatiron where Front meets Wellington.', x: 611, z: 8.6, yaw: 1.5, pitch: 0.17, pin: [562, 10] },
  { id: 'queenwest', name: 'Queen and Spadina', blurb: 'Streetcars, record shops and the edge of Chinatown.', x: -1116.5, z: -532.5, yaw: 0.9, pitch: 0.07 },
  { id: 'skyline', name: 'Over the harbour', also: ['Skyline', 'Lake Ontario', 'Toronto Islands'], blurb: 'The whole skyline from the air. You arrive flying.', x: -250, z: 1500, yaw: 0.02, pitch: 0.02, y: 90 },
  // the first nine have the number keys
  { id: 'cndeck', first: true, also: ['Observation deck', 'Elevator'], name: 'CN Tower, observation level', blurb: 'The whole city at your feet, from 346 metres. The elevator takes 58 seconds.', x: -603.15, z: 310.93, yaw: -0.35, pitch: -0.16, deck: true, pin: [-606, 335] },
  { id: 'market', name: 'St. Lawrence Market', blurb: 'Brick market hall of 1904. Farmers have sold here since 1803.', x: 750.3, z: -31.4, yaw: -2.6, pitch: 0.12, pin: [784, 40] },
  { id: 'hockey', name: 'Hockey Hall of Fame', blurb: 'A bank of 1885 that now keeps the Stanley Cup.', x: 318.3, z: 114.7, yaw: 0.85, pitch: 0.17, pin: [290, 90] },
  { id: 'stjames', name: 'St. James Cathedral', blurb: 'A spire of 93 metres beside a quiet park.', x: 652.5, z: -163.1, yaw: -0.04, pitch: 0.5, pin: [654, -205] },
  { id: 'osgoode', name: 'Osgoode Hall', blurb: 'Law courts behind an iron fence whose gates were made to keep cows out.', x: -225.3, z: -545.1, yaw: -0.72, pitch: 0.08, pin: [-196, -613] },
  { id: 'university', name: 'University Avenue', blurb: 'Eight lanes with gardens and monuments down the middle.', x: -308.5, z: -466, yaw: 0.03, pitch: 0.08 },
  { id: 'gardens', name: 'Gardens on University', also: ['University Avenue Gardens'], blurb: 'Flowers in walled planters, all along the middle of the avenue.', x: -313.2, z: -838, yaw: 0.02, pitch: 0.05 },
  { id: 'gallery', name: 'Art Gallery of Ontario', blurb: 'A long sail of glass and Douglas fir by Frank Gehry.', x: -741.7, z: -1029.1, yaw: -2.2, pitch: 0.12, pin: [-690, -965] },
  { id: 'ocad', name: 'Sharp Centre', blurb: 'The art school with a chequered table top on coloured legs.', x: -560.1, z: -867.5, yaw: 1.5, pitch: 0.3, pin: [-596, -870] },
  { id: 'chinatown', name: 'Chinatown', also: ['Spadina and Dundas'], blurb: 'Fruit stands, noodles and signs in two languages on Spadina.', x: -1125, z: -960, yaw: -0.9, pitch: 0.05 },
  { id: 'kensington', name: 'Kensington Market', first: true, blurb: 'Old houses with shops in front, cafés and cheese counters.', x: -1269.2, z: -1121.9, yaw: 0.2, pitch: 0.06 },
  { id: 'well', name: 'The Well', also: ['Wellington Market'], blurb: 'Shops on three levels under a white lattice of steel and glass.', x: -1347, z: 90, yaw: -0.5, pitch: 0.12, pin: [-1250, 120] },
  { id: 'loblaws', name: 'Loblaws on Bathurst', also: ['Loblaw Digital', 'West Block', 'Lake Shore and Bathurst', 'Loblaw Groceterias'], blurb: 'A food warehouse of 1928, put up again brick by brick: groceries upstairs, offices on top.', x: -1785.6, z: 705.6, yaw: -0.72, pitch: 0.16, pin: [-1717, 631] },
  { id: 'stackt', name: 'STACKT market', also: ['Stackt', 'Container market', 'Shipping containers'], blurb: 'Shops, food and a beer garden in stacked shipping containers. Closed on Mondays, ice games in winter.', x: -1848.2, z: 177.7, yaw: -0.82, pitch: 0.1, pin: [-1844, 171] },
  { id: 'frontspadina', name: 'Front and Spadina', blurb: 'Three slabs of blue glass with crossed steel between them.', x: -1113.1, z: 169.2, yaw: 0.86, pitch: 0.3 },
  { id: 'kingwest', name: 'King West', blurb: 'Brick warehouses, patios and streetcars west of Spadina.', x: -1600, z: -162, yaw: -1.5, pitch: 0.05 },
  { id: 'cityplace', name: 'Canoe Landing', also: ['CityPlace', 'Canoe Landing Park'], blurb: 'A red canoe on a hill between the towers of CityPlace.', x: -1499.5, z: 512, yaw: -2.66, pitch: 0.05 },
  { id: 'skybridge', name: 'SkyBridge', also: ['Parade', 'CityPlace bridge'], blurb: 'Two towers joined 75 metres up by a bridge that people live in.', x: -1493, z: 505, yaw: -0.18, pitch: 0.36, pin: [-1459, 343] },
  { id: 'fortyork', name: 'Fort York', first: true, blurb: 'Ramparts and barracks of 1813, with the skyline behind them.', x: -2104, z: 352.6, yaw: -1.378, pitch: 0.05 },
  { id: 'bentway', name: 'The Bentway', also: ['Bentway Skate Trail', 'Staging Grounds', 'Under the Gardiner', 'Skating'], blurb: 'Below the Gardiner: a skate trail in the shape of an eight, a walk of boards and tall grasses.', x: -2197.3, z: 419.5, yaw: -1.69, pitch: 0.05, level: 0.16 },
  { id: 'exhibition', name: 'Exhibition Place', also: ["Princes' Gates", 'Coliseum', 'BMO Field'], blurb: "The Princes' Gates of 1927, under an angel with a crown and a leaf.", x: -2550, z: 640, yaw: 1.57, pitch: 0.12, pin: [-2593, 640] },
  { id: 'cne', name: 'The Ex', also: ['CNE', 'Canadian National Exhibition', 'Fair', 'Rides'], blurb: 'The big fair with its giant wheels, sky ride and food stands. Takes you to late August.', x: -3256, z: 716.6, yaw: -1.7, pitch: 0.13, fair: true },
  { id: 'westqueen', name: 'Queen West', also: ['West Queen West'], blurb: 'Galleries, cafés and small shops along the streetcar line.', x: -2350, z: -574, yaw: 1.4, pitch: 0.05 },
  { id: 'bellwoods', name: 'Trinity Bellwoods', first: true, also: ['Trinity Bellwoods Park'], blurb: 'The gates of the old college, and the park where the west end lies in the grass.', x: -2535.4, z: -563.5, yaw: 0.262, pitch: 0.05 },
  { id: 'ossington', name: 'Ossington', also: ['Ossington Strip'], blurb: 'Bars and kitchens between Queen and Dundas.', x: -2996, z: -854, yaw: -0.05, pitch: 0.04 },
  { id: 'badiali', name: 'Pizzeria Badiali', also: ['Pizza', 'Badiali', 'Slices'], blurb: 'Corner shop at Dovercourt and Argyle with a line for its slices. Open from half past eleven to ten.', x: -3303.5, z: -894.5, yaw: -2.33, pitch: 0.04 },
  { id: 'rolsan', name: 'Rol San', also: ['Dim sum', 'Spadina', 'Dumplings'], blurb: 'Dim sum in two old houses on Spadina, from morning till late at night.', x: -1140, z: -1313.4, yaw: 0.538, pitch: 0.09 },
  { id: 'bangbang', name: 'Bang Bang', also: ['Ice cream', 'Ossington ice cream'], blurb: 'Ice cream between fresh cookies. On warm evenings the line goes down the street. Closed on Mondays.', x: -2999.4, z: -813.6, yaw: -2.602, pitch: 0.04 },
  { id: 'gusto', name: 'Gusto 101', also: ['Gusto', 'Pasta', "Jimmy's Coffee"], blurb: 'Pasta behind a tower of rusty steel, with long tables in the yard and a lift to the glass storey.', x: -1547.4, z: -245.1, yaw: -1.107, pitch: 0.1 },
  { id: 'dundasvideo', name: 'Dundas Video', also: ['Video bar', 'Retro games', 'Dundas West'], blurb: 'A bar with old consoles and a wall of video tapes. It closed in December 2024; here it is still open, from seven in the evening.', x: -2030.5, z: -1147.6, yaw: 2.6, pitch: 0.07, pin: [-2035, -1139] },
  { id: 'senator', name: 'The Senator', also: ['Diner', 'Senator'], blurb: 'The oldest diner in town: booths, a counter with stools and a lit sign on the corner.', x: 414.4, z: -889.8, yaw: -2.712, pitch: 0.14 },
  { id: 'tmu', name: 'Gould Street', also: ['Toronto Metropolitan University', 'TMU', 'Ryerson', 'Lake Devo', 'Kerr Hall', 'Image Centre', 'Campus'], blurb: 'Heart of Toronto Metropolitan University, called Ryerson until 2022. Boulders lie round a pond that turns into a rink in winter.', x: 416.4, z: -1099.4, yaw: -1.76, pitch: 0.09, pin: [447, -1095] },
  { id: 'slc', name: 'Student Learning Centre', also: ['Yonge and Gould', 'TMU library'], blurb: 'Folded glass over wide steps under a blue ceiling. Students read on eight floors, each made like another landscape.', x: 299.1, z: -1102.6, yaw: -0.72, pitch: 0.17, pin: [333, -1140] },
  { id: 'liberty', name: 'Liberty Village', blurb: 'Old factories full of studios, cafés and offices.', x: -3048.8, z: 64.6, yaw: 1.07, pitch: 0.05 },
  { id: 'john', name: 'Adelaide and John', also: ['Entertainment District', 'Theatre District'], blurb: 'Bars, clubs and theatres. Best after ten at night.', x: -683.6, z: -313.8, yaw: 1.2, pitch: 0.06 },
  { id: 'elephantcastle', name: 'Elephant & Castle', also: ['Pub on King Street', 'Union Building'], blurb: 'A pub with red doors in an office house of 1908, and a red telephone box beside the stairs.', x: -375.5, z: -147.8, yaw: 0.72, pitch: 0.12, pin: [-392.5, -171] },
  { id: 'aquarium', name: "Ripley's Aquarium", blurb: 'Folded metal at the foot of the tower.', x: -618, z: 400, yaw: -1.176, pitch: 0.1, pin: [-545, 363] },
  { id: 'roundhouse', name: 'Roundhouse', also: ['Railway Museum'], blurb: 'Thirty-two engine stalls around a turntable, and old trains.', x: -505, z: 515, yaw: 1.169, pitch: 0.02, pin: [-571, 519] },
  { id: 'sugarbeach', name: 'Sugar Beach', blurb: 'Pink umbrellas on the sand, across from the sugar refinery.', x: 900, z: 705, yaw: -2.4, pitch: 0.02, pin: [916, 718] },
  { id: 'subway', name: 'Queen subway station', also: ['Subway', 'Line 1', 'Queen Station'], blurb: 'Walk down the stairs and take a train. Seven stations of Line 1 downtown.', x: 254.6, z: -545, yaw: -P / 2, pitch: -0.05 },
  // on sheets of their own: the first one of a sheet is where one starts there
  { id: 'rom', sheet: 'queenspark', first: true, name: 'Royal Ontario Museum', also: ['ROM', 'Crystal'], blurb: 'Leaning walls of aluminium and glass that break out of a stone palace over Bloor Street.', x: -36, z: -4.2, yaw: 2.28, pitch: 0.17, pin: [-82, 60] },
  { id: 'queenspark', sheet: 'queenspark', first: true, name: "Queen's Park", also: ['Legislative Building', 'Legislature'], blurb: 'Pink sandstone and green copper domes at the head of University Avenue.', x: -7, z: 858, yaw: 0, pitch: 0.1, pin: [-7, 765] },
  { id: 'campus', sheet: 'queenspark', first: true, name: 'University of Toronto', also: ['U of T', 'University College', 'Front Campus', "King's College Circle", 'St. George campus'], blurb: 'The round lawn of the St. George campus, with University College of 1859 at its head.', x: -305, z: 700, yaw: 0, pitch: 0.12, pin: [-310, 720] },
  { id: 'convocation', sheet: 'queenspark', name: 'Convocation Hall', also: ['Con Hall', 'Simcoe Hall'], blurb: 'A round hall under a copper dome, where the university hands out its degrees.', x: -300, z: 806, yaw: 1.806, pitch: 0.1, pin: [-352, 819] },
  { id: 'knox', sheet: 'queenspark', name: 'Knox College', also: ['Knox Chapel'], blurb: 'Grey stone, pointed arches and two quiet courts of 1915.', x: -374, z: 722, yaw: 1.494, pitch: 0.12, pin: [-432, 721] },
  { id: 'medsci', sheet: 'queenspark', name: 'Medical Sciences Building', also: ['Helix of Life', 'Temerty Faculty of Medicine'], blurb: 'Walls like bark, cast in concrete in 1969, and a twisted sculpture before the door.', x: -236, z: 778, yaw: -2.741, pitch: 0.12, pin: [-196, 853] },
  { id: 'gerstein', sheet: 'queenspark', name: 'Gerstein Library', also: ['Gerstein Science Information Centre', 'Sigmund Samuel Library'], blurb: 'The library of 1892 with a round reading room, and three later ones built on to it.', x: -243.8, z: 757.1, yaw: -1.3, pitch: 0.12, pin: [-185, 727] },
  { id: 'philosopher', sheet: 'queenspark', name: "Philosopher's Walk", also: ['Taddle Creek'], blurb: 'A footpath that winds along the bed of a buried creek.', x: -157, z: 262, yaw: 0.05, pitch: 0.02, pin: [-157, 240] },
  { id: 'robarts', sheet: 'queenspark', name: 'Robarts Library', also: ['Fort Book'], blurb: 'Fourteen floors of concrete and books, all built on triangles.', x: -473.1, z: 406.9, yaw: 0.75, pitch: 0.23, pin: [-555, 330] },
  { id: 'harthouse', sheet: 'queenspark', name: 'Hart House', also: ["Soldiers' Tower", 'Hart House Circle', 'Great Hall'], blurb: 'Gothic halls round a quiet court, and a bell tower with a lane through its foot.', x: -246, z: 585, yaw: 0.05, pitch: 0.2, pin: [-230, 505] },
  { id: 'crescent', sheet: 'queenspark', name: 'Spadina Crescent', also: ['One Spadina', 'Daniels Building', 'Knox College'], blurb: 'Streetcars run around a college of 1875 in the middle of the street.', x: -801.5, z: 890, yaw: -0.02, pitch: 0.16, pin: [-800, 820] },
  { id: 'trinity', sheet: 'queenspark', name: 'Trinity College', also: ['Hoskin Avenue', 'Trinity College Chapel'], blurb: 'Dark stone, pinnacles and green copper caps, with a quiet court behind the gate.', x: -227, z: 412, yaw: 0, pitch: 0.12, pin: [-227, 335] },
  { id: 'oldvic', sheet: 'queenspark', name: 'Victoria College', also: ['Old Vic', 'Victoria University', 'Emmanuel College'], blurb: 'A red and buff stone house of 1892 with banded turrets and tiled spires.', x: 70, z: 288, yaw: -0.855, pitch: 0.2, pin: [109, 245] },
  { id: 'lesliedan', sheet: 'queenspark', name: 'Leslie Dan Pharmacy Building', also: ['Faculty of Pharmacy', 'Pods', 'College Street'], blurb: 'A glass box on tall columns. Two round rooms hang in the hall below and glow at night.', x: -72, z: 1022.5, yaw: 0.72, pitch: 0.24, pin: [-97, 994] },
  { id: 'varsity', sheet: 'queenspark', name: 'Varsity Stadium', also: ['Varsity Centre', 'Varsity Arena', 'Varsity Blues', 'Running track'], blurb: 'Eight blue lanes round the football field of the university, right on Bloor Street.', x: -283, z: 24, yaw: 3.14, pitch: 0.02, pin: [-298, 106] },
  { id: 'yorkville', sheet: 'queenspark', name: 'Yorkville', also: ['Village of Yorkville Park', 'Cumberland Street'], blurb: 'Fine shops, and a small park above the subway on Cumberland Street.', x: 147, z: -88, yaw: -1.62, pitch: 0.05, pin: [220, -75] },
];
ALL.push(...MONTREAL);
const sheetOf = (p: Spot): string => p.sheet ?? SHEETS.downtown.id;
/** Those of the sheet that is loaded. */
export const PLACES: readonly Spot[] = ALL.filter((p) => sheetOf(p) === SHEET.id);
/** Those of the other parts of the city that are ready: whoever chooses one goes there (Simulation.cross). */
export const BEYOND: readonly Spot[] = ALL.filter((p) => sheetOf(p) !== SHEET.id && AREAS.some((a) => a.id === sheetOf(p))).map((p) => ({ ...p, sheet: sheetOf(p) }));

const SHORT: [RegExp, string][] = [[/\bStreet\b/g, 'St'], [/\bAvenue\b/g, 'Ave'], [/\bBoulevard\b/g, 'Blvd'], [/\bDrive\b/g, 'Dr'], [/\bRoad\b/g, 'Rd'], [/\bLane\b/g, 'Lane'], [/\bSquare\b/g, 'Sq'], [/\bCrescent\b/g, 'Cres'], [/\bExpressway\b/g, 'Expy'], [/\bWest$/g, 'W'], [/\bEast$/g, 'E'], [/\bNorth$/g, 'N'], [/\bSouth$/g, 'S']];
export const shortName = (n: string): string => SHORT.reduce((s, [a, b]) => s.replace(a, b), n);

const C = 64;
export class Whereabouts {
  street = ''; nearby = '';
  private readonly cells = new Map<number, number[]>();
  private readonly edges: RoadEdge[]; private readonly names: { name: string; x: number; z: number; r: number }[] = [];
  private left = 0;
  constructor(s: StreetsFile, b: BuildingsFile, extra: { name: string; x: number; z: number; r: number }[]) {
    this.edges = s.edges;
    s.edges.forEach((e, i) => { if (!e.name) return; for (let k = 0; k + 3 < e.pts.length; k += 2) { const n = Math.ceil(Math.hypot(e.pts[k + 2]! - e.pts[k]!, e.pts[k + 3]! - e.pts[k + 1]!) / 24); for (let q = 0; q <= n; q++) this.put(e.pts[k]! + ((e.pts[k + 2]! - e.pts[k]!) * q) / Math.max(1, n), e.pts[k + 1]! + ((e.pts[k + 3]! - e.pts[k + 1]!) * q) / Math.max(1, n), i); } });
    const seen = new Set<string>();
    for (const q of extra) { this.names.push(q); seen.add(q.name); }
    for (const q of b.buildings) {
      if (!q.name || seen.has(q.name) || q.y1 < 38 || q.name.length > 34) continue; seen.add(q.name);
      let x = 0, z = 0; const n = q.outer.length / 2; for (let i = 0; i < n; i++) { x += q.outer[i * 2]! / n; z += q.outer[i * 2 + 1]! / n; } this.names.push({ name: q.name, x, z, r: Math.hypot(q.outer[0]! - x, q.outer[1]! - z) });
    }
  }
  private key(x: number, z: number): number { return (Math.floor(x / C) + 500) * 1000 + Math.floor(z / C) + 500; }
  private put(x: number, z: number, i: number): void { const k = this.key(x, z), l = this.cells.get(k); if (!l) this.cells.set(k, [i]); else if (l[l.length - 1] !== i && !l.includes(i)) l.push(i); }

  /** Cheap enough to call every frame; looks around four times a second. */
  update(x: number, z: number, dt: number): void {
    if ((this.left -= dt) > 0) return; this.left = 0.25;
    const best = new Map<string, number>();
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const i of this.cells.get(this.key(x + a * C, z + b * C)) ?? []) {
      const e = this.edges[i]!; let d = 1e9;
      for (let k = 0; k + 3 < e.pts.length; k += 2) { const ax = e.pts[k]!, az = e.pts[k + 1]!, dx = e.pts[k + 2]! - ax, dz = e.pts[k + 3]! - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); d = Math.min(d, Math.hypot(x - ax - t * dx, z - az - t * dz)); }
      d -= e.width / 2; if (e.cls === 'motorway') d += 25; else if (e.cls === 'service') d += 12; if (d < (best.get(e.name) ?? 60)) best.set(e.name, d);
    }
    const l = [...best].sort((a, b) => a[1] - b[1]); this.street = l.length ? shortName(l[0]![0]) + (l[1] && l[1][1] < 22 ? ` & ${shortName(l[1][0])}` : '') : '';
    let near = '', nd = 62; for (const q of this.names) { const d = Math.hypot(q.x - x, q.z - z) - q.r - (q.name === this.nearby ? 8 : 0); if (d < nd) { nd = d; near = q.name; } } this.nearby = near;
  }
}
