"""City of Montréal open data (CC-BY 4.0) and trees from OpenStreetMap (ODbL), cut to the map and written the way tools/data/streets-fetch.ts keeps its crops:
data/raw/streets/crop/<key>.v3-montreal.json. The codes are those the street builder knows: 1014 street, 1030 intersection, 1005 lane.

    python tools/montreal/convert_city.py <folder with roadway.zip, intersections.zip, sidewalks.zip, signals.geojson> [--look]"""
import collections, json, re, sys, zipfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from frame import world, MIN_X, MAX_X, MIN_Z, MAX_Z

ROOT = Path(__file__).resolve().parents[2]; SRC = Path(sys.argv[1]); OUT = ROOT / "data/raw/streets/crop"; M = 260
FIRST = re.compile(rb"\[\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)")

def pieces(path):
    with zipfile.ZipFile(path) as z, z.open(next(i for i in z.infolist() if i.filename.lower().endswith("json"))) as f:
        tail = b""
        while data := f.read(1 << 22):
            parts = (tail + data).split(b"\n\t\t}"); tail = parts.pop(); yield from parts
        if tail: yield tail

def polygons(path):
    for p in pieces(path):
        c = FIRST.search(p)
        if not c: continue
        x, z = world(float(c[1]), float(c[2]))
        if not (MIN_X - 1100 < x < MAX_X + 1100 and MIN_Z - 1100 < z < MAX_Z + 1100): continue
        i = p.find(b'"type" : "Feature"')
        if i < 0: continue
        f = json.loads(b"{" + p[i:] + b"}"); g = f["geometry"]; polys = []
        for rings in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
            out = []
            for r in rings:
                xs, zs = world([q[0] for q in r], [q[1] for q in r]); n = len(r) - 1 if r[0] == r[-1] else len(r)
                out.append([round(float(v), 3) for i in range(n) for v in (xs[i], zs[i])])
            a, b = out[0][::2], out[0][1::2]
            if min(a) <= MAX_X + M and max(a) >= MIN_X - M and min(b) <= MAX_Z + M and max(b) >= MIN_Z - M: polys.append(out)
        if polys: yield polys, f["properties"]

def write(key, rows):
    OUT.mkdir(parents=True, exist_ok=True); (OUT / f"{key}.v3-montreal.json").write_text(json.dumps(rows, separators=(",", ":"), ensure_ascii=False), encoding="utf-8"); print(f"{key}: {len(rows)}")

point = lambda x, z, **props: {"props": {k: str(v) for k, v in props.items()}, "type": "Point", "pts": [[round(float(x), 3), round(float(z), 3)]]}
inside = lambda x, z, m=M: MIN_X - m < x < MAX_X + m and MIN_Z - m < z < MAX_Z + m
road, seen = [], collections.Counter()
for polys, p in polygons(SRC / "roadway.zip"):
    c, pos = p.get("CATEGORIECHAUSSEE_REF") or "", p.get("POSITION_REF") or ""; seen[c, pos, p.get("UTILISATION_REF")] += 1
    if "situé au sol" not in pos: continue
    road.append({"props": {"SUBTYPE_CODE": "1005" if "uelle" in c else "1014", "KIND": c}, "type": "Polygon", "polys": polys})
for polys, p in polygons(SRC / "intersections.zip"):
    seen["inter", p.get("TYPEINTERSECTION_REF"), p.get("POSITION_REF")] += 1
    if "situé au sol" not in (p.get("POSITION_REF") or ""): continue
    lane = "uelle" in (p.get("TYPEINTERSECTION_REF") or ""); road.append({"props": {"SUBTYPE_CODE": "1005" if lane else "1030"}, "type": "Polygon", "polys": polys})
walk = []
for polys, p in polygons(SRC / "sidewalks.zip"):
    seen["walk", p.get("CATEGORIETROTTOIR_REF"), p.get("POSITION_REF")] += 1; walk.append({"props": {"KIND": p.get("CATEGORIETROTTOIR_REF") or ""}, "type": "Polygon", "polys": polys})
if "--look" in sys.argv:
    for k, n in seen.most_common(40): print(n, k)
write("road", road); write("sidewalk", walk)
sig = []
for f in json.loads((SRC / "signals.geojson").read_text(encoding="utf-8"))["features"]:
    x, z = world(*f["geometry"]["coordinates"][:2])
    if inside(x, z): sig.append(point(x, z, _id=f["properties"]["INT_NO"], MAIN=f["properties"]["RUE_1"], SIDE=f["properties"]["RUE_2"]))
write("signal", sig)
trees, n = [], 0
for e in json.loads((ROOT / "data/raw/montreal/osm_downtown.json").read_text(encoding="utf-8"))["elements"]:
    t = e.get("tags", {})
    if e["type"] == "node" and t.get("natural") == "tree":
        x, z = world(e["lon"], e["lat"])
        if not inside(x, z): continue
        n += 1; dbh = t.get("diameter") or t.get("dbh") or ""; m = re.search(r"[\d.]+", dbh); d = float(m[0]) if m else 0; d = d * 100 if 0 < d < 3 else d
        trees.append(point(x, z, _id=n, COMMON_NAME=t.get("species:en") or t.get("species") or t.get("genus") or t.get("taxon") or "", BOTANICAL_NAME=t.get("species") or t.get("genus") or "", TREE_SIZE_DBH=round(d) if d else ""))
write("trees", trees); print(collections.Counter(q["props"]["COMMON_NAME"] for q in trees).most_common(25), sum(q["props"]["TREE_SIZE_DBH"] != "" for q in trees), "with a trunk size")
for k in ("lot", "water", "poles", "railway", "bench", "bikerack", "pillar", "bin", "newsbox", "shelter", "hydrant", "cafe", "bridge"): write(k, [])
