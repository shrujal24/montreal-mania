/**
 * A computer whose graphics chip is part of its processor, or that has little memory: most laptops, also those with a second, faster chip, since Chrome on Windows takes the small one. It gets the same city
 * with less behind it: rooms behind windows are flat pictures, light that walls throw back and mirror images are off until somebody switches them on in the menu, what buildings hide is not drawn (render/veil.ts), fewer people and vehicles are out at first, the streets are worked out at most 18 times a second and more often only when drawn more often, and what the first view does not show appears a moment later. Decided once, before the first program is made. `?light=1` or `0` says it by hand,
 * and whoever has picked Ultra in the menu gets everything.
 */
let on = false;
export const easy = (): boolean => on;
export function decideEasy(vendor: string, kind: string): void {
  let ultra = false; try { ultra = localStorage.getItem('to.quality') === 'ultra'; } catch { /* private window */ }
  const said = new URLSearchParams(location.search).get('light'), v = vendor.toLowerCase(), k = kind.toLowerCase(), small = (/intel/.test(v) && !/arc|xe-?(hpg|2|3)/.test(k)) || (/amd|ati/.test(v) && /gcn|vega/.test(k)) || /qualcomm|arm|software|swiftshader|basic|llvm/.test(v + k) || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
  on = said ? said === '1' : small && !ultra;
}
