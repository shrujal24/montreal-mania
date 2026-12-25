/** The landmarks of Montréal that stand on the map itself. Those further away are in src/render/water/montreal.ts. */
import { CHINATOWN, centreBell, christChurch, concordiaEv, concordiaHall, mcgillArts, palais, queenOfTheWorld, roddickGates } from './downtown.ts';
import { chalet, mountRoyalCross } from './mountain.ts';
import { notreDame } from './notre-dame.ts';
import { bankOfMontreal, bonsecoursMarket, chapelBonsecours, cityHall, clockTower, grandeRoue, maisonneuve, nelson } from './old-port.ts';
import type { LandmarkDef } from '../types.ts';

export const MONTREAL: LandmarkDef[] = [notreDame, cityHall, bonsecoursMarket, chapelBonsecours, clockTower, grandeRoue, nelson, bankOfMontreal, maisonneuve, roddickGates, mcgillArts, concordiaHall, concordiaEv, queenOfTheWorld, christChurch, centreBell, ...CHINATOWN, palais, mountRoyalCross, chalet];
