"""The river, the basins of the Old Port and the canal, from OpenStreetMap (ODbL): data/raw/streets/crop/water.v3-montreal.json for the streets and
data/raw/montreal/water.json for what lies around the map (tools/data/harbour.ts).      python tools/montreal/water.py"""
import json, sys
from pathlib import Path
from shapely.geometry import LineString, Polygon, box
from shapely.ops import polygonize, unary_union
sys.path.insert(0, str(Path(__file__).resolve().parent))
from frame import world, MIN_X, MAX_X, MIN_Z, MAX_Z
R = Path(__file__).resolve().parents[2]; FAR, AREA = 70000, 15000
line = lambda g: [tuple(map(float, p)) for p in zip(*world([q["lon"] for q in g], [q["lat"] for q in g]))]
def polys(e):
    if e["type"] == "way": p = line(e["geometry"]); return Polygon(p).buffer(0) if len(p) > 3 else Polygon()
    side = lambda role: unary_union(list(polygonize(unary_union([LineString(line(m["geometry"])) for m in e["members"] if m["type"] == "way" and (m["role"] or "outer") == role and len(m.get("geometry", [])) > 1]))))
    return side("outer").difference(side("inner"))
sheds = [polys(e) for e in json.loads((R / "data/raw/montreal/osm_water.json").read_text(encoding="utf-8"))["elements"]]
wet = unary_union([p for p in sheds if p.area > 900]).intersection(box(-AREA, -AREA, AREA, AREA)); near = box(MIN_X - 300, MIN_Z - 300, MAX_X + 300, MAX_Z + 300); mid = box(-6000, -6000, 6500, 6000)
wet = unary_union([wet.intersection(near).simplify(0.15), wet.intersection(mid).difference(near).simplify(1.0), wet.difference(mid).simplify(6)]).buffer(0.2, join_style=2).buffer(-0.2, join_style=2)
parts = [p for p in getattr(wet, "geoms", [wet]) if p.area > 900]; wet = unary_union(parts); flat = lambda r: [round(v, 2) for q in list(r.coords)[:-1] for v in q]
crop = wet.intersection(box(-7000, MIN_Z - 300, 7000, 9000)); rows = [{"props": {}, "type": "Polygon", "polys": [[flat(p.exterior), *[flat(h) for h in p.interiors if Polygon(h).area > 20]]]} for p in getattr(crop, "geoms", [crop])]
(R / "data/raw/streets/crop/water.v3-montreal.json").write_text(json.dumps(rows, separators=(",", ":")))
dry = box(-FAR, -FAR, FAR, FAR).difference(wet); hole = box(MIN_X - 60, MIN_Z - 60, MAX_X + 60, MAX_Z + 60); cuts, land = [0.0], []
def split(p, x0, x1, depth=0):
    """Ground is drawn as rings without holes: halves, until none is left."""
    if p.is_empty: return
    for q in getattr(p, "geoms", [p]):
        if q.geom_type != "Polygon" or q.area < 60: continue
        if not q.interiors: land.append(flat(q.exterior)); continue
        c = round(q.interiors[0].centroid.x, 1); cuts.append(c); a, b, d, e = q.bounds; split(q.intersection(box(a - 1, b - 1, c, e + 1)), a, c); split(q.intersection(box(c, b - 1, d + 1, e + 1)), c, d)
split(dry.difference(hole), -FAR, FAR); rings = [flat(r) for p in getattr(dry, "geoms", [dry]) for r in [p.exterior, *p.interiors]]; isles = [flat(p.exterior) for p in getattr(dry, "geoms", [dry]) if p.area < 3e7]
(R / "data/raw/montreal/water.json").write_text(json.dumps({"main": rings, "isles": isles, "land": land, "cuts": sorted(set(cuts))}, separators=(",", ":")))
print(f"{len(parts)} waters, {wet.area / 1e6:.1f} km2, {len(isles)} islands, {len(land)} pieces of land, {len(rows)} in the crop, {len(set(cuts))} cuts; in the map {wet.intersection(box(MIN_X, MIN_Z, MAX_X, MAX_Z)).area / 1e4:.1f} ha")
