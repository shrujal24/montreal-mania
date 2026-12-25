/** Loads the baked city, builds every model, uploads it to the GPU and keeps the living parts moving. */
import { MOST } from './crowding.ts';
import { ask } from '../shared/ask.ts';
import type { BuskerThings } from '../world/busker.ts';
import { cartPlaces } from '../shared/stands.ts';
import * as pc from 'playcanvas';
import { CURB_H, WORLD } from '../shared/geo-ref.ts';
import { LAND_PATH, LAND_PHONE, type LandFile, setLand, type RiseFile } from '../shared/rise.ts';
import type { BuildingsFile, StreetsFile } from '../shared/city-types.ts';
import { Season, type EnvState } from '../shared/env.ts';
import { BIN_LOOKS, BIN_SPAN, binTone, isBin } from '../shared/bin-looks.ts';
import type { PropId } from '../shared/prop-ids.ts';
import { filled, registerChunk, spent, storage, stored, tex2D } from '../render/gpu.ts';
import { soon } from '../render/ahead.ts';
import { Late, whereabouts } from '../render/late.ts';
import { waterSeen } from '../render/water/index.ts';
import { Packer } from '../render/bc.ts';
import { Renderer, type WorldBuffers } from '../render/renderer.ts';
import { HF_H, HF_TEXEL, HF_W, sameCity, type CityData } from '../world/city.ts';
import { addCity } from '../world/city-render.ts';
import { packed } from '../world/pack.ts';
import { finder, K } from '../world/ground.ts';
import type { GroundMesh } from '../world/ground-mesh.ts';
import { addGround } from '../world/ground-render.ts';
import { Objects, TREE_BIT } from '../world/objects.ts';
import { buildMatTable } from '../world/mats.ts';
import { reachOf } from '../world/reach.ts';
import { LightList } from '../world/lights.ts';
import { FlagList, Flags } from '../world/flags.ts';
import { flagpoles, sockOf } from '../shared/flags.ts';
import { Cranes } from '../world/cranes.ts';
import { MAST_LIGHT } from '../world/expressway.ts';
import { Skyway } from './skyway.ts';
import { Elevated } from '../world/ramps.ts';
import { applyFloors } from '../world/backs.ts';
import { EncounterBody } from '../world/encounter-body.ts';
import { Encounters, type Town } from '../world/encounters.ts';
import { Extras } from '../world/extras.ts';
import type { DenView } from '../world/den.ts';
import { Shine } from '../world/shine.ts';
import { addTables } from '../shared/patio-tables.ts';
import { Patios } from '../world/patios.ts';
import { RoofBars } from '../world/roof-bars.ts';
import { BentwayPeople } from '../world/bentway.ts';
import { RinkPeople } from '../world/rinks.ts';
import { ClearGlass } from '../world/clearglass.ts';
import { Fences } from '../world/fences.ts';
import { quayLamps } from '../world/quay.ts';
import { trackModels } from '../world/cycletrack.ts';
import { Boards, rayBoards } from '../world/boards.ts';
import { fetchFootholds, type Seen } from '../world/footholds.ts';
import { Parking } from '../world/parking.ts';
import { Trim } from '../world/trim.ts';
import { buildFronts, SHOP_BYTES } from '../world/fronts.ts';
import { lobbyRecords, paneLobbies } from '../world/lobbies.ts';
import { listRooms, Rooms } from '../world/rooms.ts';
import { applyTexInfo, arrayTexture, imageTexture, loadCityTextures } from '../world/textures.ts';
import type { PedState, VehicleState } from '../sim/types.ts';
import { Collider } from './collide.ts';
import { fetchMetro, Metro, metroAll } from './metro.ts';
import { RoofLift } from './roof-lift.ts';
import { Tower } from './tower.ts';
import { guestsBelow, guestsUpThere } from './skyguests.ts';
import { climbable, reliefOf, type Relief } from '../world/relief.ts';
import { PLACES } from './places.ts';
import { WORKS, WORKS_ASKED, WORKS_FIXED, WORKS_MOVING, WorksView } from './works.ts';
import { VT } from '../sim/types.ts';
import { Fair } from '../world/fair.ts';
import { Seasonal } from '../world/seasonal.ts';
import { Visits } from '../world/visits.ts';
import { Heights, NewsChopper } from '../world/chopper.ts';
import { Crowd } from '../world/crowd.ts';
import { Guests } from '../world/guests.ts';
import { wardrobe } from '../world/looks-gpu.ts';
import { mild } from '../world/shirtless.ts';
import { Occupants } from '../world/occupants.ts';
import { Solids } from '../world/solids.ts';
import { socketGrip } from '../world/people-assets.ts';
import { FarTraffic } from '../world/fartraffic.ts';
import type { Far } from '../sim/far.ts';
import type { Parked } from '../sim/parked.ts';
import type { Takeover } from '../sim/takeover.ts';
import { Fleet, umbrellaModel, Umbrellas } from './living.ts';
import { Riders } from './riders.ts';
import type { Docked } from '../drive/driving.ts';
import { Interior } from '../drive/interior.ts';
import { Finest } from './finest.ts';
import { Navigator } from '../drive/navigator.ts';
import type { Own, Owned } from '../sim/own.ts';
import { cupModel, Cups, CUPS } from './cups.ts';
import { headphoneModel, Headphones, HEADPHONES } from './headphones.ts';
import { skateModel, Skates, SKATES } from './skates.ts';
import type { GreatHall } from '../sim/greathall.ts';
import { ASK } from '../world/asks.ts';
import { Company } from '../world/company.ts';
import { Groceries, GROCERY_SLOTS, groceryDoors, groceryModel } from './groceries.ts';
import { Luggage, LUGGAGE_SLOTS, luggageModel } from './luggage.ts';
import { Knocked } from '../world/knocked.ts';
import { Pieces } from '../world/cuts.ts';
import { FLIES, flyModel, heapModel, Litter } from './heaps.ts';
import { HEAPS, type Heaps } from '../sim/heaps.ts';
import { parcelModel, Parcels, PARCEL_SLOTS } from './parcels.ts';
import { Tickets } from '../world/tickets.ts';
import { cigaretteModel, Pastimes, SMOKERS, vapeModel } from './pastimes.ts';
import { Serving } from './serving.ts';
import { crewWeight, Stands } from './stands.ts';
import { Trucks } from './trucks.ts';
import { DOOR_BYTES, Doorways } from '../world/doorways.ts';
import type { Entries } from '../sim/entries.ts';
import type { Stair } from '../sim/visits.ts';
import type { Den } from '../sim/den.ts';
import type { Works } from '../sim/works.ts';
import { helmetModels } from '../models/props/helmet.ts';
import { Nature } from './nature.ts';
import { chooseTree } from '../models/trees/choose.ts';
import { FarTrees, TREE_REACH, type Grown, type Standing, TREE_SHADE } from '../world/fartrees.ts';
import { readyStreets } from '../world/streets-ready.ts';
import { LeafFall } from '../world/leaffall.ts';
import { at } from '../shared/at.ts';
import { lineFree } from '../shared/line.ts';
import { alive } from '../shared/pulse.ts';
import { fetchLines } from '../shared/lines.ts';
import { breathe, each, inTurns, rest } from '../shared/breathe.ts';
import { heavyThings } from '../shared/room.ts';
import type { Engine } from './engine.ts';
import { castAhead } from './cast.ts';
import { adoptFleet, adoptSigns, adoptTrees, buildFleet, growTrees, hangSigns, prepareSite, loadEverybody, loadImages, measureEdges, surveyMap } from './jobs.ts';
import type { PackedVehicle } from '../workers/build.ts';
import * as mod from './modules.ts';
import type { Plan } from '../workers/site.ts';
import { fetchHomes } from '../world/homes.ts';
import { fetchAllYards } from '../world/yards.ts';
import { UNDERPASS_LODS, Underpasses } from '../world/underpass.ts';
import { shutUmbrella } from './living.ts';
import type { Eateries } from '../sim/eateries.ts';
import type { Stalls } from '../sim/stalls.ts';
import { BELOW, SEATS, WHO } from '../sim/types.ts';
import { abstains, suited } from '../world/wardrobe.ts';
import { landAt } from '../shared/land.ts';
import { Spare, spareSlots } from './spare.ts';
import { DEVICE, LEAN } from '../shared/device.ts';
import { easy } from '../shared/easy.ts';
import { inTurn, sweep } from '../shared/room.ts';
import { Shelf } from '../world/shelf.ts';
import { deepRooms } from '../render/floatmap.ts';

export type Progress = (fraction: number, label: string) => void;
const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const json = async <T>(url: string): Promise<T> => { const r = await ask(at(url)); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return (await r.json()) as T; };
/** Signs, cones and barrels that can lie about at the same time, each a model of its own for as long. */ const LOOSE_SIGNS = 24;
const rgb8 = (c: readonly number[]) => (Math.round(c[0]! * 255) | (Math.round(c[1]! * 255) << 8) | (Math.round(c[2]! * 255) << 16)) >>> 0;

