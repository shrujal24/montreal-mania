/** Hand-authored landmarks of downtown Toronto at true scale, position and orientation. */
import { stackt } from './stackt.ts';
import type { LandmarkDef } from './types.ts';
import { cbcCentre } from './cbc-centre.ts';
import { aquarium } from './aquarium.ts';
import { arena } from './arena.ts';
import { artGallery } from './art-gallery.ts';
import { campbellHouse } from './campbell-house.ts';
import { canadaLife } from './canada-life.ts';
import { cityHall } from './city-hall.ts';
import { cnTower } from './cn-tower.ts';
import { towerSquare } from './tower-square.ts';
import { flatiron } from './flatiron.ts';
import { nathanPhillipsSquare } from './nathan-phillips-square.ts';
import { squareLandings } from './square-landings.ts';
import { ocad } from './ocad.ts';
import { osgoode } from './osgoode.ts';
import { railyard } from './railyard.ts';
import { oldCityHall } from './old-city-hall.ts';
import { stJames } from './st-james.ts';
import { stMichaels } from './st-michaels.ts';
import { metropolitan } from './metropolitan.ts';
import { jarvisBaptist } from './jarvis-baptist.ts';
import { stGeorgesGreek } from './st-georges-greek.ts';
import { firstLutheran } from './first-lutheran.ts';
import { allSaints } from './all-saints.ts';
import { unionStation } from './union-station.ts';
import { UNION_PLATFORMS } from './union-platforms.ts';
import { universityAvenue } from './university-avenue.ts';
import { royThomsonHall } from './roy-thomson-hall.ts';
import { royalYork } from './royal-york.ts';
import { rogersCentre } from './rogers-centre.ts';
import { stLawrenceHall } from './st-lawrence-hall.ts';
import { stLawrenceMarket } from './st-lawrence-market.ts';
import { stLawrenceNorth } from './st-lawrence-north.ts';
import { hockeyHall } from './hockey-hall.ts';
import { locomotives } from './locomotives.ts';
import { BENTWAY } from './bentway.ts';
import { railwayPark } from './railway-park.ts';
import { roundhouse } from './roundhouse.ts';
import { YONGE_PANELS, YONGE_STREET } from './yonge-street.ts';
import { dundasSquare } from './dundas-square.ts';
import { fourSeasons } from './four-seasons.ts';
import { royalAlexandra } from './royal-alexandra.ts';
import { princessOfWales } from './princess-of-wales.ts';
import { tiffLightbox } from './tiff-lightbox.ts';
import { QUEEN_SPADINA_RING, queenSpadina } from './queen-spadina.ts';
import { walkOfFame } from './walk-of-fame.ts';
import { queen299 } from './queen-299.ts';
import { adelaide257 } from './adelaide-257.ts';
import { badiali } from './badiali.ts';
import { cheesePlace, kingsPlace, rolSanPlace } from './food-chinatown.ts';
import { SENATOR_ELSEWHERE, senatorPlace } from './food-east.ts';
import { bangPlace, banhPlace, gustoPlace, terroniPlace } from './food-west.ts';
import { fire332 } from './fire-332.ts';
import { paiDuncan } from './pai-duncan.ts';
import { toNeQueen } from './to-ne-queen.ts';
import { scotiabankTheatre } from './scotiabank-theatre.ts';
import { WEST_SIDE } from './west-side.ts';
import { WORLD } from '../../shared/geo-ref.ts';
import { PETROL_STATIONS } from './stations.ts';
import { STATION_FRONTS } from './stations-plan.ts';
import { THE_WELL } from './the-well.ts';
import { CHURCHES_WEST } from './churches-west.ts';
import { waveDeck } from './wave-deck.ts';
import { harbourTerrace } from './harbour-terrace.ts';
import { DUNDAS_831_RING, dundasVideo } from './dundas-video.ts';
import { unionBuilding, UNION_RING } from './union-building.ts';
import { TMU } from './tmu.ts';
import { TED_PANELS } from './tmu-ted.ts';
import { legislature } from './legislature.ts';
import { queensPark } from './queens-park.ts';
import { rom } from './rom.ts';
import { CAMPUS_NORTH } from './campus-north.ts';
import { UOFT_CAMPUS } from './uoft-campus.ts';
import { MONTREAL } from './montreal/index.ts';
import { downtown, onSheet } from '../../shared/sheets.ts';
import { LIBERTY_METRO, PAI_HOUSE, TO_NE_HOUSE } from './grounds.ts';
import { loblaws } from './loblaws.ts';
import { RING as LOBLAWS_RING } from './loblaws-plan.ts';

export type { LandmarkBuild, LandmarkDef, PropLight } from './types.ts';
/** Boards with moving pictures that belong to a model. */
export const SCREEN_PANELS = downtown([...YONGE_PANELS, ...TED_PANELS]);
/** Outlines of houses whose names are part of a model: the sign maker leaves them alone. */
export const OWN_SIGNS: number[][] = downtown([...STATION_FRONTS, QUEEN_SPADINA_RING, [...LIBERTY_METRO.ring], [...PAI_HOUSE.ring], [...TO_NE_HOUSE.ring], SENATOR_ELSEWHERE, [...UNION_RING], [...DUNDAS_831_RING], [...LOBLAWS_RING]]);

export const LANDMARKS: LandmarkDef[] = [...downtown([
  stackt,
  cnTower, towerSquare, rogersCentre, cityHall, nathanPhillipsSquare, squareLandings, oldCityHall, unionStation, ...UNION_PLATFORMS, royalYork, ...YONGE_STREET, flatiron, royThomsonHall,
  stJames, stMichaels, metropolitan, jarvisBaptist, stGeorgesGreek, firstLutheran, allSaints, ocad, arena, artGallery, aquarium, osgoode, stLawrenceMarket, stLawrenceHall, stLawrenceNorth, campbellHouse, universityAvenue,
  hockeyHall, roundhouse, railwayPark, locomotives, canadaLife, fourSeasons, royalAlexandra, princessOfWales, tiffLightbox, walkOfFame, queenSpadina,
  queen299, cbcCentre, fire332, paiDuncan, toNeQueen, adelaide257, scotiabankTheatre, railyard, ...PETROL_STATIONS, ...THE_WELL, waveDeck, harbourTerrace, unionBuilding, dundasVideo, ...TMU, loblaws, ...CHURCHES_WEST, badiali, rolSanPlace, kingsPlace, cheesePlace, bangPlace, terroniPlace, banhPlace, gustoPlace, senatorPlace,
  ...WEST_SIDE.filter((l) => l.x > WORLD.minX), ...BENTWAY,
]), ...onSheet('queenspark', [legislature, queensPark, rom, ...CAMPUS_NORTH, ...UOFT_CAMPUS]), ...onSheet('montreal', MONTREAL)];
