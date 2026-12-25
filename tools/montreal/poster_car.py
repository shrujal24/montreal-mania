"""Paints a car of public/assets/cars like a poster, on nothing: python poster_car.py m4 out.png [degrees round it] [width] [paint]"""
import gzip, json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
name, out = sys.argv[1], sys.argv[2]
turn = float(sys.argv[3]) if len(sys.argv) > 3 else 38
W = int(sys.argv[4]) if len(sys.argv) > 4 else 1100
paint = sys.argv[5] if len(sys.argv) > 5 else 'F0304F'
SS = 2; w, h = W * SS, int(W * .56) * SS

raw = gzip.decompress((ROOT / f'public/assets/cars/{name}.bin').read_bytes())
long = struct.unpack_from('<I', raw)[0]; head = json.loads(raw[4:4 + long]); o = 4 + long
n, count = head['levels'][0]; m = n * 3 + ((n * 3) & 1)
P = np.frombuffer(raw, '<i2', n * 3, o).reshape(-1, 3) / 8192.; o += m * 2
q = np.frombuffer(raw, 'i1', n * 4, o).reshape(-1, 4); N = q[:, :3] / 127.; K = q[:, 3].astype(np.uint8) & 31; o += n * 4
I = np.frombuffer(raw, '<u4', count, o).reshape(-1, 3)

a = np.radians(turn); mid = np.array([0, .55, (P[:, 2].min() + P[:, 2].max()) / 2]); eye = mid + 8.2 * np.array([-np.sin(a), .035, -np.cos(a)]); eye[1] = .95
f = mid - eye; f /= np.linalg.norm(f); r = np.cross(f, [0, 1, 0]); r /= np.linalg.norm(r); u = np.cross(r, f)
C = P - eye; X, Y, Z = C @ r, C @ u, C @ f; x, y = X / Z, Y / Z
k = .965 * w / (x.max() - x.min()); sx = (x - (x.max() + x.min()) / 2) * k + w / 2; sy = h * .97 - (y - y.min()) * k
print('needs height', (y.max() - y.min()) * k / SS, 'has', h / SS)
D = np.full((h, w), 1e9); M = np.full((h, w), 255, np.uint8); NN = np.zeros((h, w, 3)); PP = np.zeros((h, w, 3))
for t in I:
    ax, ay = sx[t], sy[t]; area = (ax[1] - ax[0]) * (ay[2] - ay[0]) - (ax[2] - ax[0]) * (ay[1] - ay[0])
    if abs(area) < 1e-6 or area > 0: continue
    x0, x1, y0, y1 = max(0, int(ax.min())), min(w - 1, int(ax.max()) + 1), max(0, int(ay.min())), min(h - 1, int(ay.max()) + 1)
    if x0 > x1 or y0 > y1: continue
    gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5)
    b1 = ((gx - ax[0]) * (ay[2] - ay[0]) - (ax[2] - ax[0]) * (gy - ay[0])) / area; b2 = ((ax[1] - ax[0]) * (gy - ay[0]) - (gx - ax[0]) * (ay[1] - ay[0])) / area; b0 = 1 - b1 - b2
    e = -1e-3; ins = (b0 >= e) & (b1 >= e) & (b2 >= e)
    if not ins.any(): continue
    iz = b0 / Z[t[0]] + b1 / Z[t[1]] + b2 / Z[t[2]]; z = 1 / iz; s = (slice(y0, y1 + 1), slice(x0, x1 + 1)); ok = ins & (z < D[s])
    if not ok.any(): continue
    D[s][ok] = z[ok]; M[s][ok] = K[t[0]]; B = np.stack([b0 / Z[t[0]], b1 / Z[t[1]], b2 / Z[t[2]]], -1)[ok] * z[ok][:, None]; NN[s][ok] = B @ N[t]; PP[s][ok] = B @ P[t]

hexa = lambda s: np.array([int(s[i:i + 2], 16) for i in (0, 2, 4)]) / 255.
def ramp(v, *st):
    v = v[..., None]; c = np.broadcast_to(hexa(st[0][1]), v.shape[:-1] + (3,)).copy()
    for (p0, c0), (p1, c1) in zip(st, st[1:]): c = np.where(v >= p0, hexa(c0) + (hexa(c1) - hexa(c0)) * np.clip((v - p0) / (p1 - p0), 0, 1), c)
    return c