/** The baked map, fetched once and shared with the HUD. */
export type CityFiles = Promise<{ buildings: BuildingsFile; streets: StreetsFile }>;
export const fetchCity = async (): CityFiles => { const [buildings, streets, yards] = await Promise.all([fetchLines<BuildingsFile>('/data/buildings.json'), fetchLines<StreetsFile>('/data/streets.json'), fetchAllYards(), json<RiseFile>(LEAN ? LAND_PHONE : LAND_PATH).catch(() => null).then(setLand)]); readyStreets(streets, buildings, yards); return { buildings, streets }; };

/** Vehicles that are solid for somebody on foot. */
const SOLID: ReadonlySet<number> = new Set([VT.Sedan, VT.Hatch, VT.Suv, VT.Taxi, VT.Pickup, VT.Van, VT.BoxTruck, VT.Bus, VT.TramFront, VT.TramMid, VT.TramRear, VT.Police, VT.Ambulance, VT.Electric, VT.Crossover, VT.Fastback, VT.Supercar, VT.SuperGt, VT.FireEngine, VT.Chauffeur, VT.TallHatch, VT.Wagon]);

export class World {
  renderer!: Renderer; objects!: Objects; collider!: Collider;
  buildings!: BuildingsFile; streets!: StreetsFile; city!: CityData; ground!: GroundMesh; height!: Float32Array;
  /** The streets below the railway at Union Station. */ underpass?: Underpasses; /** The lifts and the observation level of the CN Tower. */ tower?: Tower; /** The lifts to the bars on the roofs. */ lift!: RoofLift;
  sky!: InstanceType<typeof mod.SkySystem>; fx!: InstanceType<typeof mod.WeatherFx>;
  trim!: Trim; rooms!: Rooms; readonly clear = new ClearGlass(); parking: Parking | null = null; guests: Guests | null = null; solids: Solids | null = null; extras: Extras | null = null; fences: Fences | null = null; occupants: Occupants | null = null;
  timings: Record<string, number> = {};
  private seasonal: { model: number; evergreen: boolean }[] = [];
  /** What a car can knock over. */ knocked: Knocked | null = null; private cuts: Pieces | null = null; private readonly unseen = (x: number, z: number): boolean => this.sim?.ctx.hidden(x, z, 24, 240) ?? true;
  private season = -1;

  static async load(e: Engine, data: CityFiles, progress: Progress): Promise<World> {
    const w = new World(); heavyThings(w); await w.build(e, data, progress); return w;
  }

  heightAt = (x: number, z: number): number => { const i = Math.floor((x - WORLD.minX) / HF_TEXEL), j = Math.floor((z - WORLD.minZ) / HF_TEXEL); return i < 0 || j < 0 || i >= HF_W || j >= HF_H ? 0 : this.height[j * HF_W + i]!; };

  /** What takes longest is to compile the programs, so they are asked for right away, while the files are on their way. */
  private async overture({ app, device, camera }: Engine, list: Promise<unknown>): Promise<Renderer> {
    const rooms = !!(await list) && deepRooms(device), led = mod.screensWgsl({ hour: 'frame.misc.y', temperature: 'frame.wx2.y' }); registerChunk('sky', mod.SKY_WGSL); registerChunk('screens', led); registerChunk('screens_rt', rayBoards(led));
    this.sky = new mod.SkySystem(device); const r = new Renderer(app, camera, this.sky); await castAhead(app, camera.camera!, r, rooms); return r;
  }

