/** Thin helpers over PlayCanvas' WebGPU layer: kernels (compute shaders), textures, storage buffers. */
import { rest } from '../shared/breathe.ts';
import * as pc from 'playcanvas';
import { LEAN } from '../shared/device.ts';
import { named } from './ahead.ts';

export type ParamValue = pc.Texture | pc.TextureView | pc.StorageBuffer | number | number[] | Float32Array | Uint32Array | Int32Array;

const includes = new Map<string, string>();
/** Make a WGSL chunk available to every kernel and material as `#include "name"`. */
export function registerChunk(name: string, code: string): void { includes.set(name, code); }
export const wgslIncludes = (): Map<string, string> => includes;

/** Expand #include "x" ourselves so ShaderMaterials and kernels share one mechanism (each chunk is included once). */
export function assemble(code: string): string {
  const seen = new Set<string>();
  const expand = (src: string): string =>
    src.replace(/^[ \t]*#include\s+"([\w./-]+)"[ \t]*$/gm, (_, n: string) => {
      if (seen.has(n)) return '';
      seen.add(n);
      const c = includes.get(n);
      if (c === undefined) throw new Error(`WGSL chunk "${n}" is not registered`);
      return expand(c);
    });
  const out = expand(code), noise = includes.get('vnoise'), all = noise && !seen.has('vnoise') && /\b(?:vnoise|fbm2)\(/.test(out) ? `${noise}\n${out}` : out;
  return LEAN ? all.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/\n(?:[ \t]*\n)+/g, '\n').replace(/\n[ \t]+/g, '\n ') : all; // (a hundred programs, and the engine keeps every text; what stood at the left edge stays there, some look for it)
}

export class Kernel {
  readonly compute: pc.Compute;
  constructor(readonly device: pc.GraphicsDevice, readonly name: string, code: string, defines: Record<string, string | number | boolean> = {}) {
    const cdefines = new Map<string, string>();
    for (const k in defines) if (defines[k] !== false) cdefines.set(k, defines[k] === true ? '' : String(defines[k]));
    const shader = new pc.Shader(device, { name, shaderLanguage: pc.SHADERLANGUAGE_WGSL, cshader: assemble(code), cdefines } as any);
    this.compute = named(name, () => new pc.Compute(device, shader, name));
  }
  set(p: Record<string, ParamValue>): this {
    for (const k in p) this.compute.setParameter(k, p[k] as any);
    return this;
  }
  /** Dispatch enough workgroups to cover w × h invocations. */
  threads(w: number, h = 1, d = 1): this { (this.compute as any).setupDispatchThreads(w, h, d); return this; }
  groups(x: number, y = 1, z = 1): this { this.compute.setupDispatch(x, y, z); return this; }
}

const ahead = new Map<string, Kernel>();
/** Asks for a compute program long before there is anything for it to work on, see app/cast.ts. */
export const kernelAhead = (device: pc.GraphicsDevice, name: string, code: string): void => { ahead.set(name, new Kernel(device, name, code)); };
/** The one that was asked for ahead, once, or else a new one. */
export function kernelOf(device: pc.GraphicsDevice, name: string, code: string): Kernel { const k = ahead.get(name); ahead.delete(name); return k ?? new Kernel(device, name, code); }

/** A frame pass that runs kernels in order. `prepare` runs just before, for per-frame parameters; it may also say which of them are to run. */
export class KernelPass extends pc.FramePass {
  private list: pc.Compute[];
  constructor(device: pc.GraphicsDevice, name: string, public kernels: Kernel[], public prepare?: () => void | boolean | Kernel[]) {
    super(device);
    this.name = name;
    this.list = kernels.map((k) => k.compute);
  }
  override execute(): void {
    const run = this.prepare?.(); if (run === false) return;
    this.device.computeDispatch(Array.isArray(run) ? run.map((k) => k.compute) : this.list, this.name);
  }
}

