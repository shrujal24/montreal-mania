/** Words on signs in Québec, where everything on the street is in French. The pictures and models are made from the English words; whatever paints letters asks here first. */
import { SHEET } from './sheets.ts';

const WORDS: Record<string, string> = {
  STOP: 'ARRÊT', SLOW: 'LENTEMENT', ONLY: 'SEULEMENT', EXCEPT: 'EXCEPTÉ', EXCEPTED: 'EXCEPTÉ', 'EXCEPT BY': 'EXCEPTÉ', PERMIT: 'DÉTENTEURS', BEGINS: 'DÉBUT', ENDS: 'FIN', AHEAD: 'À VENIR', CONSTRUCTION: 'TRAVAUX', 'NO EXIT': 'CUL-DE-SAC', EXIT: 'SORTIE', 'ALL-WAY': 'TOUTES DIR.',
  COMMUNITY: 'ZONE', SAFETY: 'SCOLAIRE', ZONE: 'ZONE', FINES: 'AMENDES', INCREASED: 'DOUBLÉES', 'SIDEWALK CLOSED': 'TROTTOIR BARRÉ', 'USE OTHER SIDE': "TROTTOIR D'EN FACE", 'RED LIGHT': 'FEU ROUGE', CAMERA: 'CAMÉRA', 'SCHOOL BUS': 'AUTOBUS SCOLAIRE', SCHOOL: 'ÉCOLE',
  NO: 'ARRÊT', STANDING: 'INTERDIT', 'NO STANDING': 'ARRÊT INTERDIT', 'NO PARKING': 'INTERDIT', PASSENGER: 'PASSAGERS', LOADING: 'LIVRAISON', DELIVERY: 'LIVRAISON', VEHICLES: 'VÉHICULES', COMMERCIAL: 'CAMIONS', TAXICABS: 'TAXIS', CABS: 'TAXIS', CAB: 'TAXI', BUSES: 'AUTOBUS', COACH: 'AUTOCAR', 'SHUTTLE BUS': 'NAVETTE',
  'CAR SHARE': 'AUTOPARTAGE', ELECTRIC: 'ÉLECTRIQUES', CHARGING: 'RECHARGE', CONDITION: 'EN CHARGE', PAY: 'PAYEZ', 'TOW-AWAY ZONE': 'REMORQUAGE', 'TOW-AWAY': 'REMORQUAGE', 'SNOW ROUTE': 'DÉNEIGEMENT', 'DURING MAJOR': 'LORS DES', 'SNOW STORM': 'TEMPÊTES', 'BUS STOP': 'ARRÊT', SUBWAY: 'MÉTRO', 'Next vehicle': 'Prochain passage', 'Passengers only': 'Passagers seulement', Accessible: 'Accessible', Shuttle: 'Navette', Stop: 'Arrêt',
  TTC: '514', TORONTO: 'MONTRÉAL', Toronto: 'Montréal',
  'HARD HATS': 'CASQUE', REQUIRED: 'OBLIGATOIRE', 'NORTH SHORE BUILDERS': 'CONSTRUCTIONS RIVE-NORD', 'NS 35': 'RN 35', 'WALKWAY OPEN': 'PASSAGE PIÉTONS', 'WATCH YOUR STEP': 'ATTENTION À LA MARCHE', 'HOT DOGS': 'HOT-DOGS', 'IS OPEN': 'EST OUVERTE', PATIO: 'TERRASSE', 'FRESH BAKED': 'FRAIS DU JOUR', 'BAGELS $3': 'BAGELS 3 $', OPEN: 'OUVERT', CLOSED: 'FERMÉ', ELEVATOR: 'ASCENSEUR', 'ROOFTOP BAR': 'BAR SUR LE TOIT', 'LIFE RING': 'BOUÉE', 'COLD BREW': 'CAFÉ GLACÉ', 'NIGHT FERRY': 'NAVETTE DE NUIT', FERRY: 'DE NUIT', NIGHT: 'NAVETTE', 'GO NORTH': 'VERS LE NORD', 'BY RAIL': 'EN TRAIN', 'OPEN STUDIO': 'ATELIER OUVERT', 'LOON LAKE': 'LAC-AUX-HUARDS', VINTAGE: 'FRIPERIE', $10: '10 $', $30: '30 $', '2 FOR': '2 POUR', 'TAP TO START': 'TOUCHEZ', RECEIPT: 'REÇU', AMBULANCE: 'AMBULANCE', FIRE: 'INCENDIE', TAXI: 'TAXI', SALE: 'SOLDES', 'UP TO': "JUSQU'À", OFF: 'RABAIS',
};
const DAYS: Record<string, string> = { MON: 'LUN', TUE: 'MAR', WED: 'MER', THU: 'JEU', FRI: 'VEN', SAT: 'SAM', SUN: 'DIM' }, SPAN = /^(\d{1,2})(?::(\d\d))? ?(AM|PM)? ?– ?(\d{1,2})(?::(\d\d))? ?(AM|PM)$/;
const hour = (h: string, m: string | undefined, half: string): string => `${(Number(h) % 12) + (half === 'PM' ? 12 : 0)}h${m && m !== '00' ? m : ''}`;
export function toFrench(t: string): string {
  const w = WORDS[t]; if (w) return w; const s = SPAN.exec(t); if (s) return `${hour(s[1]!, s[2], s[3] ?? s[6]!)}-${hour(s[4]!, s[5], s[6]!)}`;
  if (/^(MON|TUE|WED|THU|FRI|SAT|SUN)\b/.test(t)) return t.replace(/MON|TUE|WED|THU|FRI|SAT|SUN/g, (d) => DAYS[d]!).replace(' – ', '-'); const n = /^(\d+) (HR|HRS|HOURS?)$/.exec(t); return n ? `${n[1]} H` : t;
}
export const FRENCH = SHEET.id === 'montreal';
export const fr = (t: string): string => (FRENCH ? toFrench(t) : t);
/** 'Avenue de l'Esplanade' → ['avenue', 'De l'Esplanade'], as the City writes it on its plates. */
export function plaque(name: string): [kind: string, name: string] { const m = /^(Rue|Avenue|Boulevard|Place|Chemin|Square|Ruelle|Quai|Promenade|Autoroute|Allée|Côte|Terrasse|Croissant|Passage|Cours|Voie|Carré)\s+(.+)$/.exec(name); if (!m) return ['', name]; return [m[1]!.toLowerCase(), m[2]!.replace(/^d/, 'D').replace(/^l/, 'L')]; }