  private async build(e: Engine, data: CityFiles, progress: Progress): Promise<void> {
    const { device } = e, metroP = fetchMetro(); let t = performance.now();
    const step = async (f: number, label: string, key?: string) => { const n = performance.now(); if (key) this.timings[key] = Math.round(n - t); alive(); progress(f, label); await tick(); t = performance.now(); };
    await step(0.02, 'Reading the map');
    const late = this.late, packer = new Packer(device), packP = ((packer.light = LEAN), packer.ready()), listP = LEAN || easy() || deepRooms(device) ? listRooms() : Promise.resolve(null), stageP = this.overture(e, listP); stageP.catch(() => {}); await lineFree('plan'); // (the programs of the packer are asked for before all others: every picture waits for them)
    // The site worker holds the uncut meshes and the finished city at the same time. Let it exit
    // before decoding the big pictures or starting the other builders on a phone.
    const siteP = prepareSite(metroAll());
    if (DEVICE === 'phone') {
      await step(0.08, 'Raising landmarks');
      await Promise.all([siteP.site, siteP.top, packP]);
    }
    const map = surveyMap(mod.SEED);
    const texP = loadCityTextures(packP, late), peopleP = loadEverybody(packP, late).catch((err: unknown) => { console.warn('people were left out:', err); return null; });
    const patioP = Patios.load(), roomP = Rooms.load(packP, listP, deepRooms(device)), leafP = late.texture(packP, { name: 'leaves', paths: ['/textures/leaves.webp', '/textures/leaves_autumn.webp'], wrap: true, aniso: 8, blank: [0, 0, 0, 0] }), flagP = loadImages(['/textures/flags.webp']), treeP = growTrees(), fleetP = buildFleet(), signP = hangSigns(siteP.rings, packP), extraP = Extras.load(packP, late), fenceP = Fences.load(), homesP = fetchHomes(), screenP = loadImages(['/textures/screens.webp']), landP = inTurn(() => mod.fetchLand()); landP.catch(() => {}); // (the lake reports it)
    const here = Promise.allSettled([data, siteP.site, peopleP, patioP, listP, flagP, treeP, fleetP, signP, extraP, fenceP, homesP, screenP]).then(async () => { const p = await packP; await p.arrived(); return p; }); // from then on the line is free
    void here.then((p) => late.start(p));
    const { buildings, streets } = await data; if (waterSeen(streets, whereabouts())) soon('WaterLight'); this.buildings = buildings; this.streets = streets; const line = await metroP; if (line) this.metro = new Metro(line, mod.SEED);
    const parking = (this.parking = await Parking.load('/data/parking.json', streets));

    await step(0.14, DEVICE === 'phone' ? 'Preparing the streets' : 'Raising landmarks', 'json');
    const site = await siteP.site, plans = new Map((this.plans = site.plans).map((d) => [d.id, d])), marks = site.marks.map((b) => ({ d: plans.get(b.id)!, b })), { tops, express } = site;
    const thinned = new Map(LEAN ? marks.map(({ d, b }) => { return [d, new Shelf(b.shelf ?? b.geo, b.shelf && site.ids)] as const; }) : []); // (phones: the worker has put their fine shapes away)

    await step(0.32, 'Raising the towers', 'site');
    this.height = site.height; this.ground = { ...site.ground, kindAt: finder(site.ground.kinds) };
    this.nature = new Nature(this.ground, mod.SEED, streets.trees.length);
    this.nature.sky = this.heightAt; this.nature.otherLamp = (i) => !!this.extras?.hasLamp(i); // for whoever flies
    { const { lobbies, ...walls } = site.city, own = sameCity(buildings, walls.roll, marks.flatMap((m) => m.b.buildings ?? [])); this.city = { ...walls, ...own, height: this.height, lobbies: lobbies.map((l, i) => ({ ...l, b: own.buildings[walls.roll.lobbies[i]!]! })) }; }
    const panes = this.city.shops.length + this.city.lobbies.length; this.city.lobbies.push(...paneLobbies()); const homes = await homesP;
    const below = (this.underpass = Object.assign(Object.create(Underpasses.prototype) as Underpasses, site.below)), boards = new Boards(site.panels, site.screens);
    const solid = [...this.city.buildings.filter((b) => b.y0 < 2.1 && b.y1 > 0.6).map((b) => b.outer), ...marks.flatMap(({ b }) => b.solid), ...tops.flatMap((t) => t.solid), ...this.ground.solids, ...(parking?.rings ?? []), ...below.rings]; this.fences = await fenceP; const barred = [...solid, ...(this.fences?.outlines() ?? []), ...(homes?.yards ?? []), ...(this.metro?.outlines ?? [])]; map.city(barred, this.height); // (nobody strolls through fences, front gardens or the walls round the stairs to the subway)
    // sorted in the background, like trees and vehicles; uploading the pictures meanwhile leaves them the time they need
    const edgesP = measureEdges(...site.edges);
    await step(0.4, 'Furnishing the sidewalks', 'city');
    const props = await mod.props();
    await step(0.46, 'Loading materials', 'props'); if (LEAN) sweep(); // (what the cutting and laying has left; the pictures that come next need the room)
    const pack = await packP, tex = await texP, rooms = await listP; this.rooms = await roomP; const leaves = (await leafP)!, sign = await signP, screenPage = (await screenP)[0]; if (sign) adoptSigns(sign); this.extras = await extraP; const patios = (this.patios = await patioP); if (patios) addTables(patios.file, streets.furniture); applyFloors(this.city.walls, this.extras?.file.floors ?? []);
    await step(0.62, 'Growing the trees', 'textures');
    const trees = adoptTrees(await treeP), vehicles = adoptFleet(await fleetP);
    await step(0.7, 'Tracing the light', 'trees');
    const bvh = await siteP.rays;

    await step(0.76, 'Hanging the sky', 'bvh');
    const { roof, trim, track } = await siteP.top, lights = new LightList(), lampKind = ['lamp_cobra', 'lamp_globe'] as const;
    await each(streets.lamps, ([x, z, yaw, kind]) => lights.add(props[lampKind[kind] ?? 'lamp_cobra']?.lights, x, this.feet(x, z), z, yaw));
    await each(streets.furniture, (f) => { const p = props[f[0] as PropId]; if (p?.lights && f[0] !== 'food_truck' && f[0] !== 'hotdog_cart') lights.add(p.lights, f[1], this.feet(f[1], f[2]), f[2], f[3]); });
    const quay = quayLamps(streets, this.ground.kindAt); for (const [x, z, yaw] of quay) lights.add(props.park_lamp?.lights, x, CURB_H, z, yaw);
    for (const [x, y, z, yaw] of express.lamps) lights.add(MAST_LIGHT, x, y, z, yaw);
    for (const { d, b } of marks) lights.add(b.lights, d.x, 0, d.z, d.yaw);
    below.addLights(lights); this.metro?.light(lights);
    boards.addLights(lights); this.extras?.addLights(lights, homes); for (const [x, z, yaw] of parking?.lamps ?? []) lights.add(props.park_lamp?.lights, x, CURB_H, z, yaw);
    await rest(); const cityHeight = filled(device, 'cityHeight', HF_W, HF_H, pc.PIXELFORMAT_R32F, this.height);
    await rest(); const groundMap = filled(device, 'groundMap', HF_W, HF_H, pc.PIXELFORMAT_RGBA8, this.ground.map);
    await rest(); const screens = imageTexture(device, 'screens', screenPage ?? (await createImageBitmap(new ImageData(4, 4))), true); // (not packed: every colour channel holds a lettering of its own)
    const buf = (b: ArrayBuffer) => storage(device, new Uint8Array(b)), lampMap = await lights.bake(device), fronts = buildFronts(this.city.shops, rooms, sign?.glazing ?? null), stickers = storage(device, fronts.stickers), records = new Uint8Array((this.city.shops.length + this.city.lobbies.length) * SHOP_BYTES + SHOP_BYTES);
    await rest(); records.set(new Uint8Array(fronts.shops, 0, this.city.shops.length * SHOP_BYTES)); records.set(new Uint8Array(lobbyRecords(this.city.lobbies, rooms)), this.city.shops.length * SHOP_BYTES);
    await rest(); const bvhNodes = await stored(device, bvh.nodes), bvhPrims = await stored(device, bvh.prims), walled = await stored(device, this.city.walls); spent(bvh.nodes, bvh.prims); await breathe(); const wb: WorldBuffers = { bvhNodes, bvhPrims, bldgs: buf(this.city.bldg), walls: walled, shops: buf(records.buffer), mats: buf(buildMatTable()), pbrA: tex.pbrA, pbrB: tex.pbrB, interiors: this.rooms.far, cityHeight, heights: this.height, groundMap, lampMap, screens };
    const r = (this.renderer = await stageP); await rest(); r.climb(); await rest(); r.furnish(wb); await rest(); applyTexInfo(r.frame, tex.manifest);
    const lampData = new Float32Array(lights.data); r.setStaticLights(lampData, lights.count, await reachOf(lampData, lights.count, this.city.buildings, rest)); this.shine = new Shine(lampData, lights.count); boards.attach(device, r, screens, () => this.night > 0.02);

    await step(0.86, 'Opening the shops', 'renderer');
    await rest(); this.rooms.attach(this.city.shops, this.city.lobbies, wb.shops);
    if (!LEAN) { const { x, z } = whereabouts(); late.hold(true); void here.then(() => this.rooms.ahead(x, z)).finally(() => late.hold(false)); } // what one sees first through the glass comes before the other large pictures
    const art = await sign?.art, signs = art ?? arrayTexture(device, 'signs', [new Uint8Array(16).fill(sign ? 0 : 255)], 2, true); if (sign && !art) sign.tiles = []; // (and nothing is painted on the glass)
    const edges = await edgesP; await rest(); addGround(device, r, this.ground, wb, edges); await breathe(); const { walls } = await addCity(device, r, this.city, wb, { stickers, signs, near: this.rooms.near });
    this.staticTriangles = this.city.chunks.reduce((n, c) => n + c.indices.length / 3, 0) + this.ground.indices.length / 3; if (LEAN) {
      const g = this.ground;
      spent(g.vertices, g.indices, g.segs, g.segCells, g.segIdx, g.marks);
      for (const c of this.city.chunks) spent(c.positions, c.indices);
      this.uploaded(); site.city.chunks = []; site.ground = this.ground; bvh.nodes = bvh.prims = new ArrayBuffer(0);
    } // (whoever else still knows them lets go as well)
    const doors = storage(device, DOOR_BYTES); walls.setParameter('doorsNow', doors as any); if (this.rooms.near.roomA) for (const k of ['visitA', 'visitB']) walls.setParameter(k, tex2D(device, 'nobody', 1, 1, pc.PIXELFORMAT_RGBA16F, { filter: false }));
    await rest(); this.trim = new Trim(device, r, wb, trim, [await stored(device, trim.boxes.data), await stored(device, trim.balconies.data)]); spent(trim.boxes.data, trim.balconies.data);
    await rest(); const pictured = { leaves, signs, screens, near: this.rooms.near, panes }, obj = (this.objects = new Objects(device, r, wb, pictured)), guestsTo = (t: pc.Texture) => { walls.setParameter('guestTex', t); obj.halls.setParameter('guestTex', t); }; Occupants.nobody(device, obj.panes); if (this.rooms.near.roomA) guestsTo(tex2D(device, 'nobody', 1, 1, pc.PIXELFORMAT_RGBA16F, { filter: false })); this.visits = new Visits(device, r, wb, pictured, obj); this.collider = new Collider(this.ground.kindAt, this.heightAt); const knocked = (this.knocked = new Knocked(obj, this.collider)); this.metro?.attach(e.app, e.camera.camera!, r, wb, this.collider); await rest(); this.metro?.furnish(obj); await rest(); this.collider.buildings(this.city.buildings); await rest(); for (const r of this.ground.solids) this.collider.ring(r); // (ramps, building sites)

    this.standing.push(...marks.map(({ b }) => b.seen)); // (as they were before they were cut: the stairs know them by their shape)
    this.wintry = new Seasonal(obj, this.collider); let cn = -1; for (const { d, b } of marks) { await rest(); if (b.statues) this.visits.add(d.x, d.z, d.yaw, b.statues); const id = obj.addModel(`landmark.${d.id}`, [thinned.get(d) ?? b.geo, b.far], { lodDist: [420], shadow: 0 }); if (d.id === 'cn-tower') cn = id; obj.place(id, { x: d.x, y: 0, z: d.z, yaw: d.yaw }); for (const q of b.pieces ?? []) { const k = obj.addModel(q.id, q.lods, { lodDist: q.lodDist, maxDist: q.maxDist, shadow: 0 }), c = Math.cos(d.yaw), s = Math.sin(d.yaw); for (const [x, y, z, yaw] of q.at) { const at = { x: d.x + x * c + z * s, y, z: d.z - x * s + z * c, yaw: d.yaw + yaw }, slot = obj.place(k, at); if (q.winter) this.wintry.add(slot, at.x, y, at.z, at.yaw, q.bump); } } for (const s of b.solid) this.collider.ring(s, true); for (const [x, z, r] of b.loose ?? []) this.collider.circle(x, z, r, true); }
    const hung: number[] = []; if (sign) for (const t of sign.tiles) { await rest(); const id = t.lods[0]!.n ? obj.addModel('signs', t.lods, { lodDist: [45, 150], maxDist: 900, shadow: 130, cuts: !!sign.cuts }) : -1; hung.push(id); if (id >= 0) obj.place(id, { x: t.x, y: 0, z: t.z, yaw: 0 }); }
    if (site.leds) obj.place(obj.addModel('screens', [site.leds], { shadow: 0 }), { x: 0, y: 0, z: 0, yaw: 0 });
    for (const t of tops) { await rest(); obj.place(obj.addModel(`top.${t.id}`, t.lods, { lodDist: [380], shadow: 0 }), { x: t.x, y: 0, z: t.z, yaw: 0 }); for (const s of t.solid) this.collider.ring(s); }
    if (site.names) obj.place(obj.addModel('tower names', [site.names], { shadow: 0 }), { x: 0, y: 0, z: 0, yaw: 0 });
    for (const q of express.parts) await rest(), obj.place(obj.addModel('expressway', q.lods, { shadow: 200 }), { x: q.x, y: 0, z: q.z, yaw: 0 });
    await rest(); for (const q of new Elevated(streets).low()) this.collider.ring(q); this.collider.sky = new Skyway(streets); // nobody walks into a ramp that hangs at the height of a head
    for (const [x, z, r] of express.columns) this.collider.circle(x, z, r); for (const [x, z, r, foot] of streets.pillars ?? []) if (foot < 2) this.collider.circle(x, z, r);
    for (const t of site.tiles) await rest(), obj.place(obj.addModel('underpass', t.lods, UNDERPASS_LODS), { x: t.x, y: 0, z: t.z, yaw: 0 }); for (const r of below.rings) this.collider.ring(r); for (const [x, z, r] of below.columns) this.collider.circle(x, z, r);
    const propId = new Map<string, number>(), propModel = (id: string) => {
      let k = propId.get(id); if (k !== undefined) return k; const p = props[id as PropId];
      k = p ? obj.addModel(id, p.lods, { lodDist: p.lodDist, maxDist: p.maxDist, shadow: 130 }) : -1; propId.set(id, k); return k;
    };
    const rand = (x: number, z: number) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };
    /** The sides of the mudguards on the bikes of the bike share are orange, on older ones still green, as in models/vehicles; other things have colours of their own. */
    const tone = (id: string, x: number, z: number): [number, number, number] => (isBin(id) ? binTone(id, rand(x, z), rand(z, x)) : id === 'bike_ebike' || (id === 'bike_share' && rand(z, x) < 0.78) ? [0.93, 0.4, 0.09] : id === 'bike_share' ? [0.4, 0.72, 0.24] : [0.35 + 0.6 * rand(z, x), 0.3 + 0.6 * rand(x + 1, z), 0.3 + 0.6 * rand(x, z + 1)]);
    const reliefs = new Map<string, Relief>(), heights = (id: string): Relief => { let h = reliefs.get(id); if (!h) { const l = props[id as PropId]!.lods; reliefs.set(id, (h = reliefOf(packed(l[Math.min(1, l.length - 1)]!)))); } return h; };
    /** Light enough for a car to knock it over? Posts only where the signs on them can come loose as well. */ const gives = (id: string): boolean => Knocked.knows(id) && (!!sign?.cuts || !['traffic_post', 'street_sign_pole', 'stop_pole'].includes(id));
    const put = (id: string, x: number, y: number, z: number, yaw: number, s = 1) => { const k = propModel(id); if (k < 0) return -1; const from = this.collider.mark(), q = obj.place(k, { x, y, z, yaw, sx: s, seed: rand(x, z), tint: rgb8(tone(id, x, z)) }); if (y < 2) { if (climbable(id)) this.collider.block(heights(id), x, y, z, yaw, s); else if (isBin(id)) { const [u, r] = BIN_SPAN[id]; for (const k of [-u, 0, u]) this.collider.circle(x + Math.cos(yaw) * k, z - Math.sin(yaw) * k, r); } else this.collider.circle(x, z, props[id as PropId]?.solid ?? 0); if (gives(id)) { const l = props[id as PropId]!.lods; knocked.learn(id, packed(l[Math.min(1, l.length - 1)]!)); knocked.add(id, k, q, climbable(id) ? 0 : props[id as PropId]!.solid, from, this.collider.mark()); } } return q; };
    const lamps = (wooden: boolean): Promise<void> => each(streets.lamps, ([x, z, yaw, kind], i) => { if (!!this.extras?.hasLamp(i) === wooden) put(lampKind[kind] ?? 'lamp_cobra', x, this.feet(x, z), z, yaw); }); await lamps(false);
    for (const [x, y, z, yaw] of express.lamps) put('lamp_cobra', x, y, z, yaw); for (const [x, z, yaw] of quay) put('park_lamp', x, CURB_H, z, yaw);
    await rest(); this.signalSlots = streets.signals.map(([x, z, yaw, node, edge, arm = 2]) => ({ slot: put(['signal_pole', 'signal_short', 'signal_mast'][arm] ?? 'signal_mast', x, this.feet(x, z), z, yaw), node, edge })).filter((q) => q.slot >= 0);
    await rest(); const cloth = new FlagList(); for (const { d, b } of marks) cloth.add(b.flags, d.x, 0, d.z, d.yaw); for (const p of flagpoles(streets)) { const y = p.y ?? this.feet(p.x, p.z); put('flagpole', p.x, y, p.z, p.yaw, p.size); if (p.flag) cloth.add([p.flag], p.x, y, p.z, 0); } for (const q of roof.items) if (q.id === 'helipad') cloth.add([sockOf(q.s ?? 1)], q.x, q.y, q.z, q.yaw); const banner = (await flagP)[0] ?? null; await rest(); this.flags = new Flags(device, r, cloth, pack, banner); await rest();
    const lit = streets.walkEdges.filter((e) => e.kind === 1 && (e.node ?? -1) >= 0 && e.edge !== undefined);
    const cranes = new Cranes(buildings.buildings, streets.furniture.flatMap(([id, x, z]) => (id === 'tower_crane' ? [[x, z] as const] : [])));
    for (const [kind, x, z, yaw, look] of streets.furniture) { await rest(); const id = kind === 'bin' ? BIN_LOOKS[look ?? 0] ?? kind : kind === 'bench' && look ? 'quay_bench' : kind; if (id === 'manhole' || id === 'pigeon' || id === 'gull' || id === 'food_truck' || id === 'hotdog_cart' || id === 'flagpole' || (patios && id.startsWith('patio_'))) continue; if (id === 'tower_crane') { const own = rand(x, z); obj.place(propModel(id), { x, y: this.feet(x, z), z, ...cranes.swing(x, z, yaw, own), seed: own }); this.collider.circle(x, z, props[id]?.solid ?? 0); continue; } const mark = this.collider.mark(), slot = put(id, x, this.feet(x, z), z, yaw); if (id === 'bike_share' || id === 'bike_ebike') this.dock(slot, id === 'bike_ebike', x, z, yaw, mark); if (id.startsWith('patio_') && !this.seasonal.some((q) => q.model === propModel(id))) this.seasonal.push({ model: propModel(id), evergreen: false }); if (id === 'signal_ped' && slot >= 0) this.pedSignals.push({ slot, ...this.crossingAt(lit, x, z, yaw) }); }
    await each(roof.items, (q) => put(q.id, q.x, q.y, q.z, q.yaw, q.s)); for (const id in homes?.props) await each(homes.props[id]! as [number, number, number, number][], ([x, y, z, yaw]) => put(id, x, y, z, yaw));
    { const m = trackModels(), id = { kerb: obj.addModel('track.kerb', m.kerb.lods, { lodDist: m.kerb.lodDist, maxDist: m.kerb.maxDist, shadow: 60 }), post: obj.addModel('track.post', m.post.lods, { lodDist: m.post.lodDist, maxDist: m.post.maxDist, shadow: 90 }) }; knocked.learn('track.post', packed(m.post.lods[Math.min(1, m.post.lods.length - 1)]!)); await each(track, (q) => { const slot = obj.place(id[q.kind], { x: q.x, y: 0, z: q.z, yaw: q.yaw, pitch: q.pitch, seed: rand(q.x, q.z) }), at = this.collider.mark(); if (q.kind === 'post') knocked.add('track.post', id.post, slot, 0, at, at); }); }

