"""How high the houses are that the city's 3D model does not hold (it ends at Sherbrooke Street in the north-east and at the edge of Ville-Marie): outlines from OpenStreetMap (ODbL),
storeys from the city's property roll (CC-BY 4.0). Writes data/raw/montreal/parts.json, one {h, rings} per house, and floors.json, the lots with their storeys and years.

    python tools/montreal/heights.py"""
import json, re, zipfile, sys, statistics, collections
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from frame import world, MIN_X, MAX_X, MIN_Z, MAX_Z
R = Path(__file__).resolve().parents[2] / "data/raw/montreal"
FIRST = re.compile(rb"\[\s*(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)"); M = 700

def lots():
    keep = R / "floors.json"
    if keep.exists(): return json.loads(keep.read_text())
    by = {}
    with zipfile.ZipFile(R / "evaluation.zip") as z, z.open(z.infolist()[0]) as f:
        for line in f:
            c = FIRST.search(line)
            if not c: continue
            lon, lat = float(c[1]), float(c[2])
            if not (-73.64 < lon < -73.52 and 45.46 < lat < 45.56): continue
            x, z_ = world(lon, lat)
            if not (MIN_X - M < x < MAX_X + M and MIN_Z - M < z_ < MAX_Z + M): continue
            q = json.loads(line.strip().rstrip(b",")); p, g = q["properties"], q["geometry"]
            if not g: continue
            for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
                xs, zs = world([a[0] for a in poly[0]], [a[1] for a in poly[0]]); ring = [round(float(v), 2) for ab in zip(xs, zs) for v in ab]; k = p["MATRICULE83"][:12] if p["CATEGORIE_UEF"] == "Condominium" else p["ID_UEV"]
                o = by.setdefault((k, ring[0], ring[1]), {"ring": ring, "f": 0, "y": 0, "use": p["LIBELLE_UTILISATION"], "n": 0, "condo": p["CATEGORIE_UEF"] == "Condominium", "at": f"{(p['CIVIQUE_DEBUT'] or '').strip()} {p['NOM_RUE'] or ''}"}); o["f"] = max(o["f"], int(p["ETAGE_HORS_SOL"] or 0)); o["y"] = max(o["y"], p["ANNEE_CONSTRUCTION"] or 0); o["n"] += int(p["NOMBRE_LOGEMENT"] or 0)
    out = list(by.values()); keep.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"); return out

def inside(x, z, r):
    c = False; n = len(r) // 2; j = n - 1
    for i in range(n):
        if (r[2 * i + 1] > z) != (r[2 * j + 1] > z) and x < (r[2 * j] - r[2 * i]) * (z - r[2 * i + 1]) / (r[2 * j + 1] - r[2 * i + 1]) + r[2 * i]: c = not c
        j = i
    return c

L = lots(); print(len(L), "lots,", sum(l["f"] > 0 for l in L), "with storeys")
grid = collections.defaultdict(list); C = 40
for i, l in enumerate(L):
    a, b = l["ring"][::2], l["ring"][1::2]
    for gx in range(int(min(a) // C), int(max(a) // C) + 1):
        for gz in range(int(min(b) // C), int(max(b) // C) + 1): grid[gx, gz].append(i)
E = json.loads((R / "osm_downtown.json").read_text(encoding="utf-8"))["elements"]; N = {e["id"]: (e["lon"], e["lat"]) for e in E if e["type"] == "node"}; W = {e["id"]: e for e in E if e["type"] == "way"}
def ring(w):
    p = [(g["lon"], g["lat"]) for g in w["geometry"] if g] if "geometry" in w else [N[n] for n in w.get("nodes", []) if n in N]
    if len(p) < 4: return None
    xs, zs = world([q[0] for q in p[:-1]], [q[1] for q in p[:-1]]); return [round(float(v), 2) for ab in zip(xs, zs) for v in ab]
num = lambda s: float(m[0]) if (m := re.search(r"[\d.]+", s or "")) else 0
parts, how = [], collections.Counter()
for e in E:
    t = e.get("tags", {})
    if t.get("building", "no") in ("no", "roof") or e["type"] == "node" or "building:part" in t: continue
    rs = [ring(e)] if e["type"] == "way" else [ring(W[m["ref"]]) for m in e.get("members", []) if m["type"] == "way" and m.get("role") != "inner" and m["ref"] in W]
    for r in rs:
        if not r: continue
        a, b = np.array(r[::2]), np.array(r[1::2])
        if a.max() < MIN_X - 60 or a.min() > MAX_X + 60 or b.max() < MIN_Z - 60 or b.min() > MAX_Z + 60: continue
        area = abs(float(np.sum(a * np.roll(b, -1) - np.roll(a, -1) * b))) / 2; cx, cz = float(a.mean()), float(b.mean())
        h, lv = num(t.get("height")), num(t.get("building:levels")); hit = [L[i] for i in grid[int(cx // C), int(cz // C)] if inside(cx, cz, L[i]["ring"])]; fl = max((l["f"] for l in hit), default=0)
        if h > 2.6: src = "height"
        elif lv: h, src = lv * 3.3 + 1.2, "levels"
        elif fl: h, src = (fl * 3.4 + 1.2 if fl < 7 else fl * 3.2 + 3), "roll"
        elif t["building"] in ("garage", "garages", "shed", "hut", "kiosk", "service"): h, src = 3.2, "shed"
        else: h, src = (10.4 if 60 < area < 400 else 3.4 if area < 40 else 9), "guess"
        how[src] += 1; parts.append({"h": round(h, 2), "rings": [r]})
print(len(parts), "houses:", dict(how)); (R / "osm-parts.json").write_text(json.dumps(parts, separators=(",", ":")))
f = collections.Counter(l["f"] for l in L if l["ring"][1] < -450 and l["ring"][0] > 300); print("storeys on the Plateau", f.most_common(8))
