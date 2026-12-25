"""Shapes of the buildings of Ville-Marie from the city's 3D model of 2020 (LOD2, CC-BY 4.0, Ville de Montréal).

    python tools/montreal/fetch_models.py [tile ...]

Every tile is a zip inside a zip, packed once more, and nearly all of it is photographs. The shape file comes first in the inner one, so the start of each tile is
unpacked while it arrives and the connection is closed as soon as the shapes are complete: about 25 MB a tile instead of up to 950. Writes data/raw/montreal/models/<tile>.json:
for each building its roof faces as planes, where its walls stand two metres above its ground, and its ground height."""
import io, json, re, struct, sys, time, urllib.request, zipfile, zlib
import xml.etree.ElementTree as ET
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from frame import from_mtm
from remote_zip import Remote, UA

OUT = Path(__file__).resolve().parents[2] / "data/raw/montreal/models"
B = "https://donnees.montreal.ca/fr/dataset/79029901-8e40-4f7b-8aca-a2f10abde023/resource/"
ZIPS = [B + "7bff216d-bf3f-4c90-8677-2aceca08a360/download/vm_2020_gml_01_06.zip", B + "dd94451d-2265-48cf-83c2-3003e1f7f6c2/download/vm_2020_gml_07_12.zip", B + "f472fbe4-566f-428a-8072-1343b1fe5a89/download/vm_2020_gml_13_18.zip"]
NS = {"bldg": "http://www.opengis.net/citygml/building/2.0", "gml": "http://www.opengis.net/gml", "app": "http://www.opengis.net/citygml/appearance/2.0", "gen": "http://www.opengis.net/citygml/generics/2.0", "core": "http://www.opengis.net/citygml/base/2.0", "xlink": "http://www.w3.org/1999/xlink"}
DECL = " ".join(f'xmlns:{k}="{v}"' for k, v in NS.items()).encode()
CUT = 2.0

def shapes(url, info_offset):
    """The bytes of the first file of the inner zip, while they arrive."""
    head = urllib.request.urlopen(urllib.request.Request(url, headers={**UA, "Range": f"bytes={info_offset}-{info_offset + 29}"}), timeout=60).read()
    a, b = struct.unpack("<HH", head[26:30]); r = urllib.request.urlopen(urllib.request.Request(url, headers={**UA, "Range": f"bytes={info_offset + 30 + a + b}-"}), timeout=90)
    outer, inner, lead = zlib.decompressobj(-15), zlib.decompressobj(-15), b""; start = None
    try:
        while data := r.read(1 << 20):
            data = outer.decompress(data)
            if start is None:
                lead += data
                if len(lead) < 400: continue
                assert lead[:4] == b"PK\x03\x04"; m, n = struct.unpack("<HH", lead[26:30]); start = 30 + m + n; assert lead[30:30 + m].lower().endswith(b".gml"), lead[30:30 + m]; data = lead[start:]
            yield inner.decompress(data)
            if inner.eof: return
    finally: r.close()

def building(piece):
    b = ET.fromstring(piece.replace(b"<bldg:Building ", b"<bldg:Building " + DECL + b" ", 1) + b"</bldg:Building>")
    rings = {k: [[np.array(r.find("gml:posList", NS).text.split(), float).reshape(-1, 3) for r in p.iterfind(".//gml:LinearRing", NS)] for s in b.iterfind(f"bldg:boundedBy/bldg:{k}Surface", NS) for p in s.iterfind(".//gml:Polygon", NS)] for k in ("Ground", "Wall", "Roof")}
    ground = [r[:, 2] for p in rings["Ground"] for r in p]; every = [r[:, 2] for l in rings.values() for p in l for r in p]
    if not every or not rings["Roof"]: return None
    base = float(np.min(np.concatenate(ground if ground else every)))
    flat = lambda r: np.column_stack([*from_mtm(r[:, 0], r[:, 1]), r[:, 2] - base])
    faces, cut = [], []
    for poly in rings["Roof"]:
        rs = [flat(r[:-1] if len(r) > 3 and np.allclose(r[0], r[-1]) else r) for r in poly if len(r) >= 4]
        if not rs: continue
        p = rs[0]; q = np.roll(p, -1, 0); n = np.array([np.sum((p[:, 1] - q[:, 1]) * (p[:, 2] + q[:, 2])), np.sum((p[:, 2] - q[:, 2]) * (p[:, 0] + q[:, 0])), np.sum((p[:, 0] - q[:, 0]) * (p[:, 1] + q[:, 1]))]); area = abs(n[2]) / 2 # Newell: x, z, height
        if np.linalg.norm(n) < 1e-9 or abs(n[2]) / np.linalg.norm(n) < 0.06 or area < 2e-3: continue
        a, bb = -n[0] / n[2], -n[1] / n[2]; c = float(p[:, 2].mean() - a * p[:, 0].mean() - bb * p[:, 1].mean())
        for r in rs[1:]: area -= abs(np.sum(r[:, 0] * np.roll(r[:, 1], -1) - np.roll(r[:, 0], -1) * r[:, 1])) / 2
        faces.append({"rings": [np.round(r[:, :2], 3).ravel().tolist() for r in rs], "a": round(float(a), 5), "b": round(float(bb), 5), "c": round(c, 3), "lo": round(float(p[:, 2].min()), 2), "hi": round(float(p[:, 2].max()), 2), "area": round(float(area), 3)})
    for poly in rings["Wall"]:
        xs = []
        for r in poly:
            p = flat(r); u, v = p[:-1], p[1:]; hit = (u[:, 2] > CUT) != (v[:, 2] > CUT); u, v = u[hit], v[hit]
            if len(u): t = ((CUT - u[:, 2]) / (v[:, 2] - u[:, 2]))[:, None]; xs.extend((u[:, :2] + (v[:, :2] - u[:, :2]) * t).tolist())
        if len(xs) >= 2:
            pts = np.array(xs); d = pts.max(0) - pts.min(0); pts = pts[np.argsort(pts[:, 0] if d[0] > d[1] else pts[:, 1])]
            for i in range(0, len(pts) - 1, 2): cut.extend(np.round([*pts[i], *pts[i + 1]], 3).tolist())
    foot = [np.round(flat(r[:-1])[:, :2], 3).ravel().tolist() for p in rings["Ground"] for r in p]
    return {"id": b.get("{%s}id" % NS["gml"]), "base": round(base, 2), "faces": faces, "cut": cut, "foot": foot} if faces else None

def tile(job):
    name, url, offset = job; dest = OUT / f"{name}.json"
    if dest.exists(): return f"{name}: there already"
    t = time.time(); tail, out, got = b"", [], 0
    for data in shapes(url, offset):
        got += len(data); parts = (tail + data).split(b"</bldg:Building>"); tail = parts.pop()
        for p in parts:
            i = p.find(b"<bldg:Building ")
            if i >= 0 and (m := building(p[i:])): out.append(m)
    tmp = dest.with_suffix(".part"); tmp.write_text(json.dumps(out, separators=(",", ":"))); tmp.replace(dest)
    return f"{name}: {len(out)} buildings, {got / 1e6:.0f} MB of shapes, {time.time() - t:.0f} s"

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True); want = set(sys.argv[1:]); jobs = []
    for u in ZIPS:
        for i in zipfile.ZipFile(io.BufferedReader(Remote(u, block=1 << 18), 1 << 16)).infolist():
            n = i.filename[:4]
            if not want or n in want: jobs.append((n, u, i.header_offset))
    with ProcessPoolExecutor(5) as ex:
        for s in ex.map(tile, jobs): print(s, flush=True)