    // trees: nearest variant in height, stretched to the surveyed size (chooseTree)
    const bySpecies = new Map<number, { wood: number; leaf: number; h: number; kind: number }[]>(), grown: Grown[] = [], standing: Standing[] = [];
    for (const tr of trees) {
      await rest();
      const wood = obj.addModel(`tree.${tr.species}.${tr.variant}.wood`, tr.wood, { lodDist: [tr.lodDist[0]!, Infinity], maxDist: TREE_REACH, shadow: TREE_SHADE, standIn: true }), leaf = obj.addModel(`tree.${tr.species}.${tr.variant}.leaf`, tr.leaves, { lodDist: [tr.lodDist[0]!, Infinity], maxDist: TREE_REACH, shadow: TREE_SHADE, standIn: true }), evergreen = tr.species === 5 || tr.species === 6, kind = grown.push({ wood, leaf, species: tr.species, evergreen }) - 1;
      this.nature.trunks.learn(wood, tr.wood[0]!);
      this.seasonal.push({ model: leaf, evergreen }); const l = bySpecies.get(tr.species); if (l) l.push({ wood, leaf, h: tr.height, kind }); else bySpecies.set(tr.species, [{ wood, leaf, h: tr.height, kind }]); this.extras?.grown(tr, wood);
    }
    await each(streets.trees, ([x, z, h, crown, sp]) => {
      const { best, sx, sy, yaw } = chooseTree(bySpecies.get(sp) ?? bySpecies.values().next().value!, x, z, h, crown), p = { x, y: this.feet(x, z) - 0.02, z, yaw, sx, sy, seed: rand(z, x), bits: TREE_BIT };
      obj.place(best.wood, p); obj.place(best.leaf, p); standing.push({ kind: best.kind, ...p }); this.extras?.planted(best.wood, p); this.collider.circle(x, z, 0.16 * sx + 0.05);
      this.nature.trunks.add(best.wood, sx, sy, p.yaw);
    });
    for (const [x, y, z, h, crown, sp] of roof.trees) { const { best, sx, sy, yaw } = chooseTree(bySpecies.get(sp) ?? bySpecies.values().next().value!, x, z, h, crown), p = { x, y, z, yaw, sx, sy, seed: rand(z, x), bits: TREE_BIT }; obj.place(best.wood, p); obj.place(best.leaf, p); standing.push({ kind: best.kind, ...p }); } // on terraces
    await rest(); this.farTrees = new FarTrees(device, r, pack, obj, grown, standing, leaves, wb.mats); await rest(); this.leafFall = new LeafFall(device, r, obj, grown, standing, leaves, this.collider);
    if ((await this.extras?.place(this, r, wb, homes)) === false) await lamps(true); await rest(); patios?.place(this, device, r); this.roofBars.place(obj, device, r, this.city.buildings); this.lift = new RoofLift(obj, this.roofBars, this.city.buildings, this.city.shops, this.collider); await rest(); const feet = (x: number, z: number): number => this.feet(x, z); this.fences?.place(obj, feet); await rest(); this.fences?.collide(this.collider, feet);
    await rest(); this.trucks = new Trucks(obj, props, streets.furniture.filter((f) => f[0] === 'food_truck').map(([, x, z, yaw]) => [x, z, yaw])); await rest(); if (props.hotdog_cart) this.stands = new Stands(obj, props.hotdog_cart, cartPlaces(streets.furniture).map(([, x, z, yaw]) => [x, z, yaw]));
    for (const [x, z, yaw] of parking?.lamps ?? []) put('park_lamp', x, CURB_H, z, yaw); for (const ring of parking?.rings ?? []) this.collider.ring(ring);
    this.fair = new Fair(device, r, wb, pictured, obj, () => Fair.within(parking?.stops ?? []), this.collider, feet, [...Fair.standing(streets.trees.map(([x, z]) => [x, z, 0.3])), ...Fair.standing(streets.lamps.map(([x, z]) => [x, z, 0.18])), ...Fair.standing(streets.furniture.filter((f) => f[0] !== 'manhole').map((f) => [f[1], f[2], 0.35])), ...Fair.standing((parking?.lamps ?? []).map(([x, z]) => [x, z, 0.18]))]);
    // moving things get the slots at the end
    const worksFixed = obj.spare(WORKS_FIXED); this.interior = new Interior(obj); this.interior.navigator = new Navigator(device, r, data); this.trucks.reserve(); this.stands?.reserve(); this.serving = new Serving(obj, () => this.sim?.stalls ?? null, () => this.sim?.eateries ?? null); if (cn >= 0) this.lift.city = this.tower = new Tower(obj, cn, this.collider);
    this.vehicleModels = vehicles.map((v) => ({ model: obj.addModel(`vehicle.${v.id}`, v.lods, { lodDist: [16, 55].map((d) => d * Math.max(1, v.length / 9)), maxDist: v.length > 15 ? 2500 : 520, shadow: 150 }), v }));
    await rest(); const parkedCars = new Map<number, number>(); parking?.place(obj, (x, z, r) => this.collider.circle(x, z, r), (t) => { let id = parkedCars.get(t); const v = vehicles[t]; if (id === undefined && v) parkedCars.set(t, (id = obj.addModel(`parked.${v.id}`, [v.lods[v.lods.length - 1]!], { maxDist: 240, shadow: 0 }))); return id ?? -1; });
    await rest(); this.bodies = vehicles.map((v, t) => (SOLID.has(t) ? reliefOf(v.lods[1] ?? v.lods[0]!, v.width / 2, v.length / 2) : null));
    await rest(); const umbrella = obj.addModel('umbrella', umbrellaModel(), { lodDist: [9, 30], maxDist: 130, shadow: 90 });
    const shutOne = obj.addModel('umbrella_shut', shutUmbrella(), { lodDist: [7], maxDist: 45, shadow: 25 });
    const parcel = obj.addModel('parcel', parcelModel(), { lodDist: [9], maxDist: 110, shadow: 50 }), parcelSlots = obj.reserve(PARCEL_SLOTS); this.luggage = new Luggage(obj, obj.addModel('luggage', luggageModel(), { lodDist: [8], maxDist: 120, shadow: 40 }), obj.reserve(LUGGAGE_SLOTS)); this.groceries = new Groceries(obj, obj.addModel('grocery', groceryModel(), { lodDist: [7], maxDist: 80, shadow: 30 }), obj.reserve(GROCERY_SLOTS), groceryDoors(buildings)); this.tickets = new Tickets(obj, streets);
    this.vehicleSlots = obj.reserve(World.MAX_VEHICLES); const umbrellaSlots = obj.reserve(World.MAX_UMBRELLAS), helmets = helmetModels().map((l) => obj.addModel('helmet', l, { lodDist: [9, 30], maxDist: 90, shadow: 60 })), helmetSlots = obj.reserve(SEATS * helmets.length), cup = obj.addModel('cup', cupModel(), { lodDist: [6], maxDist: 45, shadow: 20 }), cupSlots = obj.reserve(CUPS), phones = obj.addModel('headphones', headphoneModel(), { lodDist: [5], maxDist: 48, shadow: 12 }), phoneSlots = obj.reserve(HEADPHONES), skates = obj.addModel('skate', skateModel(), { lodDist: [9], maxDist: 52, shadow: 14 }), skateSlots = obj.reserve(SKATES); this.roofBars.reserve(obj);
    const hand = { cigarette: obj.addModel('cigarette', cigaretteModel(), { lodDist: [3], maxDist: 42, shadow: 0 }), vape: obj.addModel('vape', vapeModel(), { lodDist: [3], maxDist: 42, shadow: 0 }), slots: obj.reserve(SMOKERS) }, spare = spareSlots(obj), worksMoving = obj.reserve(WORKS_MOVING); this.litter = new Litter(obj, obj.addModel('heap', heapModel(), { lodDist: [5], maxDist: 38, shadow: 6 }), obj.addModel('fly', flyModel(), { maxDist: 14, shadow: 0 }), obj.reserve(HEAPS + FLIES)); this.den = this.extras?.den() ?? null; this.busking = this.extras?.buskers() ?? null; patios?.spares(obj, knocked); if (sign?.cuts) { const n = LOOSE_SIGNS; knocked.cuts = new Pieces(obj, obj.loosePieces(n), obj.reserve(n)); this.cuts = knocked.cuts as Pieces; this.cuts.add(sign.cuts, hung, Float32Array.from(sign.tiles, (t) => t.x), Float32Array.from(sign.tiles, (t) => t.z), true); } await rest(); await obj.finish();
    if (DEVICE === 'phone') await step(0.9, 'Starting street life');
    const streetLife = async () => { const laid = await map.done; await rest(); return { laid, sim: await mod.createSim(streets, World.MAX_VEHICLES / MOST, World.MAX_PEDS / MOST, MOST, barred, laid?.sim, WORKS ? { seed: WORKS, heightAt: this.heightAt, more: this.extras?.spots(), tables: patios?.file.places.flatMap((p) => [p.x, p.z]), shun: [...PLACES.flatMap((p) => [p.x, p.z]), ...(this.metro?.doors ?? []).flatMap((d) => [d.x, d.z])], everywhere: WORKS_ASKED } : null) }; }, early = LEAN ? null : streetLife(); early?.catch(() => {}); // on a slow line the people themselves come last, and this takes half a second
    const people = await peopleP; if (people) {
      const { pictures } = people; await rest(); people.a.wardrobe = wardrobe(pack, people.a, people.wear); await rest();
      this.crowd = new Crowd(device, r, wb, people.a, pictures, World.MAX_PEDS + SEATS + BELOW, (winter, out) => (out & 63) > 40 ? people.a.people.map((p) => crewWeight(p.name, p.tags, winter, out & 63)) : suited(people.a.people, out, winter).map((w, k) => ((out === WHO.Rider || out === WHO.Officer) && !socketGrip(people.a.people[k]!, 'helmet') ? 0 : w)), false); await inTurns(this.crowd.embody(r)); r.prePasses.push(this.crowd.prePass); obj.giving = this.crowd.giving; await rest(); this.crowd.dusting.cover(this.buildings.buildings, streets); if (!LEAN) this.encounters = new Encounters(this.crowd, (id) => EncounterBody.fetch(device, r, wb, pack, id), mod.SEED);
      await rest(); if (this.rooms.near.roomA) { const { anim, meshes, base } = this.crowd; this.guests = new Guests(device, r.frame.buffer, { assets: people.a, anim, meshes, base, pictures }, this.rooms, this.city.shops, this.city.lobbies, records.buffer, () => r.images.depth); this.guests.onTexture = guestsTo; this.guests.solids = this.solids = new Solids(device, r.frame.buffer, this.rooms, this.city.shops, this.city.lobbies, records.buffer, pack); this.solids.free = () => this.late.idle; r.prePasses.push(this.guests.pass); }
      this.parcels = new Parcels(obj, parcel, parcelSlots);
      this.headphones = new Headphones(obj, phones, phoneSlots, LEAN ? 8 : HEADPHONES); this.skates = new Skates(obj, skates, skateSlots, LEAN ? 24 : SKATES); this.cups = new Cups(obj, cup, cupSlots); this.umbrellas = new Umbrellas(obj, umbrella, umbrellaSlots, World.MAX_UMBRELLAS);
      this.umbrellas.shut = shutOne; this.spare = new Spare(obj, spare); this.pastimes = new Pastimes(obj, hand.cigarette, hand.vape, hand.slots, (data, n) => this.fx.setSmokers(data, n)); this.pastimes.more = (data, n) => this.serving!.smoke(data, n); this.serving!.dry = () => this.fx.roof;
    } this.fleet = new Fleet(obj, this.vehicleSlots, World.MAX_VEHICLES, this.vehicleModels); this.finest = new Finest(obj, this.vehicleModels, this.fleet.kindOf);
    await rest(); if (this.crowd && people) { const { anim, meshes, base } = this.crowd; this.occupants = new Occupants(device, r.frame.buffer, { assets: people.a, anim, meshes, base, pictures: this.crowd.pictures }, vehicles, obj, () => r.images.depth); r.prePasses.push(this.occupants.pass); }
    const { laid, sim } = await (early ?? streetLife()); this.sim = sim; if (this.knocked && sim) { sim.strew(this.knocked.lying); this.knocked.onSeats = (x, z, r, gone) => sim.seats(x, z, r, gone); } if (sim) sim.takeover.solid = (x, z, r, y) => this.collider.bars(x, z, r, y); if (LEAN && this.sim) this.calmer(this.sim); if (this.sim?.works && this.crowd) this.works = new WorksView(obj, worksFixed, worksMoving, this.collider, this.sim.works, this.knocked); await rest(); if (this.sim?.far) { this.farTraffic = new FarTraffic(device, r, this.sim.far, wb.mats, vehicles, this.fleet.palettes); this.fleet.beyond = true; } await rest(); this.sim?.lowWires(this.extras?.file.low ?? []); if (this.metro) this.sim?.stairs(this.metro.climbs); { const rails = ['patio_rail', 'patio_box', 'patio_heater'].flatMap((k) => this.extras?.file.things[k] ?? []); this.sim?.nights?.avoid(rails); this.sim?.heaps?.avoid(rails); } if (this.den && this.sim?.wild) this.sim.wild.den.bins = this.den.bins; if (this.sim && this.crowd) this.sim.abstains = (id) => { const q = this.crowd!.twin(id); return !q || abstains(this.crowd!.assets.people[q.person]!); }; if (this.sim && this.crowd?.rides) this.riders = new Riders(this.sim.peds, World.MAX_VEHICLES, this.crowd, obj, helmets, helmetSlots);
    await rest(); if (this.sim?.entries) this.doorways = new Doorways(this.sim.entries, this.city.shops, fronts.shops, this.rooms, this.guests, doors, this.umbrellas); if (this.guests) this.guests.onVisitors = (a, b) => { walls.setParameter('visitA', a); walls.setParameter('visitB', b); };

