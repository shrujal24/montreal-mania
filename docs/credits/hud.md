# Credits: interface and sound

## Typefaces

Both are licensed under the SIL Open Font License 1.1 (https://openfontlicense.org) and inlined in `src/ui/fonts.ts`.

| Used for | Typeface | Copyright | Source |
| --- | --- | --- | --- |
| Street names, text and figures (`TO Sign`) | Overpass, variable weight 400-800 | 2021 The Overpass Project Authors | https://github.com/RedHatOfficial/Overpass |
| Capitals on strips and headings (`TO Wall`) | Jost, weight 600 | 2020 The Jost Project Authors | https://github.com/indestructible-type |

Changes: subset to Latin (Jost to capitals, figures and punctuation), overlapping outlines merged, vertical metrics rewritten so that capitals sit in the middle of the line, families renamed.

## Map

Drawn at run time from `public/data/streets.json`, `buildings.json` and `parks.json` (names and coarse outlines of parks and squares, `tools/data/parks.ts`). The interface shows their attribution on the start screen, on the map (M), in the list of controls (?) and under the text of the page that appears when the city cannot be shown, whenever that page has the map beside it:

- Map data © OpenStreetMap contributors, Open Database License (https://www.openstreetmap.org/copyright).
- Contains information licensed under the Open Government Licence - Toronto (https://open.toronto.ca/open-data-license/).

## Made for this project

- Icons, dial, street blade, sun strip, map drawing, the paper view in the window of the start screen and the name of the game on it: original vector work in `src/ui/`. The letters of the name are outlines of Cinzel and Playball (see signs.md); the buttons of the start screen are set in Cinzel. The poster behind them is an original drawing (`tools/montreal/poster_scene.py`) with the car of `tools/montreal/README.md` painted into it (`poster_car.py`). No logos and no third-party icon set.
- Sound: every sound is computed in `src/audio/bake.ts` and mixed with Web Audio. No recordings or samples are used or downloaded.
