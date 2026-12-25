# How Montréal was made

The tools of the original read Toronto's open data. The ones here bring Montréal's into the same form; after that `tools/data/*` runs with `SHEET=montreal`. Sources and licences: [CREDITS.md](../../CREDITS.md).

| File | What it does |
| --- | --- |
| `frame.py` | The map's metres and the city's survey grid (EPSG:32188), both ways |
| `fetch_models.py`, `remote_zip.py`, `convert_city.py` | Building shapes and street data of the city |
| `heights.py`, `water.py`, `canopy.py` | The mountain, the river, every tree top |
| `shops.ts`, `known.ts`, `sources.ts` | Shops from OpenStreetMap, corrections, what the bakes read |
| `cars.ts` | Turns a car model (GLB in `data/raw/models`) into `public/assets/cars/<name>.bin` and leaves its badges out |

To look at the result, with `bun server.ts` in another window:

| File | What it does |
| --- | --- |
| `tour.ts` | Pictures and speed of many places |
| `drive.ts` | Pictures at the wheel |
| `opening.ts` | The title, the start buttons, into the city and back |
| `flights.ts` | The camera flights of `src/app/tour.ts`; with `--scenes` it takes the pictures behind the start buttons |
| `ask.ts` | Asks the running city something |

## Another car

1. Put its GLB into `data/raw/models`. Only models whose licence allows changing and passing on.
2. Describe it in `JOBS` in `cars.ts`, then `bun tools/montreal/cars.ts <name>`.
3. Name it in `MODELLED` in `src/models/vehicles/modelled.ts`.
4. Name its maker in `CREDITS.md`.