export interface TexOpts { storage?: boolean; mips?: boolean; filter?: boolean; wrap?: boolean; layers?: number; srgb?: boolean; aniso?: number; /** what is in it, all of it: see `filled` */ px?: ArrayBufferView }
export function tex2D(device: pc.GraphicsDevice, name: string, w: number, h: number, format: number, o: TexOpts = {}): pc.Texture {
  const filter = o.filter ?? true;
  return new pc.Texture(device, {
    name, width: Math.max(1, w), height: Math.max(1, h), format,
    mipmaps: o.mips ?? false,
    minFilter: filter ? (o.mips ? pc.FILTER_LINEAR_MIPMAP_LINEAR : pc.FILTER_LINEAR) : pc.FILTER_NEAREST,
    magFilter: filter ? pc.FILTER_LINEAR : pc.FILTER_NEAREST,
    addressU: o.wrap ? pc.ADDRESS_REPEAT : pc.ADDRESS_CLAMP_TO_EDGE,
    addressV: o.wrap ? pc.ADDRESS_REPEAT : pc.ADDRESS_CLAMP_TO_EDGE,
    storage: o.storage ?? false,
    anisotropy: o.aniso ?? 1,
    ...(o.layers ? { arrayLength: o.layers } : {}), ...(o.px ? { levels: [o.px] } : {}),
  } as any);
}

/** The engine keeps a copy of every picture in main memory, for the case that the graphics chip is lost; this page starts anew then (see main.ts). Call it once a picture is final: a later lock() begins with an empty one. */
export function letGo(t: pc.Texture): pc.Texture { t.setReleaseSourceAfterUpload(); return t; }

/**
 * Frees large arrays that have gone to the graphics chip, at once. To drop them is not enough: the browser collects them when it sees fit, often not at all while the city is loaded, and hundreds of
 * megabytes lie about at the very moment when the page needs most. Only for arrays with a buffer of their own that nobody reads again: they are empty afterwards.
 */
export function spent(...all: (ArrayBufferView | ArrayBufferLike)[]): void { for (const a of all) { const b = ArrayBuffer.isView(a) ? a.buffer : a; if (b instanceof ArrayBuffer && b.byteLength) b.transfer?.(0); } }

/** A final picture from numbers that are there already. They go straight to the chip; lock() would make a copy as large as the picture first. */
export function filled(device: pc.GraphicsDevice, name: string, w: number, h: number, format: number, px: ArrayBufferView, o: TexOpts = {}): pc.Texture { return letGo(tex2D(device, name, w, h, format, { ...o, px })); }

export function storage(device: pc.GraphicsDevice, data: ArrayBufferView | number, extraUsage = 0): pc.StorageBuffer {
  const bytes = typeof data === 'number' ? data : data.byteLength;
  const b = new pc.StorageBuffer(device, Math.max(16, Math.ceil(bytes / 16) * 16), pc.BUFFERUSAGE_COPY_DST | extraUsage);
  if (typeof data !== 'number') upload(b, data);
  return b;
}
/** The same for a large one, in pieces: to hand over ten or twenty megabytes takes a few milliseconds, but more than a tenth of a second while the graphics chip has much else to do. */
export async function stored(device: pc.GraphicsDevice, data: ArrayBuffer): Promise<pc.StorageBuffer> {
  const b = storage(device, data.byteLength), all = new Uint8Array(data), PIECE = 2 ** 22; for (let o = 0; o < all.length; o += PIECE) { await rest(); upload(b, all.subarray(o, o + PIECE), o); } return b;
}
/** Write a typed array (or part of it, in elements) into a storage buffer. */
export function upload(b: pc.StorageBuffer, data: ArrayBufferView, byteOffset = 0, elements?: number): void {
  const n = elements ?? (data as any).length;
  if (n > 0) b.write(byteOffset, data as any, 0, n);
}
/** What is left of a shader where none of its switches is on. */
export const bare = (wgsl: string): string => { const on: boolean[] = []; return wgsl.split('\n').filter((l) => { const m = /^\s*#(ifdef|ifndef|if|else|endif)\b/.exec(l)?.[1]; if (!m) return on.every(Boolean); if (m === 'endif') on.pop(); else if (m === 'else') on.push(!on.pop()); else on.push(m === 'ifndef'); return false; }).join('\n'); };