def steps(v, k, soft=.16):
    g = v * k; b = np.floor(g); return (b + np.clip((g - b - (1 - soft)) / soft, 0, 1)) / k
NN /= np.linalg.norm(NN, axis=-1, keepdims=True) + 1e-9; view = PP - eye; view /= np.linalg.norm(view, axis=-1, keepdims=True); c = -(NN * view).sum(-1); R = view + 2 * c[..., None] * NN; fres = np.clip(1 - np.clip(c, 0, 1), 0, 1) ** 3
sun = f * .75 - r * .55 + np.array([0, .42, 0]); sun /= np.linalg.norm(sun)       # low, behind the car and to the left
key = -r * .75 - f * .5 + np.array([0, .75, 0]); key /= np.linalg.norm(key)
sky = lambda v: ramp(v, (-1, '1B0D33'), (-.12, '3A1553'), (-.02, '6E2468'), (.0, 'FFC27A'), (.10, 'FF8A6B'), (.28, 'EE5C9B'), (.55, '8E48C9'), (1, '3B3AA6'))
env = sky(steps((R[..., 1] + 1) / 2, 26, .5) * 2 - 1); dif = np.clip((NN * key).sum(-1), 0, 1); up = np.clip(NN[..., 1], 0, 1); spec = np.clip((R * key).sum(-1), 0, 1) ** 60; rim = np.clip((NN * sun).sum(-1) + .25, 0, 1) * np.clip(1 - c, 0, 1) ** 2
P0 = hexa(paint); body = ramp(steps(.24 + .72 * dif + .26 * up, 5, .3), (0, '3A0B36'), (.22, 'A3164A'), (.45, paint), (.75, 'FF6252'), (1, 'FFB27E'))
F = lambda v: v[..., None]
col = {}
col['paint'] = body * (1 - F(.10 + .62 * fres)) + env * F(.10 + .62 * fres) + F(spec) * np.array([1, .9, .75]) + F(rim) * np.array([1, .55, .35]) * .8
col['glass'] = env * F(.34 + .5 * fres) + hexa('1A1038') * F(.62 - .4 * fres) + F(spec) * .6
dark = hexa('150B28') * np.ones(3) + env * F(.10 + .35 * fres) + F(rim) * np.array([.9, .4, .5]) * .4
for z in ('gloss', 'gap', 'rubber', 'trim', 'mirror'): col[z] = dark
col['rubber'] = hexa('170D2B') + F(steps(dif, 3)) * .07 + F(rim) * np.array([.8, .35, .45]) * .4
col['chrome'] = env * .9 + F(spec); col['alloy'] = env * .45 + F(steps(.25 + .6 * dif, 4)) * np.array([.75, .66, .85]) * .8 + F(spec)
col['head'] = np.ones((h, w, 3)) * hexa('FFF6D8'); col['tail'] = np.ones((h, w, 3)) * hexa('FF2C4B'); col['blinkL'] = col['blinkR'] = np.ones((h, w, 3)) * hexa('FFA63D'); col['red2'] = np.ones((h, w, 3)) * hexa('E32640')
A = np.zeros((h, w, 3)); names = head['names']; print(names)
for i, nm in enumerate(names): s = M == i; A[s] = col.get(nm, dark)[s]
on = M < 255
# ink where shape or material ends
def jump(v, t): d = np.zeros((h, w), bool); d[1:] |= np.abs(v[1:] - v[:-1]) > t; d[:, 1:] |= np.abs(v[:, 1:] - v[:, :-1]) > t; return d
Dz = np.where(on, D, 99.); ink = jump(Dz, .09) | (jump(M.astype(int), 0) & on)
for i in range(3): ink |= jump(NN[..., i], .55) & on
ink &= ~((M == names.index('head')) if 'head' in names else False); L = np.asarray(Image.fromarray((ink * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3))) / 255. * on
A = np.clip(A, 0, 1) * (1 - F(L) * .72) + hexa('1C0A30') * F(L) * .72
im = np.dstack([np.clip(A, 0, 1), on.astype(float)]); im[..., :3] *= im[..., 3:]; im = im.reshape(h // SS, SS, w // SS, SS, 4).mean((1, 3)); al = im[..., 3:]; im[..., :3] = np.where(al > 0, im[..., :3] / np.maximum(al, 1e-6), 0)
Image.fromarray((np.clip(im, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA').save(out)
