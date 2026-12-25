/** Whose work this is and where its source lies, at the end of the menu. Section 5A of the LICENSE asks for the first line and its link inside the game: do not take it out. */
import { el } from './dom.ts';

const to = (href: string, name: string, label?: string): HTMLElement => el('a', '', { href, target: '_blank', rel: 'noopener', 'aria-label': label }, name), bar = (): HTMLElement => el('i', '', { 'aria-hidden': 'true' });
/** Where the source of this version lies. */
const SOURCE: string = 'https://github.com/shrujal24/montreal-mania';
export const made = (cls = ''): HTMLElement => el('p', `th-made ${cls}`.trim(), null, el('span', '', null, 'Based on ', to('https://github.com/hhaidar/toronto-simulator', 'Toronto by Houssam Haidar', 'Toronto by Houssam Haidar, the original simulator')), ...(SOURCE ? [bar(), el('span', '', null, to(SOURCE, 'GitHub', 'Source of the Montréal version on GitHub'))] : []));