    await rest(); await mod.noiseAhead(); this.fx = new mod.WeatherFx({ device, frame: r.frame.buffer, cityHeight, lampMap, depth: tex2D(device, 'noDepth', 4, 4, pc.PIXELFORMAT_DEPTH, { filter: false }), blur: tex2D(device, 'noBlur', 4, 4, pc.PIXELFORMAT_RGBA16F) });
    await rest(); this.fences?.attach(device, r, lampMap); await rest(); this.clear.attach(device, r, { lampMap, groundMap }, ...this.roofBars.glazed(marks, site.kinds), this.city.buildings); r.onTargets = (q) => { this.fx.setDepth(q.depth); if (q.blur) this.fx.setBlur(q.blur); this.clear.setDepth(q.depth); this.extras?.setDepth(q.depth); this.farTraffic?.setDepth(q.depth); this.fences?.setDepth(q.depth); this.guests?.resize(q.depth.width, q.depth.height); this.occupants?.resize(q.depth.width, q.depth.height); }; r.fxLayer.addMeshInstances([...this.clear.air, ...(this.extras?.air ?? []), ...(this.fences?.air ?? []), ...this.fx.meshInstances]); r.fxPrePasses.push(...this.fx.passes); const vents = [...this.ground.vents, ...roof.vents, ...(this.extras?.vents ?? [])]; this.fx.setVents(vents); this.trucks!.onSteam = (p) => this.fx.setVents([...vents, ...p]);
    await rest(); try { this.lake = new mod.Lake(device, r, streets, laid?.lake, landP); await this.lake.land.ready; } catch (err) { console.warn('the lake was left out:', err); }
    await rest(); await this.nature.build(pack, r, this.sim); if (this.nature.critters) this.nature.critters.shine = this.shine; this.chopper = new NewsChopper(device, r, () => new Heights(this.buildings.buildings));
    this.setSeason(Season.Summer); this.unload(); if (LEAN) for (const id in props) props[id as PropId]!.lods = [];
    pack.rest(); await step(0.93, 'Switching on the lights', 'objects'); if (LEAN) sweep();
  }

  /** Names and places of all landmarks. */ plans: readonly Plan[] = [];
  /** The landmarks that were built here, for `openStairs`. */ private standing: Seen[] = [];
  /** Lets the visitor onto the stairs and terraces of the landmarks. Until then, and if it fails, their outlines keep everybody out. */
  async openStairs(): Promise<void> { const now = this.standing; this.standing = []; this.collider.holds = await fetchFootholds(now); }

  /** On phones half as many cars drive, and every second parking place stays empty. There is room for as many vehicles as before, because streetcars, trains and bicycles need it. */
  private calmer({ far, parked: p }: SimLike): void { if (far) far.share = 0.5; if (p) for (let i = 0; i < p.count; i++) if ((i * 0.6180339887) % 1 < 0.5) p.bar(p.x[i]!, p.z[i]!, 0.5); }

  /** Walls and ground are on the graphics chip, and nobody else reads their shapes. Phones let go of them at once. */
  private uploaded(): void { this.city.chunks = []; Object.assign(this.ground, { vertices: new Float32Array(0), indices: new Uint32Array(0), segs: new ArrayBuffer(0), segCells: new Uint32Array(0), segIdx: new Uint32Array(0) }); }
  /** The arrays that everything was made of are on the graphics chip now, hundreds of megabytes of them. What stays: outlines for the collisions, and what is under a point. */
  private unload(): void {
    const none = new ArrayBuffer(0); this.uploaded(); Object.assign(this.city, { walls: none, bldg: none }); Object.assign(this.ground, { marks: none, markCount: 0 });
    for (const { v } of this.vehicleModels) v.lods = []; this.crowd?.unload();
    if (LEAN) for (const { definition: d } of this.renderer.device.shaders as unknown as { definition: { vshader?: string; fshader?: string } }[]) d.vshader = d.fshader = undefined; // compiled long ago
  }

  /** As many as the visitor may ask for: MOST times the usual number. */ static readonly MAX_VEHICLES = (LEAN ? 240 : 520) * MOST; static readonly MAX_PEDS = (LEAN ? 130 : 640) * MOST; static readonly MAX_UMBRELLAS = World.MAX_PEDS;
  vehicleModels: { model: number; v: PackedVehicle }[] = [];
  vehicleSlots = 0;
  signalSlots: { slot: number; node: number; edge: number }[] = [];
  pedSignals: { slot: number; node: number; edge: number }[] = [];

  feet(x: number, z: number): number { const k = this.ground.kindAt(x, z); return k === K.Road ? 0 : CURB_H + landAt(x, z); }

  /** Which of the signalled crossings `lit` a pedestrian head at (x, z) looking along yaw belongs to. */
  private crossingAt(lit: StreetsFile['walkEdges'], x: number, z: number, yaw: number): { node: number; edge: number } {
    const s = this.streets, hx = -Math.sin(yaw), hz = -Math.cos(yaw); let best = { node: -1, edge: -1 }, bd = 9;
    for (const e of lit) {
      const a = s.walkNodes[e.a]!, b = s.walkNodes[e.b]!; if (Math.abs(a.x - x) > 40 || Math.abs(a.z - z) > 40) continue;
      const L = Math.hypot(b.x - a.x, b.z - a.z) || 1, al = Math.abs(((b.x - a.x) * hx + (b.z - a.z) * hz) / L), d = Math.min(Math.hypot(a.x - x, a.z - z), Math.hypot(b.x - x, b.z - z)) + (1 - al) * 8;
      if (d < bd) { bd = d; best = { node: e.node!, edge: e.edge! }; }
    }
    return best;
  }

  patios: Patios | null = null; readonly roofBars = new RoofBars(); /** Below the Gardiner. */ private readonly skaters = new BentwayPeople(() => this.crowd?.tilt ?? null); /** City Hall, Lake Devo. */ private readonly rinks = new RinkPeople(() => this.crowd?.tilt ?? null);
  setSeason(s: number): void { if (s === this.season) return; this.season = s; for (const q of this.seasonal) this.objects.setHidden(q.model, s === Season.Winter && !q.evergreen); this.crowd?.redress(); this.extras?.season(s); this.parking?.season(s === Season.Winter); }

  /** Large pictures that come after the first view. */ readonly late = new Late();
  lake: InstanceType<typeof mod.Lake> | null = null; sim: SimLike | null = null; fleet!: Fleet; crowd: Crowd | null = null; private readonly company = new Company(); private umbrellas: Umbrellas | null = null; private riders: Riders | null = null; private cups: Cups | null = null; private headphones: Headphones | null = null; private skates: Skates | null = null;
  /** Everybody who drives beyond the streets around the camera. */ farTraffic: FarTraffic | null = null;
  /** Where the street is dug up, see app/works.ts. */ private works: WorksView | null = null;
  private visits!: Visits; private wintry!: Seasonal; fair: Fair | null = null; private flags: Flags | null = null; private farTrees: FarTrees | null = null; private leafFall: LeafFall | null = null; private trucks: Trucks | null = null; private stands: Stands | null = null; private serving: Serving | null = null; private parcels: Parcels | null = null; private luggage: Luggage | null = null; private groceries: Groceries | null = null; /** Those who look up at the board of the station. */ private readonly readers = new Uint32Array(8); private litter: Litter | null = null; private spare: Spare | null = null; private tickets: Tickets | null = null; chopper: NewsChopper | null = null; private doorways: Doorways | null = null; private pastimes: Pastimes | null = null;
  /** Animals and plants, see app/nature.ts. */ nature!: Nature; /** The bin with the raccoon, and what makes its eyes shine. */ private den: DenView | null = null; private busking: BuskerThings | null = null; private shine!: Shine;
  /** What runs below the street, see app/metro.ts. */ metro: Metro | null = null;
  private signalTimer = 0; private night = 0; /** Rare encounters, see world/encounters.ts. */ encounters: Encounters | null = null;

  /** Everything that moves, then culling and uploads. `dt` = 0 freezes the world for a picture. */
  /** Puts everybody in the streets round the place where the visitor begins, in stretches, so that the first frame does not have to. */
  async people(env: EnvState, cam: { x: number; y: number; z: number; yaw: number; pitch: number; walking: boolean }): Promise<void> { this.greet(cam); await this.sim?.prepare(cam, env); }
  /** Nobody brakes for somebody on a roof, or below the street. */
  private greet(cam: { x: number; y: number; z: number; walking: boolean }): void { const up = cam.walking && (this.collider.sky?.up(cam.x, cam.z, cam.y - 1.6) ?? false); if (cam.walking && (up || cam.y < 2.45) && !(this.metro?.under && cam.y < 0.9)) this.sim?.setPlayer(cam.x, cam.z, up && cam.y > 4); else this.sim?.setPlayer(1e6, 1e6); }
  update(env: EnvState, dt: number, cam: { x: number; y: number; z: number; yaw: number; pitch: number; walking: boolean; /** At the wheel: other vehicles are met as boxes there, not as things to climb on. */ driving?: boolean }, lodScale: number): void {
    this.setSeason(env.season); this.night = env.night; const r = this.renderer, s = this.sim;
    if (s) {
      if (dt > 0) { this.greet(cam); s.update(dt, cam, env); this.metro?.move(dt, env.hour, cam); }
      this.encounters?.step(s as unknown as Town, env, dt, cam);
      if (cam.walking) { this.solidCars(s.vehicles, cam); this.trucks?.solid(this.collider.movers, cam); this.stands?.solid(this.collider.movers, cam); this.knocked?.solid(this.collider.movers, cam); const to = this.carry?.(dt); if (to) { cam.x = to.x; cam.y = to.y; cam.z = to.z; cam.yaw = to.yaw; } } else if (cam.driving) { this.collider.movers.length = 0; this.trucks?.solid(this.collider.movers, cam); this.stands?.solid(this.collider.movers, cam); }
      if (this.riders) this.riders.others = this.tower?.rooms || this.tower?.foot ? (o, n, end) => (this.tower!.rooms ? guestsUpThere(o, n, end, env.hour, env.time) : guestsBelow(o, n, end, env.hour)) : (o, n, end) => this.rinks.people(o, this.skaters.people(o, this.roofBars.people(o, this.metro?.folk ? this.metro.people(o, n, end) : n, end, env, cam, lodScale), end, env, cam, lodScale), end, env, cam, lodScale); if (this.riders && this.tower) { const rest = this.riders.others!; this.riders.others = (o, n, end) => this.tower!.people(o, rest(o, n, end), end, cam, lodScale); } if (this.crowd) this.crowd.side = (this.metro?.renderer.metro.state ?? 0) === 2 ? -1 : 0;
      this.fair?.cars(s.vehicles); this.riders?.update(s.vehicles, s.peds.count, cam, lodScale, dt, env.temperature < 14); this.fleet.update(s.vehicles, cam, env, this.riders); this.finest?.update(dt, s.own, this.fleet.find, cam); if ((this.signalTimer -= dt) < 0) { this.signalTimer = 0.15; this.signals(cam); }
    }
    if (this.knocked?.groups.length) this.knocked.update(dt, s?.vehicles ?? null, s?.own.list.find((o) => o.driven)?.id ?? -1, cam, this.unseen);
    this.trucks?.update(env, dt, cam); this.stands?.update(); this.metro?.place(dt, cam); if (s) this.farTraffic?.update(dt, lodScale, s.vehicles, cam); /* knows by then whether one is below ground */ r.update(env, dt); this.metro?.show(cam); this.fences?.update(cam); this.extras?.near(cam); this.clear.update(); if (this.fleet) { this.works?.light(this.fleet, env, cam); this.trucks?.lamps(this.fleet, env.night, cam); this.stands?.lamps(this.fleet, env.night, cam); let lamps = this.fleet.lightCount; lamps = this.tower?.burn(this.fleet.lights, lamps, cam, this.night) ?? lamps; lamps = this.roofBars.burn(this.fleet.lights, lamps, cam, env); lamps = this.underpass?.burn(this.fleet.lights, lamps, cam.x, cam.z, this.night) ?? lamps; r.setDynamicLights(this.fleet.lights, this.fair?.burn(this.fleet.lights, lamps, cam.x, cam.z, env.night) ?? lamps); r.setBoxes(this.fleet.boxes, this.fleet.boxCount); }
    if (s && this.crowd) { this.serving?.ready(s.peds, this.crowd, cam); if (s.hall) for (let k = 0, n = s.hall.readers(this.readers); k < n; k++) this.crowd.gestures.ask(this.readers[k]!, ASK.Look, s.hall.board); this.works?.before(s.peds, this.crowd, env, dt, cam); this.crowd.gestures.air = env; this.crowd.dusting.snow = env.snow; if (s.nights) for (const q of s.nights.waves) if (q.t < 2.6) this.crowd.gestures.ask(q.id, ASK.Wave, q.at); for (const q of s.scolding ?? []) this.crowd.gestures.ask(q.id, ASK.Scold, q.at); this.crowd.air(env.season === Season.Winter ? Math.min(env.temperature, 5) : env.temperature, mild(env.temperature, env.rain, env.wet, env.hour)); this.spare?.before(s.peds, this.crowd); this.company.before(s.peds, (id, kind, at) => { this.crowd!.gestures.ask(id, kind, at); }, cam); this.crowd.update(this.fair?.people(this.riders?.view ?? s.peds, env, cam, World.MAX_PEDS + SEATS) ?? s.peds, env.time, dt, cam, r.planes, lodScale, r.cascades, env.season === Season.Winter || env.temperature < 6); this.umbrellas?.update(s.peds, this.crowd); this.riders?.helmets(); if (this.riders) this.roofBars.drinks(this.objects, this.riders.view, this.crowd); this.cups?.update(s.peds, this.crowd); this.headphones?.update(s.peds, this.crowd, cam); this.skates?.update(this.riders?.view ?? s.peds, this.crowd, cam); this.serving?.update(s.peds, this.crowd, cam, env.season === Season.Winter || env.temperature < 6); this.pastimes?.update(s.peds, this.crowd, cam); this.encounters?.draw(cam, r.planes, lodScale, r.cascades); if (this.spare) { this.spare.press ??= this.nature.turf ? (l) => this.nature.turf!.press(l) : null; this.spare.update(s.peds, this.crowd, cam, s); } }
    if (s && this.crowd) this.works?.after(s.peds, this.crowd, cam);
    if (s && this.crowd) this.occupants?.update(s.vehicles, this.fleet.slot, s.peds, this.crowd, cam, r.planes, lodScale, dt, env.hour, env.season);
    if (s?.heaps) this.litter?.update(s.heaps, env, cam); if (this.crowd) { this.parcels?.update(this.crowd, s); this.luggage?.update(s?.peds ?? null, dt); this.groceries?.update(s?.peds ?? null, this.crowd, cam); } if (s) this.tickets?.update(s.vehicles, cam, env.hour, dt); this.doorways?.update(this.crowd);
    this.shine.set(this.fleet.lights, this.fleet.lightCount, env.night); this.nature.update(env, dt, cam, lodScale, s, this.lake, this.crowd); if (s?.wild) this.den?.update(s.wild.den); if (s) this.busking?.update(s.peds, dt); this.chopper?.update(env, cam, s?.vehicles ?? null);
    this.patios?.update(env, this.objects); this.wintry.update(env.day); this.roofBars.update(env, this.objects); this.trim.update(cam); this.farTrees?.update(cam, r.planes, lodScale, env.season); this.leafFall?.update(cam, env); this.flags?.update(cam, r.planes, lodScale, r.cascades); this.rooms.limit = lodScale > 1.4 ? 0 : lodScale > 1.1 ? 6 : lodScale > 1 ? 10 : 14; /* rungs 0 to 2 of quality.ts, 3 and 4, 5, from 6 on */ this.rooms.update(cam.x, cam.z); if (!LEAN) this.late.hold(this.rooms.hungry); this.solids?.update(cam, r.planes, dt, env.hour); this.guests?.update(cam, r.planes, env.time, dt, env.hour, env.day); this.visits.update(cam, r.planes, lodScale, r.cascades); this.fair?.update(env, cam, r.planes, lodScale, r.cascades); this.objects.update(cam, r.planes, lodScale, r.cascades); this.lake?.update(env, dt, cam); this.interior?.dry(this.fx.roof); this.fx.update(env, dt, cam);
  }

  /** What is around whoever drives. */ interior: Interior | null = null; /** Their vehicle, seen from outside. */ finest: Finest | null = null;
  /** Bikes of the bike share in their docks, for whoever wants to ride one (src/drive). */ readonly docked: Docked[] = [];
  private dock(slot: number, electric: boolean, x: number, z: number, yaw: number, from: [number, number]): void {
    if (slot < 0) return; const o = this.objects, to = this.collider.mark(), y = o.floats[slot * 16 + 1]!; this.docked.push({ x, z, yaw, kind: electric ? 'ebike' : 'share', away: (on) => { const f = o.floats; f[slot * 16 + 1] = f[slot * 16 + 5] = on ? -100 : y; o.poke(slot); this.collider.stow(from, to, on); } });
  }
  /** What vehicles are to somebody on foot, by type. */ private bodies: (Relief | null)[] = [];
  /** Called when the vehicles have moved: takes along whoever stands on one, and says where they are then. */ carry: ((dt: number) => { x: number; y: number; z: number; yaw: number } | null) | null = null;
  private solidCars(v: VehicleState, cam: { x: number; z: number }): void {
    const out = this.collider.movers; out.length = 0;
    for (let i = 0; i < v.count; i++) { const x = v.x[i]!, z = v.z[i]!, shape = this.bodies[v.type[i]!]; if (!shape || (x - cam.x) ** 2 + (z - cam.z) ** 2 > 324) continue; const yaw = v.yaw[i]!; out.push({ shape, id: v.id[i]!, x, y: v.y[i]!, z, yaw, c: Math.cos(yaw), s: Math.sin(yaw), size: 1 }); }
  }

  /** Lamps of the traffic lights near the camera. */
  private signals(cam: { x: number; z: number }): void {
    const f = this.objects.floats, u = this.objects.uints, s = this.sim!, set = (slot: number, bits: number) => { const o = slot * 16 + 13; if (u[o] !== bits) { u[o] = bits; this.objects.poke(slot); } }, far = (slot: number) => Math.abs(f[slot * 16]! - cam.x) > 420 || Math.abs(f[slot * 16 + 2]! - cam.z) > 420;
    const quick = Math.floor(performance.now() / 210) & 1; // while the other side waits, green flashes quickly: the advance green of Ontario
    for (const q of this.signalSlots) if (!far(q.slot)) set(q.slot, [64, 128, 256, quick ? 256 : 0][s.signalAt(q.node, q.edge)]!);
    const blink = Math.floor(performance.now() / 500) & 1; for (const q of this.pedSignals) if (!far(q.slot)) { const k = q.node < 0 ? 0 : s.walkAt(q.node, q.edge); set(q.slot, k === 2 ? 512 : k === 1 ? (blink ? 1024 : 0) : 1024); }
  }

  counts(): { people: number; vehicles: number; triangles: number; draws: number } {
    return { people: this.sim?.peds.count ?? 0, vehicles: this.sim?.vehicles.count ?? 0, triangles: this.objects.stats.triangles + this.trim.triangles + this.staticTriangles, draws: (this.renderer.app.stats as unknown as { drawCalls?: { total: number } }).drawCalls?.total ?? 0 };
  }
  private staticTriangles = 0;
}

