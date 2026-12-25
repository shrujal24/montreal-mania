"""Trees of Montréal from open data of the City (CC-BY 4.0): the inventory of public trees with species and trunk, and the height map of the canopy made from laser scans of 2015
(pixels of 75 cm, metres above the sea, only where there is a crown). Writes
  data/raw/streets/crop/trees.v3-montreal.json   the inventory, in the shape of Toronto's
  data/raw/montreal/cover.json + cover.bin       class of the ground, 1 m: 1 tree, 2 grass, 0 unknown
  data/raw/montreal/crowns.bin                   x, z, height (float32) of every tree top seen from the air
Grass is drawn from OpenStreetMap (ODbL). Run after convert_city.py and once tools/lib/ground.ts has fetched data/raw/rise/ground-montreal-*.tif.
"""
import csv, glob, json, re, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from pyproj import Transformer
sys.path.insert(0, str(Path(__file__).parent))
from frame import MIN_X, MAX_X, MIN_Z, MAX_Z, from_mtm

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'data/raw/montreal'
M = 400  # metres beyond the edge of the map
X0, Z0, W, H = MIN_X - M, MIN_Z - M, MAX_X - MIN_X + 2 * M, MAX_Z - MIN_Z + 2 * M

def inventory():
    out = []
    with open(RAW / 'trees/arbres-publics.csv', encoding='utf-8-sig', newline='') as f:
        rows = [r for r in csv.DictReader(f) if r['Coord_X'] and r['Coord_Y']]
    x, z = from_mtm(np.array([float(r['Coord_X']) for r in rows]), np.array([float(r['Coord_Y']) for r in rows]))
    for i in np.nonzero((x > X0 + 200) & (x < X0 + W - 200) & (z > Z0 + 200) & (z < Z0 + H - 200))[0]:
        r = rows[i]
        try: dbh = float(r['DHP'] or 0)
        except ValueError: dbh = 0
        pit = 'Pit' if re.search(r'trottoir|fosse|banquette|bac', r['Emplacement'] or '', re.I) else 'Lawn'
        out.append({'props': {'_id': r['EMP_NO'], 'SPECIES_COMMON_NAME': r['Essence_ang'] or 'maple', 'TREE_SIZE_DBH': str(round(dbh)), 'GROWING_ENVIRONMENT_TYPE': pit}, 'pts': [[round(float(x[i]), 2), round(float(z[i]), 2)]]})
    return out

