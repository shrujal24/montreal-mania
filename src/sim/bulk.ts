/** How heavy the vehicles are, kg with driver: who pushes whom when they touch. */
import { VT } from './types.ts';

const KG: Partial<Record<number, number>> = {
  [VT.Sedan]: 1500, [VT.Hatch]: 1280, [VT.Suv]: 1950, [VT.Taxi]: 1560, [VT.Pickup]: 2250, [VT.Van]: 2600, [VT.BoxTruck]: 6800, [VT.Bus]: 13500, [VT.Police]: 2050, [VT.Ambulance]: 4600, [VT.FireEngine]: 18500, [VT.Cyclist]: 95,
  [VT.Electric]: 1850, [VT.Crossover]: 1980, [VT.Fastback]: 2050, [VT.Supercar]: 1480, [VT.SuperGt]: 1620, [VT.Chauffeur]: 2600, [VT.TallHatch]: 1320, [VT.Wagon]: 2500,
};
export const bulk = (type: number): number => KG[type] ?? 1500;
