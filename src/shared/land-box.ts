/** The part of the world whose heights are known, metres. Streets and houses at the edge of the map reach 60 m beyond it towards the north, the west and the east, so the new land does as well, by a whole square of tools/data/land.ts. The top of Mount Royal stands at the northern edge of Montréal's map: there the land goes on until it is down in Outremont. */
import { LAND_FINE, SHEET } from './sheets.ts';

const MORE = LAND_FINE ? 160 : 0, MTL = LAND_FINE && SHEET.id === 'montreal', minX = SHEET.minX - (MTL ? 480 : MORE), minZ = SHEET.minZ - (MTL ? 1120 : MORE), maxX = SHEET.maxX + MORE, maxZ = SHEET.maxZ;
export const LAND = { minX, minZ, maxX, maxZ, sizeX: maxX - minX, sizeZ: maxZ - minZ } as const;