def ground():
    """Bare ground above the sea at every pixel of the map, from the 20 m grid in Web Mercator that tools/lib/ground.ts keeps."""
    f = max(glob.glob(str(ROOT / 'data/raw/rise/ground-montreal-*.tif')))
    x0, y0, x1, y1 = map(int, re.search(r'montreal-(-?\d+)-(-?\d+)-(-?\d+)-(-?\d+)\.tif', f).groups())
    b = Path(f).read_bytes(); o = '<' if b[:2] == b'II' else '>'; at = struct.unpack(o + 'I', b[4:8])[0]; tag = {}
    for i in range(struct.unpack(o + 'H', b[at:at + 2])[0]):  # Pillow mixes up the bytes of this kind of file
        e = at + 2 + i * 12; t, kind, n = struct.unpack(o + 'HHI', b[e:e + 8]); size = {3: 2, 4: 4}.get(kind)
        if size: p = struct.unpack(o + 'I', b[e + 8:e + 12])[0] if n * size > 4 else e + 8; tag[t] = np.frombuffer(b, o + 'u' + str(size), n, p).astype(int)
    w, h = int(tag[256][0]), int(tag[257][0]); tw, th = int(tag.get(322, [w])[0]), int(tag.get(323, tag.get(278, [h]))[0]); g = np.zeros((h + th, w + tw), np.float32); cols = -(-w // tw)
    for i, a in enumerate(tag.get(324, tag.get(273))):
        r, c = i // cols * th, i % cols * tw; rows = min(th, h - r) if 324 not in tag else th
        g[r:r + rows, c:c + tw] = np.frombuffer(b, o + 'f4', rows * tw, int(a)).reshape(rows, tw)
    return g[:h, :w], x0, y1

def grid_to(crs, step=40):
    """World metres to a projection, exact on a coarse net, straight in between."""
    # the inverse of from_mtm is a turn, a shift and a scale: fit it, the error over the map stays below a centimetre
    c = np.array([[300000, 5038000], [303500, 5038000], [300000, 5042500], [303500, 5042500], [301700, 5040200]], float)
    wx, wz = from_mtm(c[:, 0], c[:, 1]); A = np.column_stack([wx, wz, wx * wz, wx ** 2, wz ** 2][:3] + [np.ones(5)])
    if crs == 32188: tgt = c
    else: tgt = np.column_stack(Transformer.from_crs(32188, crs, always_xy=True).transform(c[:, 0], c[:, 1]))
    k, *_ = np.linalg.lstsq(A, tgt, rcond=None)
    print('  fit', crs, 'largest error', round(float(np.abs(A @ k - tgt).max()), 3), 'm')
    return k

def sample(k, x, z): return x * k[0, 0] + z * k[1, 0] + x * z * k[2, 0] + k[3, 0], x * k[0, 1] + z * k[1, 1] + x * z * k[2, 1] + k[3, 1]

def crowns():
    """Height of the crowns above the ground, 1 m pixels, 0 where there are none."""
    k, q = grid_to(32188), grid_to(3857); g, gx, gy = ground()
    x = X0 + np.arange(W, dtype=np.float64) + 0.5; out = np.zeros((H, W), np.float32)
    tiles = [(np.asarray(Image.open(f)), *Image.open(f).tag_v2[33922][3:5]) for f in glob.glob(str(RAW / 'trees/*/MNC_*.tif'))]
    for j in range(H):
        z = Z0 + j + 0.5; e, n = sample(k, x, z); top = np.full(W, -1.0)
        for im, ox, oy in tiles:
            c, r = np.floor((e - ox) / 0.75).astype(int), np.floor((oy - n) / 0.75).astype(int); ok = (c >= 0) & (r >= 0) & (c < im.shape[1]) & (r < im.shape[0]); v = np.full(W, -1.0); v[ok] = im[r[ok], c[ok]]; top = np.maximum(top, v)
        mx, my = sample(q, x, z); u, v = (mx - gx) / 20 - 0.5, (gy - my) / 20 - 0.5; i0, j0 = np.clip(np.floor(u).astype(int), 0, g.shape[1] - 2), np.clip(np.floor(v).astype(int), 0, g.shape[0] - 2); a, b = u - i0, v - j0
        low = (g[j0, i0] * (1 - a) + g[j0, i0 + 1] * a) * (1 - b) + (g[j0 + 1, i0] * (1 - a) + g[j0 + 1, i0 + 1] * a) * b
        out[j] = np.where(top > -1, np.clip(top - low, 0, 32), 0)
    return out

def tops(h):
    """Highest pixels within three metres; on flat crowns the one in the middle of a small pattern wins."""
    p = h + np.random.default_rng(514).random(h.shape, np.float32) * 0.9; best = p.copy(); R = 3
    for dj in range(-R, R + 1):
        for di in range(-R, R + 1):
            if (dj or di) and dj * dj + di * di <= R * R + 1: best = np.maximum(best, np.roll(np.roll(p, dj, 0), di, 1))
    j, i = np.nonzero((p >= best) & (h >= 3.5)); return np.column_stack([X0 + i + 0.5, Z0 + j + 0.5, h[j, i]]).astype(np.float32)

GREEN = lambda t: t.get('landuse') in ('grass', 'recreation_ground', 'cemetery', 'village_green', 'forest', 'flowerbed', 'meadow') or t.get('leisure') in ('park', 'garden', 'pitch', 'dog_park', 'nature_reserve', 'golf_course') and t.get('surface', 'grass') in ('grass', 'dirt', 'ground') or t.get('natural') in ('wood', 'scrub', 'grassland', 'heath')
HOMES = lambda t: t.get('landuse') in ('residential', 'education') or t.get('amenity') in ('university', 'college', 'school', 'hospital', 'monastery', 'place_of_worship')

def drawn(test):
    d = json.load(open(ROOT / 'data/raw/buildings/osm-crop-montreal.json', encoding='utf8')); im = Image.new('L', (W, H)); p = ImageDraw.Draw(im); by = {w['id']: w for w in d['ways']}
    pts = lambda w: [(w['pts'][i] - X0, w['pts'][i + 1] - Z0) for i in range(0, len(w['pts']), 2)]
    for w in d['ways']:
        if w['closed'] and len(w['pts']) >= 6 and test(w['tags']): p.polygon(pts(w), fill=1)
    for r in d['relations']:
        if not test(r['tags']): continue
        for role, v in (('outer', 1), ('inner', 0)):
            for m in r.get('members', []):
                w = by.get(m.get('ref') if isinstance(m, dict) else m)
                if w and (m.get('role', 'outer') if isinstance(m, dict) else 'outer') == role and w['closed']: p.polygon(pts(w), fill=v)
    return np.asarray(im).astype(bool)

if __name__ == '__main__':
    inv = inventory(); json.dump(inv, open(ROOT / 'data/raw/streets/crop/trees.v3-montreal.json', 'w', encoding='utf8'), ensure_ascii=False); print(len(inv), 'public trees in the crop')
    h = crowns(); t = tops(h); t.tofile(RAW / 'crowns.bin'); print(len(t), 'tree tops; crowns cover', round(float((h >= 2.5).mean()) * 100, 1), '% of the area; heights', np.percentile(t[:, 2], [5, 50, 95]).round(1))
    cover = np.zeros((H, W), np.uint8); near = h >= 2.5
    for _ in range(3): near = near | np.roll(near, 1, 0) | np.roll(near, -1, 0) | np.roll(near, 1, 1) | np.roll(near, -1, 1)
    cover[drawn(HOMES) & near] = 2; cover[drawn(GREEN)] = 2; cover[h >= 2.5] = 1
    cover.tofile(RAW / 'cover.bin'); json.dump({'x0': X0, 'z0': Z0, 'cell': 1, 'w': W, 'h': H}, open(RAW / 'cover.json', 'w')); print('grass', round(float((cover == 2).mean()) * 100, 1), '%')
    Image.fromarray((cover * 100).astype(np.uint8)).resize((W // 4, H // 4)).save(ROOT / '.cache/cover.png')