/** The part of CitySim the world uses. */
export interface SimLike {
  /** Does nobody see that place? From `near` metres on, from `far` in any case. */ readonly ctx: { hidden(x: number, z: number, near: number, far: number): boolean };
  /** Traffic beyond the streets around the camera. */ readonly far?: Far; /** Who is parked. */ readonly parked: Pick<Parked, 'count' | 'x' | 'z' | 'yaw' | 'type' | 'bar' | 'n' | 'shown'>; /** What the visitor drives. */ readonly own: Owned; /** How cars change hands. */ readonly takeover: Pick<Takeover, 'solid' | 'can' | 'hail' | 'calls' | 'loosen' | 'forget'>; relieve(id: number): Own | null; /** The visitor has just bumped into this one. */ offend(id: number): void;
  prepare(cam: { x: number; y: number; z: number; yaw: number; pitch: number }, env: EnvState): Promise<void>;
  readonly vehicles: VehicleState; readonly peds: PedState; readonly events: { kind: string; x: number; z: number }[];
  signalAt(node: number, edge: number): 0 | 1 | 2 | 3; walkAt(node: number, edge: number): 0 | 1 | 2;
  update(dt: number, cam: { x: number; y: number; z: number; yaw: number }, env: EnvState): void; setPlayer(x: number, z: number, high?: boolean): void;
  /** Shop doors that stand open for somebody. */ readonly entries?: Entries | null; /** Hot dog carts and who works and buys there. */ readonly stalls?: Stalls; /** Well-known places to eat, their lines and guests. */ readonly eateries?: Eateries; readonly works?: Works | null; /** Animals, among them the raccoon in a bin. */ readonly wild: { readonly den: Den } | null;
  /** Blankets on the grass, see RUG in sim/spare.ts. */ readonly rugs: Float32Array; onRug(k: number): boolean;
  /** Bridges under which the streetcars' wire hangs lower. */ lowWires(low: readonly (readonly number[])[]): void;
  /** What a car has knocked over and lies in people's way: x, z, radius, height of each. */ strew(list: readonly number[]): void; /** Chairs that were knocked over, or stand again. */ seats(x: number, z: number, r: number, gone: boolean): void;
  /** Stairs that people go down and come up. */ stairs(list: readonly Stair[]): void;
  /** People in the hall of the station. */ readonly hall?: Pick<GreatHall, 'readers' | 'board'>;
  /** Who is angry at the way the visitor drives. */ readonly scolding?: readonly { id: number; at: [number, number, number] }[];
  /** Who waves goodbye outside a club. */ readonly nights?: { avoid(things: readonly (readonly number[])[]): void; readonly waves: readonly { id: number; at: [number, number, number]; t: number }[] } | null; /** What dogs leave behind. */ readonly heaps?: Heaps;
  /** How many are out, see CitySim.dose. */ dose(busy: number, folks: number, cars: number, people: number, now: boolean): void;
  /** Who stays out of bars, see wardrobe.ts. */ abstains: ((id: number) => boolean) | null;
  /** Called when the clock was moved and everybody outside is about to be exchanged. */ onChange: (() => void) | null;
}
