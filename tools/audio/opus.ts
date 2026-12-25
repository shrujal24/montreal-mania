/** Writes Ogg Opus with the encoder that every Chrome has, so that nothing has to be installed. */
import { launch } from '../lib/browser.ts';
import { RATE, type Take } from './dsp.ts';

const CRC = Uint32Array.from({ length: 256 }, (_, i) => { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; return r >>> 0; });
/** One page with whole packets. */
function pageOf(packets: Uint8Array[], granule: number, seq: number, flags: number): Uint8Array {
  const lace = packets.flatMap((p) => [...Array<number>(Math.floor(p.length / 255)).fill(255), p.length % 255]), body = packets.reduce((n, p) => n + p.length, 0), out = new Uint8Array(27 + lace.length + body), d = new DataView(out.buffer);
  out.set(new TextEncoder().encode('OggS')); out[5] = flags; d.setBigUint64(6, BigInt(granule), true); d.setUint32(14, 514, true); d.setUint32(18, seq, true); out[26] = lace.length; out.set(lace, 27); let at = 27 + lace.length; for (const p of packets) { out.set(p, at); at += p.length; }
  let c = 0; for (const b of out) c = ((c << 8) ^ CRC[((c >>> 24) ^ b) & 255]!) >>> 0; d.setUint32(22, c, true); return out;
}
/** Returns the size of the file. */
export async function encodeOpus(file: string, t: Take, kbps: number): Promise<number> {
  const n = t[0]!.length, c = t.length, flat = new Float32Array(n * c); t.forEach((x, k) => flat.set(x, k * n));
  const server = Bun.serve({ port: 0, fetch: (q) => new Response(q.url.endsWith('/pcm') ? flat.buffer : '<!doctype html>', { headers: { 'content-type': q.url.endsWith('/pcm') ? 'application/octet-stream' : 'text/html' } }) }), { page, close } = await launch({ width: 200, height: 200 });
  try {
    await page.goto(`http://localhost:${server.port}/`); const got = await page.evaluate(async (c, n, rate, bitrate) => {
      const x = new Float32Array(await (await fetch('/pcm')).arrayBuffer()), out: Uint8Array[] = []; let head: Uint8Array | undefined, bad = '';
      const e = new AudioEncoder({ output: (k, m) => { const b = new Uint8Array(k.byteLength); k.copyTo(b); out.push(b); const d = m?.decoderConfig?.description; if (d) head = new Uint8Array(d instanceof ArrayBuffer ? d.slice(0) : (d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteOffset + (d as ArrayBufferView).byteLength)); }, error: (err) => { bad = String(err); } });
      e.configure({ codec: 'opus', sampleRate: rate, numberOfChannels: c, bitrate, opus: { frameDuration: 20000, complexity: 10, application: 'audio' } } as AudioEncoderConfig); const step = 960;
      for (let a = 0; a < n + 960; a += step) { const b = new Float32Array(step * c); for (let k = 0; k < c; k++) b.set(x.subarray(k * n + Math.min(a, n), k * n + Math.min(a + step, n)), k * step); const d = new AudioData({ format: 'f32-planar', sampleRate: rate, numberOfFrames: step, numberOfChannels: c, timestamp: (a / rate) * 1e6, data: b }); e.encode(d); d.close(); if (e.encodeQueueSize > 200) await new Promise((ok) => setTimeout(ok, 5)); }
      await e.flush(); if (bad) throw new Error(bad); const text = (u: Uint8Array): string => { let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }; return { head: head ? text(head) : '', sizes: out.map((b) => b.length), all: text(new Uint8Array(await new Blob(out as BlobPart[]).arrayBuffer())) };
    }, c, n, RATE, kbps * 1000);
    const raw = Buffer.from(got.all, 'base64'), packets: Uint8Array[] = []; let at = 0; for (const s of got.sizes) { packets.push(new Uint8Array(raw.subarray(at, at + s))); at += s; }
    let head = got.head ? new Uint8Array(Buffer.from(got.head, 'base64')) : new Uint8Array(0); if (head.length < 19) { head = new Uint8Array(19); head.set(new TextEncoder().encode('OpusHead')); head[8] = 1; head[9] = c; new DataView(head.buffer).setUint16(10, 312, true); new DataView(head.buffer).setUint32(12, RATE, true); }
    const skip = new DataView(head.buffer, head.byteOffset).getUint16(10, true), tags = new Uint8Array(24); tags.set(new TextEncoder().encode('OpusTags')); new DataView(tags.buffer).setUint32(8, 8, true); tags.set(new TextEncoder().encode('Montreal').subarray(0, 8), 12);
    const pages = [pageOf([head], 0, 0, 2), pageOf([tags], 0, 1, 0)], PER = 40; for (let i = 0; i < packets.length; i += PER) { const some = packets.slice(i, i + PER), end = i + PER >= packets.length; pages.push(pageOf(some, end ? n + skip : (i + some.length) * 960, pages.length, end ? 4 : 0)); }
    const whole = Buffer.concat(pages); await Bun.write(file, whole); return whole.length;
  } finally { await close().catch(() => {}); server.stop(true); }
}
