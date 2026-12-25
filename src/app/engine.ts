/** Creates the WebGPU device, the PlayCanvas app and the main camera. */
import * as pc from 'playcanvas';
import { computeAhead } from '../render/ahead.ts';
import { floatMaps } from '../render/floatmap.ts';
import { preprocessOnce } from '../render/preprocess.ts';
import { decideEasy, easy } from '../shared/easy.ts';
import { sweep } from '../shared/room.ts';

export class NoWebGpu extends Error {}

export interface Engine { /** Maker and family of the graphics chip, as far as the browser tells. */ chip: { vendor: string; kind: string }; app: pc.AppBase; device: pc.GraphicsDevice; camera: pc.Entity; /** Waits until all compute programs are compiled. Before the first frame. */ compiled(): Promise<void>; /** Cap the number of output pixels. */ setPixels(max: number): void; /** Draw only every n-th refresh of the screen. */ setDivisor(n: number): void; /** When the screen refreshes for the frame in work (ms). Steadier than the moment the script gets to run. */ stamp(): number }

/** Degrees from the bottom of the picture to the top; on a phone or a tablet also the least and the most from its left to its right. */
const SIGHT = 62, SLIT = 42, WIDE = 92;
/** A phone held upright would look at the city through a slit, so there one sees further up and down. Lying down it is so wide that people at its edges would be drawn out, and everything on it small. */
export const sight = (touch: boolean): number => { const up = (across: number) => (Math.atan((Math.tan((across * Math.PI) / 360) * innerHeight) / Math.max(1, innerWidth)) * 360) / Math.PI; return touch ? Math.max(up(SLIT), Math.min(up(WIDE), SIGHT)) : SIGHT; };

export async function createEngine(canvas: HTMLCanvasElement, maxPixels: number): Promise<Engine> {
  const asked = (navigator as { gpu?: GPU }).gpu?.requestAdapter({ powerPreference: 'high-performance' }); sweep(); // after a reload the answer takes 50 to 200 ms: the chip has to let go of the old page's pictures first
  const adapter = await asked, info = adapter?.info;
  if (!adapter) throw new NoWebGpu('This browser has no WebGPU adapter');
  decideEasy(info?.vendor ?? '', `${info?.architecture ?? ''} ${info?.description ?? ''}`); preprocessOnce();
  const device = await pc.createGraphicsDevice(canvas, { deviceTypes: [pc.DEVICETYPE_WEBGPU], antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' } as any);
  if (!(device as any).isWebGPU) throw new NoWebGpu('PlayCanvas could not create a WebGPU device');
  floatMaps(device); setResolution(device, maxPixels); const compiled = computeAhead(device);
  const o = new pc.AppOptions();
  o.graphicsDevice = device;
  o.componentSystems = [pc.CameraComponentSystem];
  o.resourceHandlers = [];
  const app = new pc.AppBase(canvas);
  app.init(o);
  app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  app.scene.skyboxIntensity = 0;
  const camera = new pc.Entity('player camera');
  const touch = matchMedia('(pointer: coarse)').matches; camera.addComponent('camera', { fov: sight(touch), nearClip: 0.08, farClip: 12000, clearColor: new pc.Color(0, 0, 0, 0), layers: [] });
  camera.camera!.reverseZ = true;
  (camera.camera as any).setShaderPass('GBuffer');
  app.root.addChild(camera);
  const fit = () => { setResolution(device, maxPixels); app.resizeCanvas(); camera.camera!.fov = sight(touch); };
  let stale = false; window.addEventListener('resize', () => { stale = true; }); // a new size empties the canvas, so it waits for the next frame
  // skipped refreshes cost nothing: neither the city nor the picture moves on
  let divisor = 1, beat = 0, stamp = 0, drawn = 0; const tick = app.tick; app.tick = (t?: number, xr?: unknown) => { stamp = t ?? performance.now(); if (stale) { stale = false; fit(); } else if (divisor > 1 && ++beat % divisor && !(easy() && stamp - drawn > 27)) { // (a refresh that comes late by itself is not left out as well: that made 20 pictures a second out of 30)
      (app as unknown as { requestAnimationFrame(): void }).requestAnimationFrame(); return; } drawn = stamp; beat = 0; (tick as (t?: number, xr?: unknown) => void)(t, xr); };
  const chip = { vendor: info?.vendor ?? '', kind: `${info?.architecture ?? ''} ${info?.description ?? ''}${(info as { isFallbackAdapter?: boolean } | undefined)?.isFallbackAdapter ? ' software' : ''}` };
  return { chip, app, device, camera, compiled, stamp: () => stamp, setDivisor: (n) => { divisor = n; }, setPixels: (m) => { if (m !== maxPixels) { maxPixels = m; fit(); } } };
}

/** The canvas has the pixels of the screen, up to a limit; how many of them are really worked out is up to the renderer. */
function setResolution(device: pc.GraphicsDevice, maxPixels: number): void {
  const w = window.innerWidth, h = window.innerHeight, dpr = window.devicePixelRatio || 1;
  device.maxPixelRatio = Math.min(dpr, Math.sqrt(maxPixels / Math.max(1, w * h)));
}
